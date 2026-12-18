import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { applyRegistry, REGISTRY_V2, type RegistryState } from "../scripts/legacy-registry.ts";
import { migrateRegistry } from "../scripts/migrate-registry.ts";
import { REGISTRY_DELTA_ENTRY, REGISTRY_ENTRY, readRegistry } from "../src/orch/registry.ts";

const cli = fileURLToPath(new URL("../scripts/migrate-registry.ts", import.meta.url));
const backupSuffix = ".before-registry-migration";

function fixture(run: (file: string, dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "pi-registry-migration-"));
  try {
    run(join(dir, "root.jsonl"), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const thread = (path: string, output?: string) => ({
  view: {
    path,
    parent: "/root",
    owner: "/root",
    type: "coder",
    state: "paused",
    task: "task",
    status: "",
    createdAt: 42,
    output,
    sessionFile: "/synthetic/child.jsonl",
    sessionLeafId: "child-before",
  },
  definition: { name: "coder", systemPrompt: "original role" },
  inherited: [{ role: "user", content: "context" }],
});
const checkpoint = (
  id: string,
  parentId: string | null,
  data: unknown,
  customType = REGISTRY_V2,
) => ({
  type: "custom",
  id,
  parentId,
  timestamp: "2026-12-18T00:00:00.000Z",
  customType,
  data,
  envelope: { note: "preserve" },
});
const base = (threads: unknown[], rootSessionId = "root") => ({
  version: 2,
  rootSessionId,
  op: "base",
  threads,
});
const patch = (ops: unknown[], rootSessionId = "root") => ({
  version: 2,
  rootSessionId,
  op: "patch",
  ops,
});
const snapshot = (threads: unknown[], rootSessionId = "root") => ({
  version: 1,
  rootSessionId,
  threads,
});
const lines = (...entries: unknown[]) =>
  entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n";
const rows = (file: string) =>
  readFileSync(file, "utf8")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));

function branch(entries: Map<string, SessionEntry>, id: string | null): SessionEntry[] {
  const path: SessionEntry[] = [];
  while (id !== null) {
    const entry = entries.get(id);
    if (!entry) break;
    path.push(entry);
    id = entry.parentId;
  }
  return path.reverse();
}

test("preserves the exact registry on every branch and fork, including no-op nodes", () =>
  fixture((file) => {
    const one = thread("/root/one", "output to clear");
    const two = thread("/root/two");
    const message = {
      type: "message",
      id: "note",
      parentId: "a",
      message: { content: "unrelated" },
    };
    const original = lines(
      { type: "session", id: "root" },
      checkpoint("a", null, snapshot([one, two]), REGISTRY_ENTRY),
      message,
      checkpoint(
        "b",
        "note",
        patch([
          { kind: "set", path: "/root/one", view: { sessionLeafId: "child-b" } },
          { kind: "unset", path: "/root/one", keys: ["output"] },
        ]),
      ),
      checkpoint(
        "c",
        "a",
        patch([
          { kind: "set", path: "/root/one", view: { sessionLeafId: null } },
          { kind: "unsetInherited", path: "/root/one" },
        ]),
      ),
      checkpoint("d", "b", patch([])),
      checkpoint("e", "c", base([two, one], "fork")),
      checkpoint("f", "e", patch([{ kind: "remove", path: "/root/one" }], "fork")),
      checkpoint("g", "d", patch([{ kind: "setInherited", path: "/root/one", value: [] }])),
      checkpoint(
        "h",
        "c",
        patch([
          { kind: "remove", path: "/root/one" },
          { kind: "insert", thread: one },
        ]),
      ),
    );
    writeFileSync(file, original);
    const report = migrateRegistry(file, true);
    assert.equal(report.converted, 7);
    assert.equal(report.snapshots, 3); // fork root, removal, reorder
    assert.equal(report.deltas, 4);
    assert.equal(report.unchanged, 1);
    assert.equal(readFileSync(file + backupSuffix, "utf8"), original);
    const before = rows(file + backupSuffix);
    const after = rows(file);
    const indexBefore = new Map<string, SessionEntry>(before.map((entry) => [entry.id, entry]));
    const indexAfter = new Map<string, SessionEntry>(after.map((entry) => [entry.id, entry]));
    const omitPayload = ({ data: _1, customType: _2, ...envelope }: Record<string, unknown>) =>
      envelope;
    assert.deepEqual(after.map(omitPayload), before.map(omitPayload));
    assert.deepEqual(after[1], before[1]); // historical v1 snapshot
    assert.deepEqual(after[2], message);
    assert.deepEqual(
      indexAfter.get("d"),
      checkpoint(
        "d",
        "b",
        { version: 1, rootSessionId: "root", changes: [] },
        REGISTRY_DELTA_ENTRY,
      ),
    );
    for (const id of indexBefore.keys()) {
      let expected: RegistryState | undefined;
      for (const entry of branch(indexBefore, id)) {
        if (entry.type === "custom")
          expected = applyRegistry(expected, entry.customType, entry.data);
      }
      assert.deepEqual(
        readRegistry(branch(indexAfter, id)),
        expected && { version: 1, ...expected },
        id,
      );
    }
  }));

test("CLI dry run never writes; apply backs up and is idempotent, preserving unrelated bytes", () =>
  fixture((file, dir) => {
    const first = JSON.stringify(checkpoint("a", null, base([thread("/root/a")])));
    const last = JSON.stringify(checkpoint("b", "a", patch([])));
    const unrelated =
      '{ "type": "session", "id": "root", "version": 3 }\r\n\ncorrupt ignored line\r\n';
    const original = unrelated + first + "\r\n" + last;
    writeFileSync(file, original);
    const run = (...args: string[]) =>
      spawnSync(process.execPath, ["--import", "tsx", cli, ...args, file], { encoding: "utf8" });
    const preview = run();
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(JSON.parse(preview.stdout).converted, 2);
    assert.equal(JSON.parse(preview.stdout).applied, false);
    assert.equal(readFileSync(file, "utf8"), original);
    assert.deepEqual(readdirSync(dir), ["root.jsonl"]);

    const apply = run("--apply");
    assert.equal(apply.status, 0, apply.stderr);
    assert.equal(JSON.parse(apply.stdout).backup, file + backupSuffix);
    const migrated = readFileSync(file, "utf8");
    assert.ok(migrated.startsWith(unrelated));
    assert.ok(migrated.slice(unrelated.length).includes("\r\n"));
    assert.equal(migrated.endsWith("\n"), false);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(readFileSync(file + backupSuffix, "utf8"), original);

    const inode = statSync(file).ino;
    const again = run("--apply");
    assert.equal(again.status, 0, again.stderr);
    assert.equal(JSON.parse(again.stdout).converted, 0);
    assert.equal(statSync(file).ino, inode);
    assert.equal(readFileSync(file, "utf8"), migrated);
    assert.equal(readFileSync(file + backupSuffix, "utf8"), original);
  }));

test("rejects ambiguous or invalid inputs without modifying files", () =>
  fixture((file, dir) => {
    const good = checkpoint("a", null, base([thread("/root/a")]));
    const examples: [unknown[], RegExp][] = [
      [[good, checkpoint("b", "a", {}, "pi-subagent:registry:v9")], /unsupported registry/],
      [
        [
          good,
          checkpoint(
            "b",
            "a",
            { version: 1, rootSessionId: "root", changes: [] },
            REGISTRY_DELTA_ENTRY,
          ),
        ],
        /mixed fork v2 and upstream delta/,
      ],
      [[good, checkpoint("a", "a", patch([]))], /duplicate entry/],
      [[checkpoint("a", "b", base([])), checkpoint("b", "a", patch([]))], /cycle/],
      [[checkpoint("a", null, patch([]))], /without a baseline/],
      [[good, checkpoint("b", "a", { ...patch([]), unknown: true })], /unknown v2 field/],
      [[good, checkpoint("b", "a", patch([], "other-root"))], /crosses root/],
      [
        [good, checkpoint("b", "a", patch([{ kind: "remove", path: "/missing" }]))],
        /unknown thread/,
      ],
      [
        [good, checkpoint("b", "a", patch([{ kind: "unset", path: "/root/a", keys: ["task"] }]))],
        /cannot be unset/,
      ],
      [[good, { ...checkpoint("b", "a", patch([])), id: null }], /invalid registry envelope/],
    ];
    for (const [entries, expected] of examples) {
      const original = lines(...entries);
      writeFileSync(file, original);
      assert.throws(() => migrateRegistry(file, true), expected);
      assert.equal(readFileSync(file, "utf8"), original);
      assert.deepEqual(readdirSync(dir), ["root.jsonl"]);
    }
  }));

test("does not follow input symlinks or overwrite an existing backup", () =>
  fixture((file, dir) => {
    const original = lines(checkpoint("a", null, base([])));
    writeFileSync(file, original);
    writeFileSync(file + backupSuffix, "existing backup");
    const alias = join(dir, "alias.jsonl");
    symlinkSync(file, alias);
    assert.throws(() => migrateRegistry(alias, true), /ELOOP/);
    assert.throws(() => migrateRegistry(file, true), /EEXIST/);
    assert.equal(readFileSync(file, "utf8"), original);
    assert.equal(readFileSync(file + backupSuffix, "utf8"), "existing backup");
    assert.deepEqual(readdirSync(dir).sort(), [
      "alias.jsonl",
      "root.jsonl",
      "root.jsonl" + backupSuffix,
    ]);
  }));

test("refuses publication if the input changes after conversion", () =>
  fixture((file, dir) => {
    const original = lines(checkpoint("a", null, base([])));
    writeFileSync(file, original);
    const preload = join(dir, "append-on-sync.mjs");
    writeFileSync(
      preload,
      `
      import fs from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const sync = fs.fsyncSync;
      fs.fsyncSync = (...args) => {
        fs.fsyncSync = sync;
        syncBuiltinESMExports();
        fs.appendFileSync(process.env.MIGRATION_TEST_FILE, "changed\\n");
        return sync(...args);
      };
      syncBuiltinESMExports();
    `,
    );
    const run = spawnSync(
      process.execPath,
      ["--import", "tsx", "--import", preload, cli, "--apply", file],
      {
        encoding: "utf8",
        env: { ...process.env, MIGRATION_TEST_FILE: file },
      },
    );
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /input changed during migration/);
    assert.equal(readFileSync(file, "utf8"), original + "changed\n");
    assert.equal(existsSync(file + backupSuffix), false);
    assert.deepEqual(readdirSync(dir).sort(), ["append-on-sync.mjs", "root.jsonl"]);
  }));

test("large retained data is not recopied on interleaved branches", () =>
  fixture((file) => {
    const huge = thread("/root/large", "大".repeat(500_000)); // spans read chunks
    const entries = [checkpoint("base", null, base([huge]))];
    for (let i = 0; i < 40; i++) {
      for (const prefix of ["left", "right"]) {
        entries.push(
          checkpoint(
            prefix + i,
            i ? prefix + (i - 1) : "base",
            patch([{ kind: "set", path: huge.view.path, view: { sessionLeafId: prefix + i } }]),
          ),
        );
      }
    }
    writeFileSync(file, lines(...entries));
    const result = migrateRegistry(file, true);
    assert.equal(result.snapshots, 1);
    assert.equal(result.deltas, 80);
    assert.equal(result.outputBytes, statSync(file).size);
    assert.ok(result.outputBytes < result.inputBytes * 1.02);
  }));

test("dry run flags and apply refuses excessive growth from unavoidable full snapshots", () =>
  fixture((file, dir) => {
    const huge = thread("/root/large", "x".repeat(4 * (1 << 20)));
    const entries = [checkpoint("base", null, base([huge]))];
    for (let i = 0; i < 17; i++) {
      entries.push(
        checkpoint(
          `add-${i}`,
          i ? `remove-${i - 1}` : "base",
          patch([{ kind: "insert", thread: thread("/root/transient") }]),
        ),
      );
      entries.push(
        checkpoint(`remove-${i}`, `add-${i}`, patch([{ kind: "remove", path: "/root/transient" }])),
      );
    }
    const original = lines(...entries);
    writeFileSync(file, original);
    const preview = migrateRegistry(file);
    assert.equal(preview.snapshots, 18);
    assert.ok("exceedsGrowthLimit" in preview && preview.exceedsGrowthLimit);
    assert.throws(() => migrateRegistry(file, true), /migration would exceed .* output bytes/);
    assert.equal(readFileSync(file, "utf8"), original);
    assert.deepEqual(readdirSync(dir), ["root.jsonl"]);
  }));
