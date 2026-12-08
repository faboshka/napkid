# 0009. The workspace lock (P5)

Status: Accepted; one row added to its table by 0026

Date: 2026-11-20

## Context

At most one napkid instance may have a workspace open (INV-14). Node.js has no file lock that the
operating system releases when a process ends, and a native addon is ruled out (spec 4.7). The spec
defines a lock file protocol (10.8) and asks a spike to confirm stale detection, takeover, and the
loss of a lock.

## Decision

1. `.napkid/lock` is created with an exclusive create. It is JSON: `format`, `instance_id` (random
   per opening), `host`, `pid`, `app_version`, `acquired_at`, `refreshed_at`. The holder rewrites it
   every 10 seconds by staging and renaming, so a reader never sees half a file.
2. An existing lock is judged by the table of spec 10.8, with two rows added:
   - same host, a process with that ID is running, but the lock was not refreshed for 60 seconds: the
     user is asked. After a restart the ID has most likely gone to another program, and without this
     row such a workspace would stay locked for good;
   - a lock file that cannot be read: the user is asked.
3. "Ask the user" is a `WORKSPACE_LOCKED` error that carries a takeover token. Opening again with the
   token takes the lock over; a token for a different lock is refused. A stale lock on the same host
   is taken over without asking, and the log says so.
4. A takeover replaces the file in one step and reads it back. Of two instances that take over at the
   same moment, the one whose record is gone finds out there, or at its first write.
5. Before every commit point, and at every refresh, the holder checks that the file still names its
   `instance_id`. If not, it stops writing, reports `WORKSPACE_LOCK_LOST`, and the session is over. On
   closing, the holder removes the file only if it is still its own.
6. Whether a process is running is asked of the operating system without affecting the process. Time,
   host name, process ID, and that question are supplied to the core from outside, so tests decide
   them.

## Alternatives considered

- A lock directory (creating a directory is atomic everywhere): cannot hold the holder's record in the
  same step.
- A library: the common ones use the modification time and a timer as well, add their own retry and
  staleness rules, and do not know about hosts.
- Taking over an unreadable lock without asking: it cannot be told apart from a lock written by a
  newer napkid in another format.

## Consequences

- A crash while the lock file itself is being written can leave a truncated file. The next start then
  asks before taking over. Crash-point enumeration shows this is the only point where that happens.
- Two instances that take over at the same moment can both believe they hold the lock until the next
  commit point or refresh. Neither writes after that check fails.
- Clocks of two computers that share a folder can disagree by more than 60 seconds. The protocol then
  errs toward asking. Shared folders with two writers are not supported (spec 5.6).
- Not verified yet: the process question on Windows and Linux, until the integration tests have run
  there.
