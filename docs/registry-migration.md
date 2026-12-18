# Move fork registry v2 sessions to upstream format

Before loading the updated plugin, **stop every Pi process that can write the affected
sessions**, including background child sessions. The upstream plugin does not read
`pi-subagent:registry:v2`; opening an unconverted session can hide its child state.
From a developer checkout with dependencies installed, run:

```sh
# Preview; writes nothing. Pass explicit files, not directories.
node --import tsx scripts/migrate-registry.ts /path/to/session.jsonl

# Replace each file atomically and keep its original next to it.
node --import tsx scripts/migrate-registry.ts --apply /path/to/session.jsonl
```

Pass multiple paths to handle multiple root sessions, including any separately saved
forks. The command does not discover sessions or follow references to child transcript
files. A file with no v2 entries is left alone, so applying twice is safe. The tool
prints one JSON report per file with the number of converted entries, full snapshots,
deltas (including unchanged checkpoints), and input/output sizes. A failure stops the
command; earlier files in the same invocation may already have been migrated.

Apply verifies each generated checkpoint against upstream replay before publication.
It writes a private temporary file next to the session, fsyncs it, creates
`<session>.before-registry-migration` as a no-clobber backup, and atomically renames
the temporary file over the session. The input's identity, size and timestamps are
checked during migration. These are **not locks**; do not run Pi in parallel. The
filesystem must support hard links and atomic renames. Symlink inputs and inputs with
existing hard links are refused for apply. If a failure happens after the backup is
created, the backup may remain.

For rollback, stop Pi again and restore the backup over the migrated session before
running the old plugin. Keep the migrated copy separately if it has new activity you
want to preserve; restoring the backup does not merge any of that activity. Backups
contain the full private session; do not publish them.

## Format and limits

- The converter preserves entry IDs, parent IDs, envelope fields, and all unrelated
  lines byte-for-byte. Existing v1 snapshots remain unchanged. A v2 record is decoded
  along its own parent chain, even when branches interleave in file order. Unchanged
  registry records become empty upstream deltas, so tree nodes remain addressable.
- Upstream deltas cannot represent removal or reordering of existing threads. Those
  checkpoints, root changes and the first checkpoint on a branch without a base need
  full snapshots. Apply refuses output past the greater of four times the input size
  or the input size plus 64 MiB. Dry run reports the estimated size and whether this
  limit would be exceeded.
- The converter rejects malformed registry data, unknown registry types, duplicate
  entry IDs and parent cycles. It also rejects files mixing fork v2 records with
  upstream deltas: those files may already have been written by both versions, so the
  tool does not guess which state is authoritative. Invalid JSON lines ignored by Pi
  are copied unchanged, not repaired.
- Processing is streaming, with an in-memory index of entry IDs and a small cache of
  registry states. An old branch outside that cache may require replaying its ancestors.
  Temporary output needs free space beside the session; backups keep the old file's
  storage occupied until removed manually.
