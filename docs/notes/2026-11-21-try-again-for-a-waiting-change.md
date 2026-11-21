# Try again for a waiting change (2026-11-21)

A change outside the phases, asked for by the owner after Phase 6 and before Phase 7.

## What was missing

Spec 10.4: when a step of a committed change is blocked, for example because another program holds
a file, "the transaction stays pending, the UI says which path is blocked and offers Retry, and
later writes wait." The storage core has done that since Phase 1: the change waits, every other
change is refused with the reason, and the session can be asked to try again. The window never
asked. The refusals said to retry something that had no button, and the only way on was to close
the workspace and open it again, where recovery finishes the change or the dialog offers Try again.

It was found while the hand tests for Phase 6 were written: one of them, and one from Phase 5, told
the owner to "choose Try again" where there was nothing to choose. It matters most on Windows, where
a program that has a file open keeps others from replacing it, and more since Phase 6, because a
change in Settings can rewrite many issue files at once.

## What was built

- The session tells its listeners when a change starts to wait, when a retry gets past the file and
  stops at another one, and when the change is through.
- The state of the workspace that goes to the window says what waits: the operation, the file,
  relative to the workspace, and the reason. One new call asks the session to try again.
- The window shows a banner on every tab, with Try again. A try that fails says why and leaves the
  banner. When the change is through, the banner goes, the workspace is read again, and what was
  refused meanwhile is taken off the screen.
- A form in Settings whose save had to wait lets go of its changes when the configuration in effect
  is the one it holds. Without that, the form would have called its own saved changes out of date.

## What it found

- The reason named the wrong file. A step that puts a prepared copy into place fails in the call
  that moves the copy, and the in-memory adapter of the tests reported the path of the copy, below
  `.napkid/recovery/`. The adapter for real folders names the target, so the app was right by the
  grace of one adapter. The session now builds the reason from the kind of failure and the file the
  step is about, whatever the failed call named.
- Nothing else. The retry of the core worked as it was.

## Deliberate defects

Twenty defects were put into the new code, one at a time: the three events of the session, the
file a reason names, what the state of the workspace says, the retry itself, what the store keeps
of a failed try, one try at a time, the banner on every tab and what it says, the refusals that
are taken off the screen, and the Settings form.

Nineteen were caught at once. The twentieth removed the reading of the issues after a retry that
got through, and nothing failed: the state of the workspace that follows every finished change
already makes the store read them. The reading in the store was done twice, so the second one was
removed, and the defect with it.

## Still open

- Not run on Windows. The end-to-end test blocks a file by taking the write permission from a
  folder, which Windows does not do that way, and skips itself there. The core's test with a
  program that really holds a file runs only on Windows and has run in CI since Phase 5; the banner
  on Windows is for the owner to try by hand.
- A dialog that was open when the change came to wait keeps its own message until it is closed. The
  dialog for a new issue is the one case: it shows the refusal, and creating again after the change
  is through works.
- The complete recovery screen, with every affected path and where the content of a change is
  kept, is still Phase 7.
