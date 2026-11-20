# Phase 1 findings (2026-11-20)

What the four spikes of Phase 1 found, what went wrong on the way, and what is still unverified. The
decisions themselves are in ADRs 0006 to 0011.

## P2: the YAML library

Probed `yaml` 2.9.1 with `keepSourceTokens`. What matters for editing in place:

- A scalar has `range = [start, end of value, end of node]`. `source.slice(start, end of value)` is
  exactly the value: quotes included, a comment behind it and the line ending excluded. Anchors and
  tags sit in front of `start`, in the separator tokens of the pair.
- A block scalar's range runs to the end of its last line, line ending included. A replacement has to
  put a line ending back.
- A block sequence starts at its first dash; the dash of each item is a token of its own, which gives
  the line an item starts on. A comment line between two items belongs to the item after it.
- `key:` with nothing behind it has a value node without a source token, positioned at the line
  ending. The colon is found in the separator tokens.
- An unquoted `404`, `true`, or `1.0` is a number or boolean with the text still in `source`.
- The parser reports duplicate keys, tab indentation, and a second document as errors. It does not
  report an alias without an anchor: that fails only when the value is used. The reader therefore
  walks the document once and checks every alias.
- `toJS()` refuses documents in which aliases multiply ("excessive alias count"). The configuration is
  read through it; issue frontmatter is not.
- Printing a string through the library leaves U+2028, U+0085, and a byte-order mark as raw
  characters inside double quotes. The app writes its own double-quoted strings and escapes them.
- Error messages end with a position and a source excerpt. The reader cuts those off and reports the
  line separately.

## P3: durable writes

- All three systems are covered by the same code; what differs is the directory flush (none on
  Windows) and which errors count as "busy" (also "access denied" on Windows, for rename and remove).
- A flush on macOS waits for the drive. The first version of the crash sweep on a real directory took
  14 seconds for one operation; it now takes one state per filesystem call, about 4 seconds, and the
  complete sweep runs in memory in a fraction of a second.
- Node.js opens files on Windows in a sharing mode that lets other processes rename and delete them.
  A file held by Node.js itself therefore never blocks a rename, and a test of busy files needs a
  second process that opens the file without sharing. The two tests start PowerShell for that.

Not verified: every Windows and Linux result. The Windows-only tests have never run anywhere. If they
fail on the first CI run, look first at how long the helper process takes to start and to open the
file (the test waits up to 30 seconds for a marker file), then at the error code the rename reports.

## P5: the lock

- Crash-point enumeration over "open the workspace" found one state the protocol had not considered:
  a crash while the lock file itself is being written leaves half a file. It names nobody, so it
  cannot be judged as stale. It is treated like an unreadable lock: the user confirms the takeover.
- A process ID that is "running" proves little after a restart. The table of spec 10.8 got a row for
  a lock on the same host that nobody refreshed for a minute.
- The lock is refreshed outside the operation queue. A long operation must not make the lock look
  abandoned.

## P9: the journal

- The order of the steps matters only for transactions that are set aside. With the issue file
  first, a transaction that stops at a changed issue file has added nothing to the history; with the
  revisions first, the history would hold a revision for a change that never reached the file.
- A test that changed a file "after the check" by intercepting the rename showed the limit of the
  design: between the check inside a step and the rename there is no way to notice a change. The
  test now changes the file before the commit rename, which the step does notice. The remaining gap
  is described in ADR 0008.
- Counting only mutating calls keeps the sweep small: 17 calls for the journal test with five steps,
  and a session operation including the opening of the workspace stays in the same range. Each is
  run three times per call, for the three ways a crash can cut a call short.

## First CI run

All jobs were green on Linux and macOS. On Windows one test of 1690 failed; the two tests that hold a
file open from another process ran there for the first time and passed, with the helper process
starting fast enough.

The failure was in the contract tests of the Node.js adapter: creating `file/below`, where `file` is
a file, was expected to fail as "not a directory" and failed as "not found". The adapter had passed
on what the system said, and for a file where a folder belongs the systems disagree: Windows reports
the path as not found, the others report that a part of it is not a directory.

What changed:

- The adapter already looks at every folder on the way to a path, to refuse symbolic links. It now
  also reports a file it finds there, for every call, before the system is asked.
- Where the adapter has already looked at an entry, it decides from that and not from a later error:
  reading a folder, listing a file, creating over something that exists, and renaming a folder over a
  file. The last one matters on Windows, where it is reported as "access denied", which the adapter
  would have taken for a busy file and retried for two seconds.
- The contract tests got one test that puts a file where a folder belongs and goes through every
  call. It runs against both adapters on every system.

How it was checked without a Windows machine: the adapter's table of error codes was changed for one
run so that the local system's "not a directory" reads as "not found", which is what Windows
answers. With that, the adapter as committed fails the contract tests and the fixed one passes.

The deprecation warning in the Windows logs (`DEP0190`) comes from the installer of the pnpm setup
action, not from this repository.

## Second CI run: a slow start on Windows

One end-to-end test failed on Windows, the first of six: the heading of the app was not on the page
within the five seconds an assertion waits. The other five passed.

Nothing in the app had changed. The numbers point at the machine: the first test took 9.0 seconds
where it had taken 3.2 in the green run before, and the second took 4.7 where it had taken 0.8. From
the third test on the times were normal. The first start of the app on a fresh runner pays for cold
caches and for whatever reads the newly installed runtime, and this time that cost more than five
seconds. The page snapshot that Playwright uploaded with the run was not looked at; it would show an
empty page if this reading is right.

Reproduced locally by delaying the first render by seven seconds: the same test fails with the same
message. What changed:

- `launch()` in `apps/desktop/e2e/app.ts` now waits until the app has put something on the page,
  with its own limit of 30 seconds, before it hands the page to the test. Until now the first
  assertion of each test did that waiting, with the five seconds meant for an assertion. No assertion
  and no assertion timeout changed.
- The regression test for a reload during the first load asks for the page without that wait.
- Playwright's collection of git information is switched off. On CI it ran git commands, including a
  fetch from the network that timed out after three seconds right before the tests started, for a
  report that the list reporter does not produce.

With the seven-second delay in place the changed fixture passes; without the delay all six tests pass
as before.

## Mistakes worth not repeating

- The end-to-end tests let their first assertion wait for the app to start. An assertion's timeout is
  sized for a change on a running page, not for a cold start, and nobody had chosen five seconds as a
  limit for starting.

- The Node.js adapter mapped error codes of the system to its own reasons and the tests asserted the
  reasons. That is a hidden dependence on one system's codes. Where the adapter can look first, it
  should, and the tests of an adapter belong in the contract suite that runs on every system.

- A regular expression with the characters U+2028 and U+2029 written as raw characters does not
  parse: they end the line. They arrived raw because an escape was decoded on the way into the file.
  Sources now build such characters from code points, and the linter rejects control characters in
  regular expressions anyway.
- Biome tried to read the fixture files and failed on the ones that are not UTF-8 on purpose. The
  fixtures directory is excluded from Biome.
- Two tests assumed a crash index by counting calls by hand and were off by three. The index now has
  a name in the test and a comment saying which call it is.
- A test for "the alias is damaged by the edit" was wrong about the intent: an alias that follows its
  anchor is behaving as written. The real danger, an alias left without its anchor, got its own check
  and test.

## Still open

- Rebalancing a column (spec 8.4) is Phase 2. Until then see ADR 0011 for what happens instead.
- The session re-reads a file when it is read or changed, but nothing watches the root: a file that
  changes on disk is noticed only at the next read of that issue or the next opening. Watching and
  reconciliation are Phase 2.
- `copyFile` is not part of the filesystem interface yet; attachments (Phase 4) bring it.
