import assert from "node:assert/strict";
import test from "node:test";
import { delegationGuidance, subagentPrompt } from "../src/orch/prompt.ts";
import { DEFAULT_MANAGER_SETTINGS } from "../src/prefs/settings.ts";

test("off produces no subagent system prompt", () => {
  assert.equal(subagentPrompt({ ...DEFAULT_MANAGER_SETTINGS, subagentMode: "off" }), undefined);
});

for (const subagentMode of ["opportunistic", "orchestration"] as const) {
  test(`${subagentMode} produces a subagent system prompt`, () => {
    const prompt = subagentPrompt({ ...DEFAULT_MANAGER_SETTINGS, subagentMode });
    assert.equal(typeof prompt, "string");
    assert.ok(prompt!.trim().length > 0);
  });
}

test("orchestration root prompt explains recursive delegation and its depth boundary", () => {
  const prompt = subagentPrompt({
    ...DEFAULT_MANAGER_SETTINGS,
    subagentMode: "orchestration",
    maxLevels: 4,
  })!;
  assert.match(prompt, /Only \/root is required to delegate\./);
  assert.match(prompt, /Maximum depth: 4 levels including L1/);
  assert.match(
    prompt,
    /Subagents execute the work and may delegate parts of their assignment only when their agent type's allowedAgents policy permits it, subject to the configured depth and shared concurrency limits\./,
  );
  assert.doesNotMatch(
    subagentPrompt({ ...DEFAULT_MANAGER_SETTINGS, subagentMode: "opportunistic" })!,
    /their own subagents, subject to the configured depth/,
  );
});

test("orchestration at depth one reports delegation as unavailable without worker instructions", () => {
  const prompt = subagentPrompt(
    {
      ...DEFAULT_MANAGER_SETTINGS,
      subagentMode: "orchestration",
      maxLevels: 1,
      checklistIntegration: true,
    },
    true,
  )!;
  assert.match(prompt, /delegation is unavailable and any spawn attempt returns an error/);
  assert.match(
    prompt,
    /Report this depth limit to the user and ask them to raise Maximum depth above 1 to proceed/,
  );
  assert.doesNotMatch(prompt, /Delegate every user task to subagents/);
  assert.doesNotMatch(prompt, /Complete your assigned work yourself/);
  assert.doesNotMatch(prompt, /ALWAYS start every subagent/);
  assert.doesNotMatch(prompt, /## pi-checklist integration/);
});

test("spawned-agent guidance reflects both sides of the depth boundary", () => {
  assert.equal(
    delegationGuidance(true, ["coder", "reviewer"]),
    "You may delegate parts of your assignment to these agent types only: coder, reviewer. This remains subject to tool availability, configured depth, and shared concurrency limits.",
  );
  assert.equal(
    delegationGuidance(true, ["*"]),
    "You may delegate parts of your assignment to any available agent type. This remains subject to tool availability, configured depth, and shared concurrency limits.",
  );
  assert.equal(
    delegationGuidance(true),
    "Your agent definition does not allow you to spawn children. Complete your assigned work yourself.",
  );
  assert.equal(
    delegationGuidance(false, ["*"]),
    "You are at the configured maximum agent depth and cannot spawn children. Any attempt to spawn a child returns an error. Complete your assigned work yourself.",
  );
  assert.match(
    subagentPrompt({ ...DEFAULT_MANAGER_SETTINGS, maxLevels: 1 })!,
    /at the configured maximum agent depth and cannot spawn children/,
  );
});
