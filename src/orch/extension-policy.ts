export type SubagentExtensionPolicyKind = "allow" | "block";

export interface SubagentExtensionPolicy {
  readonly policy: SubagentExtensionPolicyKind;
  readonly reason: string;
}

export const BUILTIN_EXTENSION_POLICIES: Readonly<Record<string, SubagentExtensionPolicy>> = {
  "pi-background-monitor": {
    policy: "allow",
    reason: "Subagent-aware background job monitor sharing limits and broker with /root.",
  },
  "pi-context-decisions": {
    policy: "allow",
    reason: "Filters skills and tools per prompt in subagents and routes diagnostics to /root.",
  },
  "pi-context-prune": {
    policy: "allow",
    reason: "Prunes long tool-call chains inside each subagent's own session context.",
  },
  "pi-faster": {
    policy: "allow",
    reason: "Applies the global /fast priority tier setting to subagent provider requests.",
  },
  "pi-gauge": {
    policy: "allow",
    reason: "Records TTFT and token throughput samples into child sessions for /gauge graph.",
  },
  "pi-statistics": {
    policy: "allow",
    reason: "Tracks subagent decision-model classify() calls in pi-statistics usage logs.",
  },
  "pi-cache-graph": {
    policy: "block",
    reason:
      "Parent-level only: /cache graph already reads subagent transcripts directly from disk.",
  },
  "pi-context-usage": {
    policy: "block",
    reason: "Parent-level only: interactive /context TUI command is unused in headless subagents.",
  },
  "pi-gh-footer": {
    policy: "block",
    reason:
      "Parent footer widget only: spawns periodic git/gh polling with no footer UI in subagents.",
  },
  "pi-checklist": {
    policy: "block",
    reason:
      "Parent-level checklist: loading in children creates isolated invisible checklists and shadows parent-bridged checklist tools.",
  },
};

export function extensionPolicyFor(packageName?: string): SubagentExtensionPolicy | undefined {
  if (!packageName || !Object.hasOwn(BUILTIN_EXTENSION_POLICIES, packageName)) {
    return undefined;
  }
  return BUILTIN_EXTENSION_POLICIES[packageName];
}

export function isDefaultEnabledPackage(packageName?: string): boolean {
  return extensionPolicyFor(packageName)?.policy === "allow";
}
