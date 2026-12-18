import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { isUtf8 } from "node:buffer";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  REGISTRY_DELTA_ENTRY,
  REGISTRY_ENTRY,
  RegistryWriter,
  readRegistry,
  type RegistryDelta,
  type SavedRegistry,
} from "../src/orch/registry.ts";
import { REGISTRY_V2, applyRegistry, type RegistryState } from "./legacy-registry.ts";

const CHUNK_BYTES = 1 << 20;
const CACHE_SIZE = 4;
const MIN_GROWTH_ALLOWANCE = 64 * (1 << 20);
const BACKUP_SUFFIX = ".before-registry-migration";
const registryType = (value: string) => /^pi-subagent:registry(?:-delta)?:/.test(value);
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface Line {
  offset: number;
  bytes: Buffer;
  newline: boolean;
}

/** Streaming, including the original bytes of unrelated lines and their line endings. */
function* readLines(fd: number): Generator<Line> {
  const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
  let pending: Buffer[] = [];
  let offset = 0;
  for (let position = 0; ;) {
    const count = readSync(fd, chunk, 0, chunk.length, position);
    if (!count) break;
    const view = chunk.subarray(0, count);
    let start = 0;
    for (let end = view.indexOf(10); end >= 0; end = view.indexOf(10, start)) {
      const piece = view.subarray(start, end);
      const bytes = pending.length ? Buffer.concat([...pending, piece]) : piece;
      yield { offset, bytes, newline: true };
      pending = [];
      start = end + 1;
      offset = position + start;
    }
    if (start < count) pending.push(Buffer.from(view.subarray(start)));
    position += count;
  }
  if (pending.length) yield { offset, bytes: Buffer.concat(pending), newline: false };
}

function parseLine(bytes: Buffer): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    return object(value) ? value : undefined;
  } catch {
    return undefined; // Pi ignores corrupt JSON lines; preserve them verbatim.
  }
}

interface Checkpoint {
  line: number;
  offset: number;
  length: number;
  id: string;
  parent: string | null;
  full: boolean;
  v2: boolean;
}

/** Index only the ancestry and byte offsets; definitions and transcripts stay on disk. */
function buildIndex(fd: number) {
  const parents = new Map<string, string | null>();
  const checkpoints = new Map<string, Checkpoint>();
  const byLine = new Map<number, Checkpoint>();
  let v2Count = 0;
  let hasDelta = false;
  let line = 0;
  for (const { offset, bytes } of readLines(fd)) {
    line++;
    const entry = parseLine(bytes);
    if (!entry || entry.type === "session") continue;
    const { id, parentId, type, customType } = entry;
    const isRegistry = typeof customType === "string" && registryType(customType);
    if (isRegistry) {
      if (
        type !== "custom" ||
        typeof id !== "string" ||
        !id ||
        (parentId !== null && typeof parentId !== "string") ||
        !isUtf8(bytes)
      )
        throw new Error(`line ${line}: invalid registry envelope`);
      if (
        customType !== REGISTRY_V2 &&
        customType !== REGISTRY_ENTRY &&
        customType !== REGISTRY_DELTA_ENTRY
      )
        throw new Error(`line ${line}: unsupported registry type ${customType}`);
      if (customType === REGISTRY_DELTA_ENTRY) hasDelta = true;
      else {
        const v2 = customType === REGISTRY_V2;
        const checkpoint: Checkpoint = {
          line,
          offset,
          length: bytes.length,
          id,
          parent: parentId,
          full: !v2 || (object(entry.data) && entry.data.op === "base"),
          v2,
        };
        checkpoints.set(id, checkpoint);
        byLine.set(line, checkpoint);
        if (v2) v2Count++;
      }
    }
    if (typeof id !== "string") continue;
    if (parents.has(id)) throw new Error(`line ${line}: duplicate entry ID`);
    parents.set(id, typeof parentId === "string" ? parentId : null);
  }
  if (v2Count && hasDelta)
    throw new Error(
      "mixed fork v2 and upstream delta entries; refusing to guess which registry is authoritative",
    );
  const visited = new Set<string>();
  for (const start of parents.keys()) {
    const path = new Set<string>();
    let id: string | null = start;
    while (id !== null && parents.has(id) && !visited.has(id)) {
      if (path.has(id)) throw new Error("cycle in the parentId graph");
      path.add(id);
      id = parents.get(id)!;
    }
    for (const id of path) visited.add(id);
  }
  return { parents, checkpoints, byLine, v2Count };
}

type Index = ReturnType<typeof buildIndex>;

class Ancestry {
  private nearest = new Map<string, Checkpoint | null>();
  private states = new Map<string, RegistryState>();

  constructor(
    private fd: number,
    private index: Index,
  ) {}

  ancestor(id: string | null): Checkpoint | undefined {
    const path: string[] = [];
    let result: Checkpoint | null = null;
    while (id !== null && this.index.parents.has(id)) {
      const cached = this.nearest.get(id);
      if (cached !== undefined) {
        result = cached;
        break;
      }
      const checkpoint = this.index.checkpoints.get(id);
      if (checkpoint) {
        result = checkpoint;
        break;
      }
      path.push(id);
      id = this.index.parents.get(id)!;
    }
    for (const id of path) this.nearest.set(id, result);
    return result ?? undefined;
  }

  stateAt(checkpoint: Checkpoint): RegistryState {
    let current: Checkpoint | undefined = checkpoint;
    let state: RegistryState | undefined;
    const chain: Checkpoint[] = [];
    while (current) {
      state = this.states.get(current.id);
      if (state) break;
      chain.push(current);
      if (current.full) break;
      current = this.ancestor(current.parent);
    }
    for (const item of chain.reverse()) {
      const bytes = Buffer.allocUnsafe(item.length);
      for (let done = 0; done < bytes.length;) {
        const count = readSync(this.fd, bytes, done, bytes.length - done, item.offset + done);
        if (!count) throw new Error(`line ${item.line}: input shortened during migration`);
        done += count;
      }
      state = this.apply(item, parseLine(bytes), state);
    }
    return state!;
  }

  apply(
    checkpoint: Checkpoint,
    entry: Record<string, unknown> | undefined,
    previous?: RegistryState,
  ) {
    const expectedType = checkpoint.v2 ? REGISTRY_V2 : REGISTRY_ENTRY;
    if (
      !entry ||
      entry.id !== checkpoint.id ||
      entry.parentId !== checkpoint.parent ||
      entry.type !== "custom" ||
      entry.customType !== expectedType
    )
      throw new Error(`line ${checkpoint.line}: checkpoint changed between passes`);
    let state: RegistryState;
    try {
      state = applyRegistry(previous, expectedType, entry.data);
    } catch (error) {
      throw new Error(`line ${checkpoint.line}: ${String(error)}`);
    }
    this.states.delete(checkpoint.id);
    this.states.set(checkpoint.id, state);
    if (this.states.size > CACHE_SIZE) this.states.delete(this.states.keys().next().value!);
    return state;
  }
}

interface ConversionStats {
  converted: number;
  snapshots: number;
  deltas: number;
  unchanged: number;
  outputBytes: number;
}

function convert(
  fd: number,
  index: Index,
  maxOutputBytes: number,
  output?: number,
): ConversionStats {
  const ancestry = new Ancestry(fd, index);
  const stats = { converted: 0, snapshots: 0, deltas: 0, unchanged: 0, outputBytes: 0 };
  const newline = Buffer.from("\n");
  const emit = (bytes: Buffer) => {
    stats.outputBytes += bytes.length;
    if (output !== undefined) {
      if (stats.outputBytes > maxOutputBytes)
        throw new Error(
          `migration would exceed ${maxOutputBytes} output bytes; use a dry run to inspect the estimate`,
        );
      for (let done = 0; done < bytes.length;) {
        const count = writeSync(output, bytes, done, bytes.length - done);
        if (!count) throw new Error("short write to temporary file");
        done += count;
      }
    }
  };
  let staged: { customType: string; data: SavedRegistry | RegistryDelta } | undefined;
  const writer = new RegistryWriter((customType, data) => {
    staged = { customType, data };
  });
  let writerId: string | undefined;
  let line = 0;
  for (const { bytes, newline: hasNewline } of readLines(fd)) {
    const checkpoint = index.byLine.get(++line);
    if (!checkpoint) emit(bytes);
    else {
      const entry = parseLine(bytes);
      const parent = checkpoint.v2 ? ancestry.ancestor(checkpoint.parent) : undefined;
      const previous = parent ? ancestry.stateAt(parent) : undefined;
      const next = ancestry.apply(checkpoint, entry, previous);
      if (!checkpoint.v2)
        emit(bytes); // Keep pre-fork full v1 checkpoints byte-for-byte.
      else {
        if (writerId !== parent?.id) {
          writer.reset();
          // Seed with that branch's state rather than emit a full snapshot at each switch.
          if (previous) writer.write(previous.rootSessionId, previous.threads);
        }
        staged = undefined;
        writer.write(next.rootSessionId, next.threads);
        writerId = checkpoint.id;
        if (!staged) stats.unchanged++;
        // Preserve the entry ID/parent chain even when the writer normally skips a no-op.
        const record = staged ?? {
          customType: REGISTRY_DELTA_ENTRY,
          data: { version: 1, rootSessionId: next.rootSessionId, changes: [] },
        };
        const encoded = JSON.stringify({ ...entry, ...record });
        // Prove this emitted edge replays against its ancestor in the actual upstream reader.
        // Inductively this covers every leaf, including branches through non-registry entries.
        const parsed = JSON.parse(encoded) as SessionEntry & Record<string, unknown>;
        const base = previous
          ? [
              {
                type: "custom",
                customType: REGISTRY_ENTRY,
                data: { version: 1, ...previous },
              } as SessionEntry,
            ]
          : [];
        const rebuilt = readRegistry([...base, parsed]);
        if (!isDeepStrictEqual(rebuilt, { version: 1, ...next }))
          throw new Error(`line ${line}: upstream replay does not reproduce the registry`);
        const { data: _1, customType: _2, ...original } = entry!;
        const { data: _3, customType: _4, ...envelope } = parsed;
        if (!isDeepStrictEqual(original, envelope))
          throw new Error(`line ${line}: envelope changed`);
        stats.converted++;
        if (record.customType === REGISTRY_ENTRY) stats.snapshots++;
        else stats.deltas++;
        emit(Buffer.from(encoded + (bytes[bytes.length - 1] === 13 ? "\r" : "")));
      }
    }
    if (hasNewline) emit(newline);
  }
  if (stats.converted !== index.v2Count) throw new Error("input changed between passes");
  return stats;
}

function snapshot(fd: number, path: string) {
  const file = fstatSync(fd, { bigint: true });
  const named = lstatSync(path, { bigint: true });
  if (!file.isFile() || !named.isFile() || file.dev !== named.dev || file.ino !== named.ino)
    throw new Error("input path must still refer to the opened regular file");
  const { dev, ino, size, mtimeNs, ctimeNs, nlink } = file;
  return { dev, ino, size, mtimeNs, ctimeNs, nlink };
}

function assertUnchanged(
  fd: number,
  path: string,
  before: ReturnType<typeof snapshot>,
  linked = false,
) {
  const now = snapshot(fd, path);
  // Creating our backup hard link changes ctime and nlink, not data, mtime, or inode.
  const expected = linked ? { ...before, ctimeNs: now.ctimeNs, nlink: before.nlink + 1n } : before;
  if (!isDeepStrictEqual(now, expected))
    throw new Error("input changed during migration; stop all Pi processes before retrying");
}

function syncDirectory(path: string) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } catch (error) {
    if (!["EINVAL", "ENOTSUP"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  } finally {
    closeSync(fd);
  }
}

export function migrateRegistry(path: string, apply = false) {
  const file = resolve(path);
  const parent = dirname(file);
  const backup = file + BACKUP_SUFFIX;
  const temp = join(parent, `.${basename(file)}.registry-${randomBytes(8).toString("hex")}.tmp`);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let output: number | undefined;
  let ownsTemp = false;
  try {
    const before = snapshot(fd, file);
    const index = buildIndex(fd);
    assertUnchanged(fd, file, before);
    const inputBytes = Number(before.size);
    const info = { file, inputBytes };
    if (!index.v2Count)
      return {
        ...info,
        converted: 0,
        snapshots: 0,
        deltas: 0,
        unchanged: 0,
        outputBytes: inputBytes,
        applied: false,
      };
    if (apply) {
      if (before.nlink !== 1n) throw new Error("cannot replace a file with existing hard links");
      output = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
      ownsTemp = true;
    }
    const maxOutputBytes = Math.max(4 * inputBytes, inputBytes + MIN_GROWTH_ALLOWANCE);
    const stats = convert(fd, index, maxOutputBytes, output);
    assertUnchanged(fd, file, before);
    if (output === undefined)
      return {
        ...info,
        ...stats,
        applied: false,
        exceedsGrowthLimit: stats.outputBytes > maxOutputBytes,
      };

    fsyncSync(output);
    fsyncSync(fd);
    assertUnchanged(fd, file, before);
    linkSync(file, backup); // Never overwrites an existing backup, even if it just appeared.
    syncDirectory(parent);
    assertUnchanged(fd, backup, before, true);
    assertUnchanged(fd, file, before, true);
    renameSync(temp, file); // Same directory: readers see either the old file or the complete new one.
    ownsTemp = false;
    syncDirectory(parent);
    return { ...info, ...stats, applied: true, backup };
  } finally {
    if (output !== undefined) closeSync(output);
    closeSync(fd);
    if (ownsTemp) unlinkSync(temp);
  }
}

const usage =
  "Usage: node --import tsx scripts/migrate-registry.ts [--apply] [--] SESSION.jsonl ...\n" +
  "Dry run by default. Stop all Pi processes before applying. No directories are searched.";

function main(argv: string[]): number {
  let apply = false;
  let positional = false;
  const paths: string[] = [];
  for (const arg of argv) {
    if (!positional && arg === "--") positional = true;
    else if (!positional && arg === "--apply") apply = true;
    else if (!positional && arg === "--help") {
      console.log(usage);
      return 0;
    } else if (!positional && arg.startsWith("-")) {
      console.error(`Unknown option: ${arg}\n${usage}`);
      return 2;
    } else paths.push(arg);
  }
  if (!paths.length) {
    console.error(usage);
    return 2;
  }
  for (const path of paths) {
    try {
      console.log(JSON.stringify(migrateRegistry(path, apply)));
    } catch (error) {
      console.error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
