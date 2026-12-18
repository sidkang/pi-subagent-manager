import type { ThreadEviction } from "../types.ts";

export function threadEvictionNotice({
  policy,
  retained,
  maxThreads,
  paths,
}: ThreadEviction): string {
  const action = policy === "rotate" ? "rotating out" : "reaping";
  const agents = policy === "rotate" ? "agent" : "completed agent";
  const evicted =
    paths.length === 1
      ? `oldest ${agents} ${paths[0]}`
      : `${paths.length} oldest ${agents}s: ${paths.join(", ")}`;
  return `Thread limit reached (${retained}/${maxThreads}): ${action} ${evicted}`;
}
