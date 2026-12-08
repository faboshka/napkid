# Phase 5 findings (2026-11-21)

What building archive and trash found, and what went wrong on the way. The decisions are in ADRs
0021 and 0022. The phase had no spike.

## The journal and a file that moves and changes

The first plan for a transition was to move the issue file with a `move` step and then write its
new content with a `put`. Reading the journal again before writing any code showed that this cannot
be recovered: after a crash every step is applied again from the first, and a step is skipped only
when its own result is in place. A file that was moved and then written over is neither what the
move expects before nor what it expects after. The same holds the other way round, writing first and
moving afterwards.

So a transition writes the file anew at its new place and removes it at the old one, and no step of
a journal may disturb the result of an earlier one. That rule was true before; nothing had depended
on it, because until now every path was touched by one step only.

## What the tests found in the app

- Nothing in the core. The lifecycle tests passed on their first run, apart from three places where
  the test itself was wrong (below). That is no proof, so deliberate defects were planted afterwards.
- The Archive and Trash tabs had a Refresh button of their own under the toolbar's Refresh, and
  both were on screen at once. Found by a script that could not tell which of the two to press. The
  toolbar's button now reads the lists again, and theirs is gone.
- A refusal was not shown where an archived issue stands in a panel or a tab. Unarchive from there
  could fail, for example because something is where the attachment folder belongs, and the reason
  went to the place the lists show it, which was not on screen. The view shows it itself now when it
  stands alone (INV-13). Found by reading the code again while the first verification ran, not by a
  test; a test holds it now.
- A list stayed loaded after its tab was closed, and every later change to the archive made the app
  read the whole folder again for a list nobody saw. Found while the store's reaction to a change
  was being read, not by a test. A list is now let go when its view leaves the screen, and a test
  holds that.

## What the tests found in the tests

- `not.toContain("archived_at")` on a file that had been unarchived: `unarchived_at` contains it.
  The checks look for the key at the start of a line now.
- A test expected ID 5 for the next issue and got 8, because it had put a link named `000007.md`
  into the trash. A name in the trash keeps its ID taken, link or not, which is the caution INV-8
  asks for. The expectation was wrong.
- The end-to-end test of automatic archiving failed three runs of twelve. It wrote a file that holds
  the current time and later built the same text again to compare with, a second later. It had
  passed the first time; the repeated run found it. The text is made once now.
- A component test compared the whole list of lifecycle requests and found the archiving check of
  the opening in it. The tests look at the moves and at the checks separately now.
- The test DOM does not send `cancel` to a dialog on Escape and does not move the focus into it.
  Both are checked in the end-to-end tests, in a real window.

## Deliberate defects

Seventy-one defects were put into the new code, one at a time, and the tests of that code were run.

In the core: the steps of a move (attachments left behind, the old file left, the order of write and
removal), the checks before a move, the lifecycle times and events, the index and the events for
the lists, every rule of coming back (ID in use, replacements for status and priority, the rank),
what a deletion removes and what it must not touch, links, the list of unreadable files, the rule
and the run of automatic archiving, the Warnings of an archived issue, and the images of archived
issues. In the contracts: the place an issue is trashed from, and what the window has to say for
automatic archiving. In the main process: the event for the lists. In the renderer: the question
about unsaved text, both confirmations, the actions of rows that cannot be read, the dialog for a
replacement, what the menu offers, the view of an issue that was archived, what automatic archiving
is told and how often, the notice, when the lists are read, and the wording of the history.

Seventy were caught at once. One was not: an issue that comes back always went to the top of its
column, and the test of "the rank is kept" could not tell, because in an empty column the top is
the same rank. The test now brings the issue back below another one. With that, all 71 are caught.

Writing the list of defects showed three cases that no test covered, and tests were added before
the run: an ID that is already in the trash when an archived issue is trashed, a link in the trash
when it is emptied, and a list that must not be read while its tab is closed.

## Mistakes worth not repeating

- A text with the current time in it, built twice. The same kind of fault as in Phase 4, where a
  test depended on two saves falling into different seconds. Anything in a test that reads the
  clock is read once.
- The lists of what the preload API exposes exist in three places. All three were changed with the
  API this time, and the packaged build was run.

## Still open

- The archive and the trash are read in full each time their tab is shown. Nothing was measured
  with a large archive.
- The history of an archived or trashed issue cannot be looked at in the app.
- A deletion that waits for a busy file leaves the issue listed in the trash with part of its data
  gone, until Retry finishes it.
- Automatic archiving depends on the window asking for it (ADR 0022).
- The drag of the operating system, the look of the new views in the light theme, and everything on
  Windows and Linux: not looked at. The screens were looked at in the dark theme only.
