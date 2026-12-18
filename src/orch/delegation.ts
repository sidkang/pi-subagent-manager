import type { AgentType } from "../types.ts";

/** Caller policy is authoritative; the named type is the spawn target, never the caller identity. */
export function agentTypeAllowed(caller: AgentType | undefined, target: string): boolean {
  if (!caller) return true; // /root is untyped and retains normal delegation.
  const allowed = caller.allowedAgents ?? [];
  return allowed.includes("*") || allowed.includes(target);
}

export function allowedAgentTypes(
  caller: AgentType | undefined,
  configured: AgentType[],
): AgentType[] {
  return configured.filter((type) => agentTypeAllowed(caller, type.name));
}
