import type { AssistantMessage } from "@earendil-works/pi-ai";

export function modelFailureLadderKey(typeName: string, ladder: readonly string[]): string {
  return JSON.stringify([typeName, ...ladder]);
}

/** Ephemeral state owned by one Pi extension instance, never serialized to session history. */
export class ModelFailureFallthroughState {
  private readonly floors = new Map<string, string>();

  floor(key: string, ladder: readonly string[]): string | undefined {
    const floor = this.floors.get(key);
    if (floor === undefined) return undefined;
    if (!ladder.includes(floor))
      throw new Error("Model failure fallthrough floor is not on its ladder");
    return floor;
  }

  /** Advance atomically after a reliably attributable failure. It can never lower or wrap. */
  advance(
    key: string,
    ladder: readonly string[],
    failedIdentity: string,
    replacementIdentity: string,
  ): boolean {
    const failedIndex = ladder.indexOf(failedIdentity);
    const replacementIndex = ladder.indexOf(replacementIdentity);
    if (failedIndex < 0 || replacementIndex <= failedIndex) return false;
    const current = this.floors.get(key);
    const currentIndex = current === undefined ? -1 : ladder.indexOf(current);
    if (currentIndex >= replacementIndex) return false;
    // A stale failure cannot jump past a floor established by another request. The higher failure
    // must be observed with that higher rung as its own failedIdentity before it may advance again.
    if (currentIndex > failedIndex && replacementIndex > currentIndex) return false;
    this.floors.set(key, replacementIdentity);
    return true;
  }
}

type SessionReplacementReason = "new" | "resume" | "fork";
interface HandoffEntry {
  reason: SessionReplacementReason;
  sourceSessionFile: string;
  targetSessionFile: string;
  state: ModelFailureFallthroughState;
  expiresAt: number;
}

/**
 * Module-local, file-pair-matched transfer for Pi's runtime replacements. In-memory sessions do
 * not expose the stable pair needed to isolate concurrent applications, so they deliberately do
 * not hand state across /new, /resume, or /fork.
 */
export class ModelFailureFallthroughHandoff {
  private readonly pending: HandoffEntry[] = [];

  constructor(private readonly lifetimeMs = 30_000) {}

  offer(
    reason: Exclude<HandoffEntry["reason"], never>,
    sourceSessionFile: string | undefined,
    targetSessionFile: string | undefined,
    state: ModelFailureFallthroughState,
  ): void {
    this.prune();
    if (!sourceSessionFile || !targetSessionFile) return;
    this.pending.push({
      reason,
      sourceSessionFile,
      targetSessionFile,
      state,
      expiresAt: Date.now() + this.lifetimeMs,
    });
  }

  take(
    reason: SessionReplacementReason,
    previousSessionFile: string | undefined,
    currentSessionFile: string | undefined,
  ): ModelFailureFallthroughState | undefined {
    this.prune();
    if (!previousSessionFile || !currentSessionFile) return undefined;
    const index = this.pending.findIndex(
      (entry) =>
        entry.reason === reason &&
        entry.sourceSessionFile === previousSessionFile &&
        entry.targetSessionFile === currentSessionFile,
    );
    if (index < 0) return undefined;
    return this.pending.splice(index, 1)[0]!.state;
  }

  private prune(): void {
    const now = Date.now();
    for (let index = this.pending.length - 1; index >= 0; index--)
      if (this.pending[index]!.expiresAt <= now) this.pending.splice(index, 1);
  }
}

export interface StructuredModelFailure {
  status?: number;
  evidence: readonly unknown[];
  retryAfter?: string;
}

const POLICY_CODES = new Set([
  "content_filter",
  "content_policy_violation",
  "moderation",
  "misalignment_policy_violation",
  "inference_hook_denied",
  "refusal",
  "safety",
]);
const REQUEST_CODES = new Set([
  "context_length_exceeded",
  "invalid_request_error",
  "invalid_request",
  "invalid_tool_schema",
  "tool_schema",
  "unsupported_request",
]);
const DURABLE_QUOTA_CODES = new Set([
  "credit_balance_exhausted",
  "organization_spend_limit_exceeded",
  "project_spend_limit_exceeded",
  "api_key_spend_limit_exceeded",
  "organization_usage_limit_exceeded",
  "insufficient_quota",
  "usage_limit_reached",
  "usage_not_included",
  "spend_limit_reached",
  "exceeded_current_quota_error",
]);
const ACCESS_CODES = new Set([
  "permission_denied",
  "permission_denied_error",
  "access_denied",
  "model_not_found",
  "model_not_found_error",
  "deployment_not_found",
]);
const MODEL_NOT_FOUND_CODES = new Set([
  "model_not_found",
  "model_not_found_error",
  "deployment_not_found",
  "invalid_model",
]);
const OPENROUTER_BUDGET_SOURCES = new Set([
  "openrouter_guardrail_budget",
  "openrouter_workspace_budget",
  "openrouter_key_limit",
]);
const NON_ROUTABLE_TEXT =
  /\b(?:context (?:length|window)|context_length_exceeded|maximum context|too many tokens|prompt too long|input (?:is )?too long|invalid_request(?:_error)?|content (?:filter|policy)|content_policy_violation|moderation|safety|policy(?: violation|_violation)|invalid[ _]tool(?:[ _]schema)?|tool[ _](?:schema|arguments?))\b/i;

function recordsFrom(value: unknown): Record<string, unknown>[] {
  const pending = [value];
  const records: Record<string, unknown>[] = [];
  const seen = new Set<object>();
  while (pending.length) {
    const current = pending.shift();
    if (!current || typeof current !== "object" || seen.has(current as object)) continue;
    seen.add(current as object);
    if (Array.isArray(current)) {
      pending.push(...current);
      continue;
    }
    const record = current as Record<string, unknown>;
    records.push(record);
    for (const nested of Object.values(record))
      if (nested && typeof nested === "object") pending.push(nested);
  }
  return records;
}

function normalizedCodes(evidence: readonly unknown[]): Set<string> {
  const codes = new Set<string>();
  for (const record of recordsFrom(evidence)) {
    for (const key of ["type", "code", "error_type"]) {
      const value = record[key];
      if (typeof value === "string") codes.add(value.toLowerCase());
    }
  }
  return codes;
}

function hasCode(codes: Set<string>, candidates: ReadonlySet<string>): boolean {
  for (const code of codes) if (candidates.has(code)) return true;
  return false;
}

function stringField(evidence: readonly unknown[], key: string): string | undefined {
  for (const record of recordsFrom(evidence)) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function providerStatus(text: string): number | undefined {
  const match =
    text.match(/^\s*([45]\d{2})(?:\s*:\s*|\s+(?!ms\b|seconds?\b))/i) ??
    text.match(/^\s*OpenAI\s+(?:API\s+)?error\s*\(([45]\d{2})\)\s*:/i) ??
    text.match(/^\s*Anthropic\s+([45]\d{2})\s*(?::|\{)/i) ??
    text.match(/^\s*([45]\d{2})\s+status code\b/i);
  const status = match ? Number(match[1]) : Number.NaN;
  if (Number.isInteger(status) && status >= 400 && status < 600) return status;
  for (const body of providerBody(text)) {
    for (const record of recordsFrom(body)) {
      for (const key of ["status", "statusCode", "code"]) {
        const value = record[key];
        const numeric =
          typeof value === "number"
            ? value
            : typeof value === "string" && /^\d{3}$/.test(value)
              ? Number(value)
              : Number.NaN;
        if (Number.isInteger(numeric) && numeric >= 400 && numeric < 600) return numeric;
      }
    }
  }
  return undefined;
}

function providerBody(text: string): unknown[] {
  const values: unknown[] = [];
  const candidates = [text.trim()];
  const objectStart = text.indexOf("{");
  const arrayStart = text.indexOf("[");
  const starts = [objectStart, arrayStart].filter((index) => index >= 0);
  for (const start of starts) {
    candidates.push(text.slice(start));
  }
  for (const candidate of candidates) {
    try {
      values.push(JSON.parse(candidate));
    } catch {
      // Prefixes and truncated prose are expected; only complete structured bodies qualify.
    }
  }
  return values;
}

/** Classify only durable, explicitly attributable auth/access/quota failures. */
export function isModelFailureFallthroughEligible(
  message: AssistantMessage,
  provider: string,
  failure: StructuredModelFailure,
): boolean {
  if (message.stopReason !== "error" || !message.errorMessage) return false;
  const text = message.errorMessage;
  if (NON_ROUTABLE_TEXT.test(text)) return false;
  const evidence = [...failure.evidence, ...providerBody(text), message];
  const codes = normalizedCodes(evidence);
  const status = failure.status ?? providerStatus(text);
  if (hasCode(codes, POLICY_CODES) || hasCode(codes, REQUEST_CODES)) return false;
  if (status === 401) return true;
  if (status === 403) {
    if (hasCode(codes, ACCESS_CODES)) return true;
    return (
      provider === "openrouter" &&
      OPENROUTER_BUDGET_SOURCES.has(stringField(evidence, "limit_source") ?? "")
    );
  }
  if (status === 404) return hasCode(codes, MODEL_NOT_FOUND_CODES);
  if (status === 402) {
    if (provider !== "openrouter") return false;
    if (stringField(evidence, "limit_source") === "openrouter_in_flight_budget") return false;
    return codes.has("payment_required") || codes.has("insufficient_credits");
  }
  if (status === 429 || provider === "openai-codex") {
    if (
      codes.has("rate_limit_exceeded") ||
      codes.has("slow_down") ||
      codes.has("engine_overloaded_error")
    )
      return false;
    if (hasCode(codes, DURABLE_QUOTA_CODES)) return true;
    return false;
  }
  return false;
}
