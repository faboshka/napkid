# The tests removed the workspace under the running app (2026-11-21)

A fault in the end-to-end fixtures, found through a test that would not end on Windows.

## What was seen

On the pull request of Phase 6 the `e2e` job on Windows failed in one test of 48, scenario B of
`e2e/updates.spec.ts`. Its steps had passed. What failed came after them: "Tearing down
userDataDirectory exceeded the test timeout", then the same for the whole worker two minutes later,
and at the end of the job three processes of the app were still running.

## What was found

- The fixtures removed the workspace folder while the app still had it open. Fixtures are taken
  down in the reverse order of their set-up, the tests ask for `launch` before `folder`, and so the
  folder went first. Measured here: the folder was gone when the app ended, in every test with a
  workspace, on every system.
- What the app does then is right. Replayed here with the folder removed while the save of the last
  step was still being written: the save fails, the text stays in the editor as unsaved, and the app
  asks about it instead of closing. It never closes on its own.
- The fixture gave the app ten seconds and then ended its main process, and only that. On Windows
  the processes an app started outlive it and keep its profile open, which the tests of a crash had
  already found. Removing the profile then fails and is tried again until the test has run out of
  time. On macOS and Linux the same case is ten silent seconds and a passed test.

There is no fault in the app in this.

## What was not shown

That this is what happened on the runner: nothing was run on Windows here. The log fits it: the
steps passed, the profile could not be removed, and processes were left. Two things could have kept
the text unsaved there, and the log does not say which: the save was still being finished when the
folder went, or one of its steps met a file that was being deleted, which Windows reports as a file
in use.

## What was changed

Only fixtures and tests:

- The app is closed before its workspace is removed. `launch` in `e2e/workspace.ts` names `folder`,
  which sets the folder up first and takes it down last.
- An app that has not ended ten seconds after it was asked to close is ended together with
  everything it started. Only the end of its process counts as closed; a close that fails does not.
- A test that passed and leaves such an app fails now, and its message says why. A test that had
  failed keeps its own reason.
- A test that saves text as its last step waits for the window to show that the save is through,
  not only for the file: the update leaves its editor, the description is back in Preview. Two
  tests ended on the file alone, the one that failed and the one about a large attachment. The
  endings of the others were read; they already wait for the window.

## Checked here

- The folder is still there when the app ends.
- A test that ends with unsaved text fails after eleven seconds with the new message, and no
  process of the app is left.

## Still open

- Windows. The pull request has to show it.
- A window that is closed in the moment after Ctrl/Cmd+S, while the save is still being written,
  is asked about as unsaved, going by the code: the text counts as unsaved until the save has
  answered. Not tried. Nothing is lost by it, and on a fast disk nobody is that quick; on a slow one
  the question could wait for the save. It is a question of behavior (spec 12.9), so nothing was
  changed.
