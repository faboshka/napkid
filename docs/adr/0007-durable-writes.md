# 0007. Durable writes through a small in-house adapter (P3)

Status: Accepted for macOS and Linux; Windows pending a green run after the fix described in the
findings note

Date: 2026-11-20

## Context

Every write to a workspace has to survive a crash as "old content" or "new content", and the crash
behavior has to be testable (INV-4, INV-5, spec 10.1, 10.3). The spec proposed a small in-house
adapter and a spike on three systems, including files that another program holds open on Windows.

## Decision

1. The core reaches the disk only through `FileSystem` (`packages/core/src/persistence/`): `readFile`,
   `stat`, `list`, `makeDir`, `createExclusive`, `rename`, `remove`. Paths are relative to the
   workspace root. Path rules and the refusal of symbolic links live in one place, for INV-10.
2. Each mutating call is one step for crash analysis and is flushed before it returns: a new file is
   written and flushed, then its directory is flushed; a rename or removal is followed by a flush of
   the directories involved. Windows offers no directory flush, and none is attempted there. A
   directory flush that fails elsewhere is a warning, not a failure, because the change has happened.
3. A durable single-file write (spec 10.3) is not a primitive but a function built from two of them:
   create the staged file, rename it over the target. A crash between the two is then a state that the
   fault plan produces like any other, and recovery removes staged files it finds.
4. A rename or removal that fails as "busy" is tried again after 50, 100, 200, 400, 600, and 650 ms,
   two seconds in total. On Windows "access denied" counts as busy for these two calls, because a
   file held by another program is reported either way. After the last attempt the failure is
   reported as busy and nothing is left half-done.
5. There are three adapters: Node.js for production, an in-memory one for fast and exact tests, and a
   fault-plan wrapper around either that fails a chosen call or stops the "process" before, in the
   middle of, or after a chosen mutating call. One contract test suite runs against the Node.js and
   the in-memory adapter and keeps them alike.

## Alternatives considered

- A library for atomic writes: the ones in common use cover one file and not the journal, add retry
  policies of their own, and would still need the wrapper for fault injection.
- `writeFileDurable` as a primitive of the interface, as in the illustration of spec 10.1: the state
  between staging and renaming could then not be reached by a fault plan that wraps the adapter.
- Flushing file data only: a new file also needs its directory entry on disk.

## Consequences

- Crash-point enumeration counts calls to four functions, which keeps the number of states small
  enough to run every one of them in every test run.
- On macOS a flush is slow, because the system waits for the drive. The sweep over a real directory
  therefore uses one state per call; the complete sweep runs in memory.
- Not verified yet: everything on Windows and Linux, including the two tests that hold a file open
  from another process on Windows. They have never run. See
  [the findings note](../notes/2026-11-20-phase-1-findings.md).
