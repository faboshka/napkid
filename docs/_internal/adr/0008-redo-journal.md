# 0008. Transactions through a redo journal (P9)

Status: Accepted

Date: 2026-11-20

## Context

Almost every operation changes several files: an issue file and two revision files, plus `state.json`
for a creation. After a crash each operation must be completely applied or completely absent (INV-5),
the newest revision must equal the issue file (INV-6), and nothing may be overwritten that the app has
not seen (INV-1). The spec describes a redo journal (10.4) and leaves its format to a spike.

## Decision

1. One transaction is one directory and one file under `.napkid/recovery/transactions/`:
   `<id>/` holds the staged file contents, `<id>.json` is the journal. The ID is a random UUID.
2. The journal is JSON: `format` (1), `id`, `created_at`, `operation` (a short text for the recovery
   screen), and `steps` in order. A step is one of
   - `put`: staged file, target path, the hash the target must have before (or `null` for "must not
     exist"), the hash it has after;
   - `move`: from, to, and what is expected at `from` (a file with a hash, or a directory);
   - `remove`: path and what is expected there.
3. The journal appears in one step: it is written into the staging directory and renamed to its
   place. That rename is the commit point. Before it, every target is checked against its expected
   state and the lock is verified; a mismatch aborts with nothing changed.
4. Every step is idempotent. A `put` whose target already has the hash after it is skipped, a `move`
   whose source is gone and whose destination matches is skipped, a `remove` of something absent is
   skipped. A target that is neither in its state before nor in its state after stops the
   transaction as needing attention; it is never overwritten.
5. Finishing removes the journal first, then the staging directory. Recovery on open deletes staging
   without a journal, applies journals, and reports the first one it cannot finish. A journal that
   cannot be read, or that names staged content outside its own directory, is reported and not
   followed.
6. Within one issue the order is: revision of an external edit (if the file differs from the newest
   revision), then the issue file, then its new revision. A creation puts `state.json` first, so a
   crash can leave the ID counter ahead of the files but never behind (INV-8). The issue file comes
   before its revision because it is the path other programs touch: a surprise there stops the
   transaction before anything about it enters the history.
7. Setting a transaction aside moves `staged/` and then `journal.json` into
   `.napkid/recovery/set-aside/<id>/`. The staged content moves first, so an interruption leaves a
   journal that is still reported, not content that is discarded as uncommitted.

## Alternatives considered

- An undo journal (save the old contents, then write in place): rolls back instead of forward, needs
  the old content of everything it touches, and in-place writes are what spec 10.3 forbids.
- Appending the revision first and marking it aborted when the file write fails, as the reference
  project did: leaves revisions that never matched the file, against INV-6 and INV-7.
- One journal file holding the new contents inline: large for bulk changes, and applying it is a write
  where applying a staged file is a rename.

## Consequences

- Crash-point enumeration passes for the journal itself with every kind of step, and for creating an
  issue, changing a field, saving a description, a change that first records an external edit, and
  the first change of a hand-written file. The format carries `move` and `remove` for the lifecycle
  operations of Phase 5; they are tested at the level of the journal.
- Between checking a target and renaming over it there is a moment in which another program can still
  change the file. No file API closes that gap. The check before the commit point and the check in
  each step make it as short as two system calls.
- A transaction that needs attention blocks the workspace until the user decides (spec 10.5).
