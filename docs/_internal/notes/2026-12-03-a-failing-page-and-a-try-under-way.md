# A page that fails while it is drawn, and a try that is under way (2026-12-03)

Two small additions to what the app shows, built on the owner's word, outside the phases. Both had
been left as questions, because they change what the app shows:
[the dragged card](2026-12-01-a-dragged-card-blanked-the-window.md#still-open-for-the-owner) and
[the two openings at once](2026-12-03-two-openings-at-once.md#still-open-for-the-owner). The owner
answered on 2026-12-03: yes to the first, and "preferable" to the second.

## A page that fails while it is drawn

Before: an error that is thrown while the page is drawn takes down everything the page shows. The
window was blank, with its title and nothing under it, and the only way on was to close it. That
is what the owner saw on 2026-12-01.

Now ([spec 12.15](../spec.md#1215-a-page-that-fails-while-it-is-drawn)): something stands around
the whole page and catches such an error. The window then says that it could not be shown and that
no file is affected, shows what failed, and offers two ways on:

- **Load the window again.** The workspace stayed open in the main process all the while, so the
  page that loads shows it as it is on disk. Text that was typed and not saved is offered again
  where a draft of it had been kept, as after a crash.
- **Close the workspace**, and then load the window again. For a window that fails again at once:
  whatever in the workspace makes it fail is then not shown, and the workspace can be opened again
  from the list.

What it does not do:

- It catches what is thrown while the page is drawn. A failure in the answer to a click, or in
  something the page waits for, does not take the page down and is not caught here; those are
  reported where they happen, as before.
- It writes nothing to the log. The page has no call for that, and what the console holds can be
  the text of an issue, which the log never holds. What failed is on the screen, to be copied.
- It does not find out what failed, and does not repair it.

The screen uses nothing of the app that could itself be what failed: no store, and no call but the
one that closes the workspace.

## A try that is under way

Before: the recovery screen for a change that cannot be finished gave no sign of a try. Try again
that changed nothing looked like a button that does nothing, and a second press could be sent
while the first was still at work.

Now ([spec 10.5](../spec.md#105-recovery-on-open)): while a try or a setting aside is under way
the screen says so ("Trying again...", "Setting the change aside..."), and its three buttons take
nothing. When a try comes back with the same change, the screen says that it was tried and that
the change still cannot be completed. A change that is another one than before, or that is shown
for the first time, is not called tried.

The main process takes one request at a time since the same day, so two presses were safe before
this; now the second is not sent at all.

## Tests

- `PageFailure.test.tsx`: what the screen says, what each button does and in which order, and
  that nothing shows while nothing fails.
- `e2e/failure.spec.ts`: the built app is made to fail while it draws. No defect is known that
  does it, so the test takes the cards out of the page behind the back of the app and has the app
  take them out itself; it finds them gone in the middle of drawing. The window shows the screen,
  no file is changed, loading again brings the board back, and closing the workspace leads to the
  welcome screen with the lock gone.
- `Workspace.test.tsx`: the screen during a try and a setting aside that are held back, after a
  try that changed nothing, and for another change.
- `e2e/recovery.spec.ts`: the test of INV-5 now waits for the screen to say that it was tried.
  Before, it could only see that the screen was still there, which it also is before the answer.
- 24 deliberate defects, one at a time, in both additions.

Run on macOS afterwards: see [progress.md](../progress.md#outside-the-phases).
