# A shortcut lost on the button of a card (2026-11-21)

A fault found through a test that failed in CI, fixed outside the phases.

## What was seen

The owner reported that the `e2e` job on macOS had failed twice on pushes to `main`, one of them the
push of Phase 4, while the pull requests had been green. Both times it was the same test of
`e2e/issue.spec.ts`, "opens an issue in the side panel and in one tab, by every gesture of spec
12.3", at the same step: after Ctrl/Cmd+W the two issue tabs were still there, and stayed for the
twenty seconds the assertion waits. Windows and Linux never showed it, and no local run did.

## What was found

- The small button on a card that opens the issue in a tab stopped every key pressed on it from
  going any further. It did so to keep Enter and Space on the button from picking the card up: the
  drag library acts on such a key from anywhere inside the card, because the card never told it
  which element is the handle. The shortcuts of spec 12.10 are heard at the window, so none of them
  worked while that button had the focus. In the built app: Tab to the button, Ctrl/Cmd+F, and the
  focus stayed where it was, ten times out of ten.
- A click on that button shows the tab and hides the board. The button keeps the focus although it
  is out of sight, until the window has drawn its next frame; then the focus falls back to the page.
  Measured in the built app: on the button right after the click and one task later, on the page in
  the next frame.
- The failing step is the only place in the tests where a shortcut follows a click on that button.
  A key that arrives before the next frame goes to the button and stops there. Nothing presses it
  again, so the tab stays open, which is what the run showed.
- The other ways the tab could have stayed were read through and ruled out. Closing asks first only
  when an issue has unsaved text, and the test types none. The shortcut is ignored while a dialog is
  open, and a dialog would have blocked the clicks before it. No other element on the way stops a
  key.

## What was not shown

That the key wins that race on the macOS runners. Here the frame always came first: 72 runs of the
click followed by the key, among them runs with the page kept busy after the click, with the
processor of the page slowed twenty times, with every core of the machine busy, and with drawing
done in software. So the explanation of the failure in CI is a conclusion and not an observation.
It rests on two things: it is the only path found by which the key does nothing, and the step is
the only one of its kind.

If the job fails at that step again with this change in, the explanation is wrong. The job keeps
the test output of a failed run for seven days, as `e2e-results-macos-15`; the file
`error-context.md` in it shows the page as it was when the assertion gave up.

## Why a pull request can be green and `main` not

The test does not fail every time. And if the repository variable of
[the macOS switch](../../dev/ci.md#runner-minutes-and-the-macos-switch) is set, the macOS jobs do not run
on pull requests at all, so a fault that only macOS shows cannot show there. Whether it is set is
not known here.

## What was changed

- The card passes over a key that comes from something inside it, and its button stops none. A
  shortcut works wherever the focus is on the board, and the step of the test no longer depends on
  when the window draws.
- One thing behaves differently: Escape on the button of a card closes the side panel now, as it
  does on the card itself.
- Three component tests: the shortcut that goes to the button after it opened a tab, the shortcuts
  while the button has the focus, and Enter and Space on the button, which open the tab and pick
  nothing up. One step at the end of the test that had failed: Ctrl/Cmd+F with the focus on the
  button.
- Two deliberate defects, one for each direction. With the button stopping keys again, two of the
  new tests fail. With the card acting on keys from inside it, the third fails, for Enter and for
  Space.

## What the tests taught

jsdom takes the focus off an element as soon as it is hidden; the app does so a frame later. A
component test cannot wait in that gap, so the one that needs the key on the hidden button sends it
there by hand. The same test written with the keyboard of the test library passes with the fault in
place.
