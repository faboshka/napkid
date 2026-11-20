# 0013. Watching the root with the platform watcher, as a hint (P4)

Status: Accepted for macOS; Windows and Linux pending the next CI run

Date: 2026-11-20

## Context

Other programs may create, edit, and delete issue files while a workspace is open, and the board has
to follow (spec 11). The spec proposed chokidar on the root, or `fs.watch` with debouncing, and asked a
spike to look at editors that save by rename, missed events, and idle load (P4).

## Decision

1. `fs.watch` on the workspace root, not recursive. No new dependency. The filesystem interface has
   an optional `watchRoot`; the Node.js adapter implements it with `fs.watch`, the in-memory adapter
   reports its own changes, so the session is tested without a real watcher.
2. A notification is a hint and nothing more. One for a name that is not an issue candidate is
   dropped. Any other one starts a timer of 200 ms; when it runs, the whole root is reconciled. Many
   hints in a burst cause one reconciliation.
3. Reconciliation is the scan that also builds the index when a workspace opens (spec 11.3). It goes
   through the session's queue, so it never runs between the steps of a write. A file whose size and
   modification time are as the index remembers them is not read again, unless that time lies within
   two seconds of the last look: file systems with coarse clocks would hide a second write.
4. The app's own writes cause hints like any other. The reconciliation that follows finds the content
   the index already has and reports nothing (spec 11.4).
5. A full reconciliation also runs when the window regains focus and on Refresh. A watcher that
   reports an error is treated as a hint.
6. The session emits one event per issue that was added, changed, or removed, and one when the list
   of Problems changed. The window asks for the list again once per burst.

## Alternatives considered

- chokidar: a second layer over the same system calls. Its value is in recursive watching, in
  polling fallbacks, and in telling event kinds apart, none of which this design needs.
- Reconciling only the named file: fewer system calls per hint, but a second code path next to the
  full scan, and wrong whenever the hint is.

## Consequences

- An editor that saves by writing a temporary file and renaming it is followed: both names are
  reported, and the scan looks at what is there afterwards. A test does exactly that on a real
  directory.
- A missed event is repaired by the next focus or Refresh, not earlier.
- One hint costs one listing of the root and one `stat` per issue file. That is fine for a few
  thousand issues; the performance work of Phase 7 measures it at the reference size.
- `config.yaml` is not watched yet. Handling its external edits is Phase 6 (spec 7.10).
- Not verified yet: `fs.watch` on Windows and Linux, until the integration test has run there.
