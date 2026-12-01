# A dragged card blanked the window (2026-12-01)

A fault found by the owner in the packaged build, fixed outside the phases.

## What was seen

The owner opened a workspace of 664 active issues, the first one the GitHub migrator wrote
([progress](../progress.md#m2---baseline-migrator)), picked a card up, and moved it about the board
without letting go. The board became sluggish, and then the window was blank: its title was still
there, and nothing under it. The dev build had felt slow before; this was the packaged build.

## What was found

- It has nothing to do with the size of the board or with the migrator. A board of six cards does
  the same: a card that is dragged from column to column and back, without being dropped, blanks
  the window within a few seconds. In a test that drives the built app it happened in the first or
  the second pass over three columns, every time, with 6, 20, 66, and 664 cards.
- What the page reports is React's error 185, "Maximum update depth exceeded". The board keeps the
  arrangement of a drag in its state and changes it when the card enters another column. Right
  after such a change, what the drag library says the card is over can still be the column it just
  left. The board acted on that at once and put the card back, which made the library answer with
  the other column again, and so on, without the pointer moving and within one drawing of the
  board. React stops such a loop after fifty rounds by throwing.
- Nothing catches an error thrown while the page is drawn. React then takes down everything it
  drew, which is the blank window. No file of the workspace is touched by it: a drag writes
  nothing until the card is dropped, so nothing was lost.
- It has been there since the board was built in Phase 2. The tests of the board drag a card to
  another column and drop it there; none moved a card back before letting go.

## What was changed

`Board.tsx`: a card enters one column at a time. After it was put into a column, the next change of
column is taken only when the board has been drawn with the card where it is, which is one frame
later. Whatever the library answers in between is ignored. The loop cannot form, because every
further round needs a new frame.

A test in `e2e/board.spec.ts` drags a card over three columns and across the edge between two, six
times over, without letting go; then holds it still and looks at twenty frames, in which nothing
may move by itself; then drops it and reads the file. Without the change it fails in its first
round with error 185. With it, it passed five times in a row.

Run on macOS after the change: `pnpm check` (2775 tests passed, the 3 Windows-only ones
skipped), `pnpm test:e2e` twice (60 tests passed each time, one of them the new one), `pnpm package`
and `pnpm smoke:packaged`, and gitleaks over the history and the files. Not run: anything on
Windows or Linux.

## What was tried and did not help

Deciding what the card is over by the pointer, the card or the column under it, and not by what
is nearest to the dragged card. The window still went blank, on every size of board. So which
droppable the library picks is not the cause; that the board acts on its answer before the next
frame is. The collision detection is as it was.

Why the library's answer lags was not looked into further.

## How a drag feels on a large board

Measured in the built app on the development machine, a display of 120 frames a second, while a
card was dragged about as in the test:

| Board | Frames | Median | 95th percentile | Longest | Longer than 50 ms |
|---|---|---|---|---|---|
| 6 cards | 436 | 8 ms | 9 ms | 10 ms | 0 |
| 664 cards, 400 of them in one column | 608 | 8 ms | 50 ms | 93 ms | 35 |

On the large board about one frame in seventeen takes 50 ms or more: a hitch that can be felt, at
the moments the card comes over another card or enters a column, when every card of the board is
drawn again. Nothing was changed about that. The targets of
[spec section 15](../spec.md#15-performance) do not speak of dragging, and a board of this size
with one column of 400 is unusual; it came from a project in which most items had no status.

## Still open, for the owner

- **A page that fails while it draws shows nothing.** Any defect of this kind ends in a blank
  window, with no word of what happened and no way back but closing it. A screen that says so and
  offers to load the window again would make such a failure visible, as INV-13 asks of failures in
  general. It is a change to what the app shows, so it is a question and not something that was
  built.
- **The hitches on a large board.** They can be reduced by drawing again only the columns and
  cards that a drag concerns. Whether that is worth doing before 1.0.0 is the owner's call.
