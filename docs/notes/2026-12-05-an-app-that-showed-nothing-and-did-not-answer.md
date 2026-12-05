# An app that showed nothing and did not answer (2026-12-05)

One job failed once, on the pull request of the owner's list before 1.0.0. Its cause is not
known. Nothing of the app was changed. The fixture of the end-to-end tests was, so that the next
failure of this kind says what this one did not.

## What was seen

Run 47448409440 of `ci`, job `e2e` on Linux. 67 tests passed and one did not: `issue.spec.ts`,
"shows a deleted or broken file as such in the open view, and keeps unsaved text as a draft". It
failed in its first line, where the app is started:

- The app started, answered the first question the fixture puts to its main process, and made
  its window.
- Nothing was on the page within the 30 seconds a start has.
- When the test ended, the fixture asked the main process which requests it had sent, as it does
  for every test, and got no answer in the 120 seconds that were left to it. Playwright then
  could not close the app in another 120 seconds either, and gave up its worker. The tests after
  it ran in a new one and passed.

The pull request changes neither that test nor anything the test starts, and the test had passed
on Linux in every run the owner reported green before.

## What is known

- What Playwright kept of the failure holds the two messages and nothing of the page. For the
  failure on Windows in the same run it holds the page as it stood.
- The log of the app was not kept: it is in the profile folder of the test, and the fixture
  removes that folder. The app writes its own errors to that log and to its error output, and
  neither was to be had afterwards.
- A main process that waits inside a call of the system answers nothing. Tried on macOS with the
  built app: with an error box of the system open (`dialog.showErrorBox`), the main process gave
  no answer to the same question for 30 seconds.
- The app opens such a box in three places: when its page fails to load, when starting fails,
  and when the theme cannot be saved from the menu. Under the virtual display of the job nobody
  is there to close one.
- A file of the page that is missing is not such a failure. The app answers that it is not
  there, and the load ends as a load that worked. Tried on macOS as well.

## What is not known

- Whether a box was open at all. It is the one reading the code of the app offers: it gives a
  window with nothing on it and a main process that says nothing. A main process that hangs
  below the app, in the runtime or in the display, gives the same, and nothing of this run tells
  the two apart.
- If it was a box, why the page did not load or the start failed.
- Whether it happens outside a test. No such start has been reported, and the test starts the
  app the way every other test does.

## What was changed

`e2e/app.ts`, and nothing else:

- The question at the end of a test waits 30 seconds for its answer. An app that gives none is
  ended as after a crash, with everything it started. A test that had passed fails with that; a
  test that had failed keeps its own reason and gets a line that says the app was silent.
- With a test that failed, the log of the app and what its processes wrote to their output while
  the test had them are kept in the output folder of the test, under `attachments`. CI keeps
  that folder with the run.

The check behind the question is as strict as it was (INV-11): a test passes only when the app
answered and nothing went anywhere else, or when the app was already gone, as before.

## How it was tried

With tests that were written for it and not kept, against the built app on macOS:

- An error box is opened in the main process and the test itself passes: the test fails after 31
  seconds with "The main process of the app gave no answer for 30 seconds when the test ended,
  and was ended", and the log is kept.
- The same, and the test itself fails: it keeps its own failure, the line about the silent app
  is beside it, and the log is kept.
- The main process writes a line to each of its outputs and the test fails: both lines are in
  the file that is kept.
- The same and the test passes: nothing is kept.

The whole of the end-to-end tests passed twice afterwards, 68 each time.

## If it happens again

Take the output of the job (`e2e-results-<system>`) and read, in the folder of the test:

- `attachments/napkid-log-*.log`. An entry "page load:" with a code, or "startup:" with an
  error, means the app opened a box, and says why. Only the line "started on" means the app
  itself had nothing to say.
- `attachments/app-output-txt-*.txt`, for what the runtime wrote when the app said nothing.
- Whether the failure carries the line about a main process that gave no answer. Without it the
  main process was well, and the page alone stood still.
