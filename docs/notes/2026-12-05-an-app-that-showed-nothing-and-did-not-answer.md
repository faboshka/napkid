# An app that showed nothing and did not answer (2026-12-05)

The job `e2e` on Linux failed in two runs of the pull request of the owner's list before 1.0.0:
the app of a test started, showed nothing, and then answered nothing. The cause is in how the
tests drive the app, not in the app: the first call of a test into the main process can break
the first page the app serves. A release cannot be driven that way and is not affected. The
fixture of the end-to-end tests was changed twice: first to keep what the app says of such a
failure, which is how the cause was found, and then to remove the cause.

## What was seen

- Run 47448409440: 67 tests passed and one did not, in `issue.spec.ts`.
- Run 47453716261: 63 passed and five did not, two of `board.spec.ts` and one each of
  `issue.spec.ts`, `recovery.spec.ts`, and `smoke.spec.ts`.

The six have nothing in common but their first line, where the app is started:

- The app started, answered the first question the fixture puts to its main process, and made
  its window.
- Nothing was on the page within the 30 seconds a start has.
- When the test ended, the fixture asked the main process which requests it had sent, as it does
  for every test, and got no answer.

The pull request changes nothing of how the app starts, and the tests had passed on Linux in
every run the owner reported green before.

## The first run: nothing to read

What Playwright kept of the first failure holds its two messages and nothing of the page. The
log of the app was not kept: it is in the profile folder of the test, and the fixture removes
that folder. The app writes its own errors to that log and to its error output, and neither was
to be had afterwards. So the fixture was changed (`e2e/app.ts`):

- The question at the end of a test waits 30 seconds for its answer. An app that gives none is
  ended as after a crash, with everything it started. A test that had passed fails with that; a
  test that had failed keeps its own reason and gets a line that says the app was silent.
  Before, the test waited until its two minutes were over, and Playwright two minutes more.
- With a test that failed, the log of the app and what its processes wrote to their output while
  the test had them are kept in the output folder of the test, under `attachments`. CI keeps
  that folder with the run.

The check behind the question is as strict as it was (INV-11): a test passes only when the app
answered and nothing went anywhere else, or when the app was already gone, as before.

## The second run: what the app said

All five failures of the second run kept the same two things. The log, with some 85
milliseconds between the entries:

```text
INFO  napkid 1.0.0 started on linux x64
ERROR page load: -9 ERR_UNEXPECTED
```

And the output of the main process, before that entry:

```text
TypeError: Cannot read properties of undefined (reading 'markResourceTiming')
    at lib/web/fetch/index.js (node:internal/deps/undici/undici:13180:42)
    ...
    at AsyncFunction.<anonymous> (node:internal/electron/js2c/browser_init:4:38896)
```

## The cause

Read from these two, and from the code of the runtime (Electron 45.3.0 with Node.js 24.22.2)
and of Playwright 1.65.0:

1. The app serves its page through `protocol.handle`. For each request Electron makes a
   `Headers` object first; the last line of the error is that place.
2. The runtime loads its fetch classes when one of them is first used, so the first request of
   the page loads them. While they load, they read `performance.markResourceTiming` once; that
   is the first line of the error. `performance` was undefined.
3. Electron catches what the handler throws, writes it to the output, and fails the request
   with `ERR_UNEXPECTED`. The page of the app is that request.
4. The app does what it does for a page that fails to load: it writes the entry to its log and
   opens an error box of the system. The main process waits inside that call until somebody
   closes the box, and under the virtual display of the job nobody does. That is the window
   with nothing on it and the main process that says nothing.
5. `performance` is a name the runtime fills when it is first read, by loading its module
   `perf_hooks`. The fetch classes load that module too, by its name, while they load.
6. Playwright reads `performance` in the main process when a test first calls into it. It does
   so over the debugger, and a call that comes over the debugger is answered wherever the main
   process happens to be, also in the middle of something else.
7. When that read comes while `perf_hooks` is in the middle of being loaded for the fetch
   classes, the runtime takes the module as it is at that moment, with nothing in it yet, and
   keeps it for the name. `performance` is undefined in that process from then on, and the fetch
   classes, a moment later, fail on it.

So a start fails when the first call of the test arrives in the few milliseconds in which the
app serves its first page. On the machine of the developer it arrives long before; on the
runners of these two runs it arrived there in one start of 68 and then in five. Why it never did
in the runs before is not known. The repository became public between them, and GitHub runs the jobs
of a public repository on other machines.

What is shown and what is read:

- Shown, by a file loaded before the app that only watches: the first read of `performance` in
  the main process is Playwright's, at the first call of the test, and the app first asks for
  the fetch classes 85 to 101 milliseconds after it was started, on macOS.
- Shown, on macOS with the built app: started with the first call 70 to 110 milliseconds after
  the start, one start of 123 failed with the same error in its output and the same entry in
  its log, with the call at 94 milliseconds. With the call at once, as the fixture makes it, or
  anywhere between 0 and 150 milliseconds in steps of 5, none of 31 failed.
- Shown, with tests that were written for it and not kept: an error box that is open keeps the
  main process from answering, on macOS. The fixture then ends the app after 30 seconds and the
  test fails with the line about the silent app, or keeps its own failure with that line beside
  it; what the main process wrote to its two outputs is in the file that is kept; and nothing
  is kept of a test that passed.
- Shown, in Node.js 24.16 without Electron and without Playwright, which is points 5 to 7 by
  themselves: a process is asked over the debugger, without a pause, to read `performance`
  whenever `perf_hooks` is in the middle of being loaded, and is then told to make a `Headers`
  object. Six times of six that failed with the error of the job, word for word, and
  `performance` was undefined afterwards. With `performance` read once before anything else,
  and then read over the debugger all through the load, it worked six times of six.

That makes it a fault of the runtime that a debugger brings out: a name that is filled on its
first read should not stay empty because the read came at a bad moment. It has not been
reported to anybody.

## Whether a release is affected

No. Only a debugger can put a read into the middle of what the main process is doing, and a
packaged build takes none: the fuse for the inspector arguments is off
([ADR 0002](../adr/0002-packaging-and-bundling.md)). The packaged smoke test starts the build
without Playwright for the same reason.

What is real for a release is the other half: should the page of the app ever fail to load, for
whatever reason, the user sees the box "napkid could not show its window" with the name of the
error, and an empty window behind it. That is as it was built and was not changed.

## What was changed to remove it

`e2e/before-the-app.cjs`, which `launch` has the runtime load before the app (`-r`). It reads
`performance` once. The name then has its value before the app starts and before any test can
call, and a name that has its value keeps it whatever is being loaded when it is read again.

What it costs: the app of a test starts with two more arguments than it would otherwise, which
it does not read, and with `perf_hooks` loaded a moment earlier than it would load it itself.

How it was tried, on macOS, besides the two runs in Node.js above: the built app started 108
times with the first call 90 to 98 milliseconds after the start, where it fails. Without the
file two starts failed; with it none did. Those numbers alone would not say much. With the
runs in Node.js they do: the fault needs a first read that comes in the middle of the load, and
the file makes the first read come before the app.

## If a start shows nothing again

Take the output of the job (`e2e-results-<system>`) and read, in the folder of the test:

- `attachments/napkid-log-*.log`. An entry "page load:" with a code, or "startup:" with an
  error, means the app opened a box, and says why. Only the line "started on" means the app
  itself had nothing to say.
- `attachments/app-output-txt-*.txt`, for what the runtime wrote: an error of its own stands
  there, before the entry of the app.
- Whether the failure carries the line about a main process that gave no answer. Without it the
  main process was well, and the page alone stood still.
