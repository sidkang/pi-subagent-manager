import assert from "node:assert/strict";
import { test } from "node:test";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import {
  isModelFailureFallthroughEligible,
  modelFailureLadderKey,
  ModelFailureFallthroughHandoff,
  ModelFailureFallthroughState,
  type StructuredModelFailure,
} from "../src/orch/model-failure-fallthrough.ts";

const message = (errorMessage: string): AssistantMessage =>
  ({
    role: "assistant",
    content: [],
    api: "anthropic-messages",
    provider: "test",
    model: "test-model",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "error",
    errorMessage,
    timestamp: 0,
  }) as AssistantMessage;

const eligible = (
  text: string,
  provider = "openai",
  failure: Partial<StructuredModelFailure> = {},
) =>
  isModelFailureFallthroughEligible(message(text), provider, {
    evidence: [],
    ...failure,
  });

test("fallthrough floor is exact-ladder, monotonic, and race-safe", () => {
  const ladder = ["one/a", "two/b", "three/c"];
  const key = modelFailureLadderKey("worker", ladder);
  const state = new ModelFailureFallthroughState();
  assert.equal(state.floor(key, ladder), undefined);
  assert.equal(state.advance(key, ladder, ladder[0]!, ladder[1]!), true);
  assert.equal(state.floor(key, ladder), ladder[1]);
  assert.equal(state.advance(key, ladder, ladder[0]!, ladder[1]!), false, "idempotent");
  assert.equal(
    state.advance(key, ladder, ladder[0]!, ladder[2]!),
    false,
    "a stale failure cannot skip a concurrently established floor",
  );
  assert.equal(state.floor(key, ladder), ladder[1]);
  assert.equal(state.advance(key, ladder, ladder[1]!, ladder[2]!), true);
  assert.equal(state.floor(key, ladder), ladder[2]);
  assert.equal(state.advance(key, ladder, ladder[2]!, ladder[0]!), false, "no wraparound");
  assert.notEqual(
    modelFailureLadderKey("worker", [ladder[1]!, ladder[0]!]),
    key,
    "ladder order is part of the key",
  );
  assert.notEqual(modelFailureLadderKey("other", ladder), key, "agent type is part of the key");
  assert.throws(() => state.floor(key, [ladder[0]!]));
});

test("only structured durable auth, access, model, payment, and quota failures qualify", () => {
  assert.equal(eligible("401 unauthenticated", "openai", { status: 401 }), true);
  assert.equal(eligible("403 forbidden", "anthropic", { status: 403 }), false);
  assert.equal(
    eligible("permission denied", "anthropic", {
      status: 403,
      evidence: [{ error: { type: "permission_denied" } }],
    }),
    true,
  );
  assert.equal(eligible('OpenAI API error (404): {"error":{"code":"model_not_found"}}'), true);
  assert.equal(
    eligible("quota exhausted", "openai", {
      status: 429,
      evidence: [{ error: { code: "insufficient_quota" } }],
    }),
    true,
  );
  assert.equal(
    eligible("usage limit", "openai-codex", {
      evidence: [{ type: "response.failed", error: { code: "usage_limit_reached" } }],
    }),
    true,
    "Codex's structured SSE limit is attributable",
  );
  assert.equal(
    eligible("insufficient credits", "openrouter", {
      status: 402,
      evidence: [{ error: { code: "insufficient_credits" } }],
    }),
    true,
  );
  assert.equal(
    eligible("budget", "openrouter", {
      status: 402,
      evidence: [
        { error: { code: "insufficient_credits", limit_source: "openrouter_in_flight_budget" } },
      ],
    }),
    false,
  );
});

test("transient, ambiguous, safety, request, moderation, and unknown failures never qualify", () => {
  for (const text of [
    "503 model unavailable",
    "500 internal server error",
    "408 timeout",
    "429 too many requests",
    "You have hit your ChatGPT usage limit",
  ])
    assert.equal(eligible(text, "openai-codex"), false, text);
  assert.equal(
    eligible("429 too many requests", "openai", {
      status: 429,
      evidence: [{ error: { code: "rate_limit_exceeded" } }],
    }),
    false,
  );
  for (const text of [
    "401 context_length_exceeded",
    "403 moderation refused this content",
    "429 invalid_request_error: tool schema",
    "402 insufficient credits content policy violation",
  ])
    assert.equal(eligible(text, "openrouter", { status: Number(text.slice(0, 3)) }), false, text);
  assert.equal(eligible("404 not found", "github-copilot", { status: 404 }), false);
  assert.equal(
    eligible("429 daily quota", "kimi-coding", {
      status: 429,
      evidence: [{ error: { code: "rate_limit_reached_error" } }],
    }),
    false,
    "do not guess an unverified Kimi subscription wire code",
  );
});

test("lifecycle handoff requires a stable isolated session-file pair", () => {
  const handoff = new ModelFailureFallthroughHandoff();
  const state = new ModelFailureFallthroughState();
  handoff.offer("new", undefined, undefined, state);
  assert.equal(
    handoff.take("new", undefined, undefined),
    undefined,
    "in-memory sessions are not guessed",
  );
  handoff.offer("fork", "/sessions/old.jsonl", "/sessions/branch.jsonl", state);
  assert.equal(
    handoff.take("fork", "/sessions/other.jsonl", "/sessions/branch.jsonl"),
    undefined,
    "source mismatch is isolated",
  );
  assert.equal(
    handoff.take("fork", "/sessions/old.jsonl", "/sessions/other.jsonl"),
    undefined,
    "target mismatch is isolated",
  );
  assert.equal(
    handoff.take("resume", "/sessions/old.jsonl", "/sessions/branch.jsonl"),
    undefined,
    "replacement reason is part of the handoff",
  );
  assert.equal(handoff.take("fork", "/sessions/old.jsonl", "/sessions/branch.jsonl"), state);
  assert.equal(handoff.take("fork", "/sessions/old.jsonl", "/sessions/branch.jsonl"), undefined);

  const expired = new ModelFailureFallthroughHandoff(0);
  expired.offer("resume", "/sessions/old.jsonl", "/sessions/resumed.jsonl", state);
  assert.equal(
    expired.take("resume", "/sessions/old.jsonl", "/sessions/resumed.jsonl"),
    undefined,
    "expired handoffs cannot restore prior memory",
  );
});
