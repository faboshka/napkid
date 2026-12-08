# Two openings at once met each other's lock (2026-12-03)

A fault of the app, found through a job that failed on the pull request of the migrator's last
phase, and fixed on that branch, outside the phases.

## What was seen

The job `e2e` on Windows failed once. 58 tests passed, and one did not: `recovery.spec.ts`,
"INV-5: a workspace with a change that cannot be finished stays closed, says what the change is,
and opens once it is set aside". The test presses Try again on the recovery screen, looks that
nothing changed, presses "Keep the files, set the change aside", and waits for the board. The
board did not come within twenty seconds.

The pull request changes neither the app, nor the core, nor that test, nor how the job builds and
runs. The test had passed on Windows for every pull request before, and it passed fifteen times
over on macOS afterwards.

## What was found

- The window sends a request to open for each of the two buttons and does not wait for the answer
  to the first. Nothing on the recovery screen shows that a try is under way, and the test, like a
  person, pressed the second button as soon as it had looked.
- The main process began the second opening while the first was at work. Every opening takes the
  lock of the workspace first (INV-14). The second one found the lock of the first, held by a
  process of this machine that is alive, and was refused as it must be: "This workspace is open in
  another napkid window."
- The window took that for the end of the matter, closed the recovery screen, and showed the
  message. Then the answer to the first request came, which was that the change still cannot be
  finished, and the recovery screen stood there again. The press on "set the change aside" was
  lost.
- Whether the two meet is a matter of time. On a fast disk the first opening is over before a
  hand or a test reaches the second button. The runner was slow enough, once.
- It is not only the recovery screen. Any two requests that follow each other fast enough meet
  the same way. A request to close that comes while an opening is under way closed nothing, and
  the workspace was open afterwards; the test below shows that one. By the same reading of the
  code, and not seen, a workspace in the recent list that is clicked twice is opened by the first
  click and refused to the second, with a message that names another window.
- Nothing was at risk. The lock did what it is there for, the refused attempt wrote nothing, and
  no file of a workspace is involved. What was wrong is what the user was told, and that a press
  could be lost.
- It has been there since the workspace could be opened from the window.

That this is what happened on the runner is the reading that fits, and not something the run
shows: its log has the symptom, and the page as it stood at the end was not looked at. What is
shown is that the fault exists and gives exactly that symptom: a test that presses both buttons in
one go fails on macOS, without the change, with the message of the failed job, word for word.

## What was changed

`workspace-controller.ts`: creating, opening, and closing a workspace are taken one at a time.
Each waits for the one before, in the order they were asked for, and a request that fails is
answered with its failure and does not hold up the next. The second opening now begins when the
first has let go of the lock. What the window is told is in the order of what it asked.

The lock, the core, and the window are as they were.

## Tests

- `workspace-controller.test.ts`, "INV-14 takes one request for a workspace at a time": the two
  requests of the recovery screen sent at once, an opening and a closing sent at once, a creating
  and a closing sent at once, and a request that fails before one that does not. Without the
  change the second request is refused with the message above.
- `recovery.spec.ts`, "INV-14: told to try again and, before the answer is there, to set the
  change aside": both buttons pressed in one go in the built app. Without the change it fails on
  every machine; with it, it passed five times in a row. The setup of the test of INV-5 is now
  shared with it; that test is otherwise as it was.
- Six deliberate defects in the change, one at a time: no waiting, waiting only for the first
  request, and opening, closing, or creating left out of the turn, and a failure that is not
  answered. The tests caught each.

Run on macOS after the change: `pnpm check` (2903 tests passed, the 3 Windows-only ones skipped),
`pnpm test:coverage`, `pnpm test:e2e` twice (61 tests passed each time), `pnpm package` with
`pnpm smoke:packaged` and `pnpm smoke:migrator`, and gitleaks over the history and the files. Not
run: anything on Windows or Linux.

## If the job fails again at the same place

Then this was not it, or not all of it. The run keeps what the failed test left
(`e2e-results-windows-2025`): `error-context.md` there shows the page as it stood. A recovery
screen means that the opening after the setting aside failed; a message on the welcome screen
says why.

## Still open, for the owner

- **The recovery screen does not show that a try is under way.** Try again that changes nothing
  looks like a button that does nothing. The test of INV-5 can only look that the screen is still
  there, which it also is before the answer has come. A sign of work in progress would be a
  change to what the app shows, so it is a question and not something that was built. Answered by
  the owner on 2026-12-03 ("preferable"), and built that day
  ([note](2026-12-03-a-failing-page-and-a-try-under-way.md)).
