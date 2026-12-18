import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import {
  createBashToolDefinition,
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsToolDefinition,
  createPowerShellToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { ConfigStore, parseAgentType, selectTools } from "../src/prefs/config.ts";
import { selectPreferredModel } from "../src/prefs/models.ts";
import { agentTools } from "../src/orch/tools.ts";

const BUNDLED_DIR = fileURLToPath(new URL("../agents/", import.meta.url));
const NAMES = ["architect", "coder", "researcher", "reviewer", "tasker", "writer"];
const REMOVED = ["designer", "explorer", "worker"];
const DELEGATION = [
  "agent_types",
  "agent_spawn",
  "agent_wait",
  "agent_status",
  "agent_output",
  "agent_steer",
  "agent_stop",
];

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "pi-bundled-agents-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { cwd: join(root, "project"), agentDir: join(root, "user"), includeProject: false };
}

function availableTools(): string[] {
  const cwd = process.cwd();
  const builtins = [
    createReadToolDefinition,
    createBashToolDefinition,
    createPowerShellToolDefinition,
    createEditToolDefinition,
    createWriteToolDefinition,
    createGrepToolDefinition,
    createFindToolDefinition,
    createLsToolDefinition,
  ].map((create) => create(cwd).name);
  const controls = agentTools(
    () => {
      throw new Error("Tool enumeration must not start a manager");
    },
    "/root",
    () => [],
    () => {
      throw new Error("Tool enumeration must not resolve models");
    },
  ).map((tool) => tool.name);
  return [...builtins, ...controls];
}

test("bundled agents load cleanly, resolve their tools, and carry only advisory suggestions", (t) => {
  const store = new ConfigStore(fixture(t));
  assert.deepEqual(store.diagnostics, []);
  assert.deepEqual(
    store.list().map((type) => type.name),
    NAMES,
  );
  assert.deepEqual(
    readdirSync(BUNDLED_DIR)
      .filter((file) => file.endsWith(".md"))
      .sort(),
    NAMES.map((name) => `${name}.md`),
  );
  for (const name of REMOVED) assert.throws(() => store.get(name), /Unknown or invalid/);

  const available = availableTools();
  for (const type of store.list()) {
    assert.equal(type.source, "bundled");
    assert.ok(type.description.trim() && type.systemPrompt.trim(), type.name);
    assert.ok(type.description.length <= 160, `${type.name} description should stay compact`);
    assert.ok(type.thinkingLevel, `${type.name} sets a thinking level`);
    const { source: _source, ...withoutSource } = type;
    assert.deepEqual(
      parseAgentType(readFileSync(type.filePath!, "utf8"), type.filePath),
      withoutSource,
    );

    // Delegating definitions expose the controls matching their allowedAgents policy.
    const allow = type.tools?.allow ?? [];
    assert.deepEqual(Object.keys(type.tools ?? {}), ["allow"]);
    assert.deepEqual(selectTools(type.tools, available).sort(), [...allow].sort());
    assert.ok(allow.includes("agent_update") && allow.includes("agent_pause"), type.name);
    assert.deepEqual(
      allow.filter((name) => DELEGATION.includes(name)).sort(),
      ["architect", "coder", "writer"].includes(type.name) ? [...DELEGATION].sort() : [],
    );
    assert.deepEqual(
      type.allowedAgents,
      type.name === "architect"
        ? ["coder", "reviewer", "researcher", "writer"]
        : type.name === "coder"
          ? ["tasker"]
          : type.name === "writer"
            ? ["researcher"]
            : undefined,
    );

    // Suggestions are display aliases, never model pins, and never affect selection.
    const suggestions = type.modelSuggestions ?? [];
    assert.ok(suggestions.length > 0, type.name);
    assert.ok(
      suggestions.every((alias) => !alias.includes("/")),
      type.name,
    );
    assert.ok(
      suggestions.every((alias) => /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(alias)),
      type.name,
    );
    assert.equal(type.models, undefined);
    const eligible = suggestions.map((id) => ({ model: { provider: "advisory", id } }));
    assert.equal(selectPreferredModel(type, eligible), undefined);
  }
  assert.equal(new Set(store.list().map((type) => type.systemPrompt)).size, NAMES.length);
});

test("bundled roles keep the requested generic model suggestions in order", (t) => {
  const store = new ConfigStore(fixture(t));
  const researcher = store.get("researcher");
  assert.deepEqual(researcher.tools?.allow, [
    "read",
    "bash",
    "grep",
    "find",
    "ls",
    "agent_update",
    "agent_pause",
  ]);
  assert.equal(researcher.thinkingLevel, "medium");
  assert.deepEqual(store.get("architect").modelSuggestions, [
    "opus-5.5",
    "fable-5.2",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gpt-6.3-astra",
    "glm-5.4",
    "kimi-k3.1-pro",
  ]);
  assert.deepEqual(researcher.modelSuggestions, [
    "sonnet-5.5",
    "gpt-6.1-terra",
    "gemini-4-hydrogen",
    "deepseek-v4.1-flash-1017",
  ]);
  assert.deepEqual(store.get("writer").modelSuggestions, [
    "opus-5.5",
    "gemini-4-carbon",
    "gpt-6.3-astra",
    "kimi-k3.1-pro",
  ]);
  assert.deepEqual(store.get("reviewer").modelSuggestions, [
    "fable-5.2",
    "gpt-6.3-astra",
    "gemini-4-carbon",
    "kimi-k3.1-pro",
  ]);
  assert.equal(store.get("tasker").thinkingLevel, "low");
  assert.deepEqual(store.get("tasker").modelSuggestions, [
    "haiku-5.5",
    "gpt-6-luna",
    "gemini-4-hydrogen",
    "deepseek-v4.1-flash-1017",
    "muse-ember-1.1",
    "qwen4-35b-a3b",
  ]);
  assert.equal(store.get("coder").thinkingLevel, "high");
  assert.deepEqual(store.get("coder").modelSuggestions, [
    "sonnet-5.5",
    "gpt-6.2-sol",
    "gemini-4-neon",
    "gemini-4-hydrogen",
    "glm-5.3-flash",
    "deepseek-v4.1-flash-1017",
  ]);
});

test("bundled routing distinguishes bounded tasks from complex implementation", (t) => {
  const store = new ConfigStore(fixture(t));
  const tasker = store.get("tasker");
  assert.match(tasker.description, /primary.*routine|routine.*primary/i);
  assert.match(tasker.description, /secondary.*bounded coding/i);
  for (const term of [
    /routine logistical operations/i,
    /coding/i,
    /script/i,
    /SQL/i,
    /git/i,
    /cleanup/i,
  ]) {
    assert.match(tasker.systemPrompt, term);
  }
  assert.match(tasker.systemPrompt, /exact targets/i);
  assert.match(tasker.systemPrompt, /unrelated files.*user work.*broad or unapproved deletion/i);
  assert.match(tasker.systemPrompt, /verify the result/i);
  assert.match(store.get("coder").description, /complex.*sustained|sustained.*coding/i);
  assert.match(store.get("coder").systemPrompt, /delegate bounded coding.*tasker.*depth permit/i);
  assert.match(
    store.get("coder").systemPrompt,
    /maximum depth.*complete the bounded work yourself/i,
  );
  assert.match(store.get("architect").systemPrompt, /route implementation through coder/i);
  assert.match(
    store.get("architect").systemPrompt,
    /Coder may delegate bounded subwork to tasker only when the configured depth permits/i,
  );
  assert.match(store.get("architect").systemPrompt, /Temporary plan or handoff artifacts/i);
  assert.ok(store.get("architect").tools?.allow?.includes("write"));
});

test("a missing bundled directory disables packaged defaults without dropping user agents", (t) => {
  const options = fixture(t);
  const custom = new ConfigStore(options).save(
    { name: "custom", description: "User-defined role", systemPrompt: "Follow the task.\n" },
    "user",
  );
  const disabled = new ConfigStore({
    ...options,
    bundledDir: join(options.cwd, "missing-bundled"),
  });
  assert.deepEqual(disabled.diagnostics, []);
  assert.deepEqual(disabled.list(), [custom]);
});

test("each bundled agent resolves to a distinct color in the dark and light themes", (t) => {
  const themeDir = join(
    process.cwd(),
    "node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme",
  );
  const store = new ConfigStore(fixture(t));
  for (const theme of ["dark", "light"]) {
    const json = JSON.parse(readFileSync(join(themeDir, `${theme}.json`), "utf8")) as {
      vars: Record<string, string>;
      colors: Record<string, string>;
    };
    const resolved = new Map<string, string>();
    for (const type of store.list()) {
      assert.ok(type.color, `${type.name} sets a color`);
      const token = json.colors[type.color];
      assert.ok(token !== undefined, `${type.name}: ${type.color} is a theme color in ${theme}`);
      const value = json.vars[token] ?? token;
      const other = resolved.get(value);
      assert.equal(other, undefined, `${type.name} and ${other} share ${value} in ${theme}`);
      resolved.set(value, type.name);
    }
  }
});
