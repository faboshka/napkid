# Smoother dragging on a large board (2026-12-03)

A change of its own, outside the phases, on the owner's word of 2026-12-03. It follows the
[dragged card that blanked the window](2026-12-01-a-dragged-card-blanked-the-window.md#how-a-drag-feels-on-a-large-board),
where a drag on a board of 664 cards was found to have hitches. Two steps were asked for, the
frames to be measured before anything was changed and again after each step, and a step that
gains nothing to be taken out again.

## In short

- On the board of 664 cards, the frames of a drag that take 50 ms or more went from 23 to 25 down
  to 4 to 6, the longest frame from 100 ms down to 50 ms, and the 95th percentile from 50 ms down
  to 25 to 33 ms. A small board is as it was: no frame over 11 ms before or after.
- Step 1 is in place, with two additions that the measurement asked for. Step 2 gained nothing and
  cost time, and is taken out.
- **One thing can be seen.** A card that makes room for the dragged one is now at its new place
  at once. Until now it jumped aside and slid back. The owner said on 2026-12-03 to keep it so.
  See [the one change that can be seen](#the-one-change-that-can-be-seen).
- What is left of the hitches is the drag library's own work for every card that the page holds.
  Only fewer cards in the page would take it away, which is the third step and not built.

## How it was measured

The built app (`pnpm build`), driven by a script with the same tool the end-to-end tests use. The
script is not in the repository. Each run makes a workspace in a temporary folder, opens it,
picks a card up, moves it about without letting go, and puts it back where it came from, so that
nothing is written.

- The large board: 664 cards, 400 of them in the first column and 66 in each of the other four.
  Every issue has a title of one or two lines, a priority, two tags, and a description of six
  paragraphs. The small board: six cards.
- The drag across columns, as in the end-to-end test of the dragged card: from the first column to
  the second, to the third, back to the first, and over the edge between the first two and back.
  Six rounds, 216 steps of the pointer.
- The drag within a column: down the first column over the cards under it, and back up. Six
  rounds, 216 steps.
- A frame is the time from one `requestAnimationFrame` of the page to the next. The display of the
  development machine shows 120 frames a second, so a frame is 8.3 ms or a whole multiple of it.
  The frames are therefore counted in multiples: "50 ms or more" is six of them or more. A count
  at exactly 50.0 ms would split frames of 49.9 and 50.1 ms that are the same frame.
- The window is 1280 by 768 at twice the density. Every build was measured five times on the large
  board and three times on the small one, the builds taking turns, in one sitting: the numbers of
  one sitting agree to within a frame or two, and those of two sittings do not. The tables give
  the lowest and the highest of the runs.
- Where the time of a slow frame goes was read from a trace of the page with a profile of its
  code, taken over the same drag. A run with a trace is slower and is not in the tables.

The numbers of 2026-12-01 came from another script with more steps of the pointer. They show the
same thing as the first row below, and are not to be compared with the tables number by number.

## Before

| Board, drag | Frames | Median | 95th percentile | 99th percentile | Longest | 50 ms or more |
|---|---|---|---|---|---|---|
| 664 cards, across columns | 306 to 310 | 8.3 ms | 50 to 51 ms | 92 ms | 100 to 108 ms | 23 to 25 |
| 664 cards, within the long column | 331 to 346 | 8.3 ms | 10 to 17 ms | 17 to 18 ms | 18 ms | 0 |
| 6 cards, across columns | 216 to 219 | 8.3 ms | 9 ms | 9 to 10 ms | 10 ms | 0 |
| 6 cards, within a column | 215 | 8.3 ms | 9 to 10 ms | 10 ms | 10 ms | 0 |

Of the 4.1 seconds that the drag across columns takes on the large board, 1.8 are spent in frames
of 25 ms or more. The same steps of the pointer take 1.8 seconds on the small board.

## Where a slow frame goes

One trace of the drag across columns on the large board has 27 tasks of 25 ms or more, 2140 ms in
all. Each of them is a moment at which the card enters a column. The drag has about 25 such
moments, and every run of it has 25 frames of 33 ms or more.

| Part | Time | Share |
|---|---|---|
| Code: React and the drag library | 1424 ms | 66.5% |
| The browser working out styles | 522 ms | 24.4% |
| Layout | 59 ms | 2.8% |
| Paint | 6 ms | 0.3% |
| Other | 130 ms | 6.1% |

Inside the code, by the profile, with parts that overlap:

- Every card asking the library for its place (`useSortable`): 388 ms. Each of the 664 cards does
  so about three times for one entry into a column: when what the dragged card is over changes
  and the board changes its arrangement, when the library has measured the cards again, and when
  the dragged card has taken its place in the other column.
- What runs after a drawing: 371 ms, of which 261 ms are the browser being asked for the size of
  an element. To answer, it has to work out styles and layout at once, so a part of what the
  changed styles cost shows here.
- The library's own part of a drawing: 319 ms, of which 171 ms measure every card and column and
  136 ms compare the dragged card with every one of them (`closestCorners`).
- Writing changed styles to the page: 212 ms.

Much of it has one cause. A column makes the list of the IDs of its cards anew every time it is
drawn, and the library takes a new list for a change of the column: it takes the slide off every
card of the column for that drawing and puts it back with the next. On this board that is several
hundred changed styles, three times over for one entry into a column. React writes them to the
page, the browser works the styles out again, and whatever asks for a size right after waits for
that.

## What the measurement says against the analysis

The analysis of 2026-12-01, and the steps the owner was told of on 2026-12-03, were read off the
code. The measurement agrees that the work is in the code and not in the browser's painting. It
does not agree in three points, and the change follows the measurement.

1. **The hitches come when the card enters a column, and not when it comes over another card.**
   Within a column no frame took more than 18 ms, which is two frames of the display. All frames
   of 50 ms or more belong to the entries into a column, of which the drag has about 25.
2. **That the board draws every column again is not what costs.** With the columns and the cards
   kept from one drawing to the next, and only the list of IDs still made anew, nothing was gained
   (second row of [the steps](#the-steps-one-by-one)). The gain of step 1 comes from handing the
   library the same list of IDs, and only with the library's slide switched off.
3. **Layout and paint are 3% of a slow frame.** Step 2 works on that part, so it had little to
   win before it was tried.

## What was changed

All of it is in `apps/desktop/src/renderer/features/board/`.

- `model.ts`: `keepUnchangedLists` hands a column the list of issues it had when it holds the same
  issues in the same order.
- `Board.tsx`: the columns are worked out once for a change of what they depend on, and keep the
  lists of the columns that did not change. The two functions a column is handed take the ID of
  the status and are the same for every column and every drawing. The settings of the two sensors
  are made once, outside the component: new ones would reach every card as new listeners.
- `Column.tsx`: a column is drawn again only when something it is handed changed, or what the
  library tells it. Its list of IDs is the same for as long as its list of issues is.
- `Card.tsx`: the part that asks the library for its place is separate from the card as the page
  holds it. The library draws the first again for every card whenever what the dragged card is over
  changes; the second is drawn again only when its place or its look changed. And the library's
  slide is switched off.

What the page holds for a card, its markup and its styles, is as it was. The collision detection is
as it was, and so is the guard that lets a card enter one column per drawn frame. No dependency
was added, and nothing is windowed.

Two of these go beyond what was asked for, and are there because of the measurement:

- **The slide switched off.** With the same list of IDs the library slides every card that makes
  room over 200 ms, and on the large board that was worse than before (third row below).
- **The card kept.** It took the frames of 50 ms or more from 12 or 13 down to 4 to 6 (fourth and
  fifth row below).

## The steps, one by one

The large board, the drag across columns, five runs of each build:

| Build | Frames | 95th percentile | 99th percentile | Longest | 33 ms or more | 50 ms or more | 67 ms or more | The drag took |
|---|---|---|---|---|---|---|---|---|
| Before | 306 to 310 | 50 to 51 ms | 92 ms | 100 to 108 ms | 25 | 23 to 25 | 13 to 14 | 4.1 to 4.2 s |
| What is in place now, but with the list of IDs new in every drawing and the slide as it was | 309 to 325 | 50 ms | 92 ms | 100 to 102 ms | 25 | 24 to 25 | 13 | 4.1 to 4.3 s |
| Step 1 as it was asked for: lists and IDs kept, the column kept | 499 to 514 | 49 to 50 ms | 125 to 126 ms | 133 to 143 ms | 84 to 88 | 26 to 27 | 14 to 15 | 8.4 to 8.6 s |
| The same, with the slide switched off | 304 to 312 | 42 ms | 58 ms | 58 to 67 ms | 25 | 12 to 13 | 0 to 1 | 3.5 to 3.6 s |
| The same, with the card kept: what is in place now | 295 to 316 | 25 to 33 ms | 50 ms | 50 to 52 ms | 13 to 16 | 4 to 6 | 0 | 3.2 to 3.3 s |
| With step 2 on top | 469 to 479 | 25 ms | 43 to 50 ms | 50 to 67 ms | 14 to 16 | 4 to 6 | 0 to 1 | 4.7 to 4.8 s |

The median is 8.3 ms in every row. How long the drag took is how long the page needed for the
same 216 steps of the pointer, and so a measure of the whole work, not only of the slow frames.

## Step 2, taken out

`content-visibility: auto` on a card, with an estimate of its height
(`contain-intrinsic-block-size`), so that the browser neither lays out nor paints the cards that
are outside the visible part of a column.

It was tried on top of step 1 and gained nothing that the numbers show: the same count of frames
of 50 ms or more, a longest frame of 50 to 67 ms where it was 50 to 52 ms, and a drag that took
4.7 seconds where it took 3.3. In the trace the page was busy for 4.7 seconds where it was busy
for 3.0. A card that comes near the visible part of its column gets its real height in place of
the estimate; the library sees cards that changed size, measures every card again, and has every
card ask for its place again. The browser reported 75 such changes during the drag.

So it is left out, as asked for a step without a gain. Of the things that were to be checked with
it, it disturbs the library's measuring. Dragging by keyboard, the focus rings, and scrolling were
not looked at with it, because it does not stay.

## Before and after

Before is the code as it was; after is what is in place. One sitting, the builds taking turns.

| Board, drag | Build | Frames | Median | 95th percentile | 99th percentile | Longest | 50 ms or more |
|---|---|---|---|---|---|---|---|
| 664 cards, across columns | Before | 306 to 310 | 8.3 ms | 50 to 51 ms | 92 ms | 100 to 108 ms | 23 to 25 |
| | After | 295 to 316 | 8.3 ms | 25 to 33 ms | 50 ms | 50 to 52 ms | 4 to 6 |
| 664 cards, within the long column | Before | 331 to 346 | 8.3 ms | 10 to 17 ms | 17 to 18 ms | 18 ms | 0 |
| | After | 327 to 331 | 8.3 ms | 10 ms | 10 ms | 10 to 17 ms | 0 |
| 6 cards, across columns | Before | 216 to 219 | 8.3 ms | 9 ms | 9 to 10 ms | 10 ms | 0 |
| | After | 215 to 218 | 8.3 ms | 9 ms | 10 ms | 10 ms | 0 |
| 6 cards, within a column | Before | 215 | 8.3 ms | 9 to 10 ms | 10 ms | 10 ms | 0 |
| | After | 215 | 8.3 ms | 8 to 9 ms | 9 to 10 ms | 9 to 10 ms | 0 |

On the large board, across columns: the time spent in frames of 25 ms or more went from 1.8
seconds down to 0.9, and the drag from 4.1 seconds down to 3.3. A frame of 50 ms can still be
seen. It comes about once in five entries into a column, where a frame of 50 to 100 ms came with
every entry.

The trace after the change has 26 tasks of 25 ms or more, 1085 ms in all where there were 2140:

| Part | Before | After |
|---|---|---|
| Code: React and the drag library | 1424 ms | 844 ms |
| The browser working out styles | 522 ms | 82 ms |
| Layout | 59 ms | 42 ms |
| Paint | 6 ms | under 1 ms |
| Other | 130 ms | 116 ms |

## The one change that can be seen

A card that makes room for the dragged one is at its new place at once, in every case.

Before, by a probe that read a card's place frame by frame in the built app: a card that was
pushed aside jumped out of the way, and slid back over 200 ms when the dragged card left. When a
card entered a column, the cards there jumped in one run and slid in another. Neither was
decided by anybody: the library slides, and the list of IDs that was new in every drawing took
the slide off for that drawing.

Handing the library the same list, which is what the gain comes from, puts an end to that look
either way. There are three ways to go from here, and the first is what is in place:

1. No slide. Cards are where they belong at once. Measured: the last row but one of
   [the steps](#the-steps-one-by-one).
2. The library's slide, for every card and both ways. That is how the library is meant to look,
   and on the large board it is worse than before the change: 84 to 88 frames of 33 ms or more
   where there were 25, and a drag of 8.5 seconds where it took 4.1.
3. The look of before, by leaving the list of IDs as it was. Then step 1 gains nothing and is to
   be taken out.

The owner's word of 2026-12-03, with these three and their numbers at hand: the first.

The dragged card itself is not concerned. The copy that follows the pointer has a setting of its
own in the library, for its glide from place to place under the keyboard and for settling into
its place when it is let go, and that setting was not touched. This is read off the library's
code; it was not measured.

Neither the specification nor [ADR 0012](../adr/0012-drag-and-drop.md) spoke of the slide of the
other cards. The ADR has it now, as its point 5.

## What was looked at besides the frames

In the built app, on the large board, before and after the change, by a script:

- A card held at the lower edge of the long column makes the column scroll by itself, by over
  2000 pixels while it is held there, and is then dropped between two cards far down. The board
  shows it there, and its file has a rank between those of its neighbors.
- With the keyboard: Space, three times down, and Space moves a card three places down its
  column. Space, right, and Space moves it into the next column, and its file has the new status.
  Space, right, and Escape leaves the card and its file as they were.
- All 664 cards are there afterwards, and the page reported no error.

Both builds did the same in every point. How the frames are while a column scrolls by itself was
not measured.

## What is left

A frame of 50 ms about once in five entries into a column of the large board, and frames of 25 to
42 ms with the others. A slow task is now 78% code, and nearly all of that is the library's: every
one of the 664 cards asks for its place three times over (about 32% of a slow task), the library
measures every card and column (20%), and it compares the dragged card with every card and column
(13%). None of it depends on how the board is written, only on how many cards the page holds.

The step that takes it away holds only the visible cards of a long column in the page. It was
not to be built here: it risks dragging by keyboard and scrolling during a drag, and it needs a
library or code of our own for cards of unequal height. It is the owner's call, and for after 1.0.0 if at
all: a board of 664 cards with 400 in one column is unusual.

On 2026-12-05 the owner said to keep it for after 1.0.0. The shape that was put to them, and that
they found right: it is switched on for long columns only, so that a small board stays as it is.

## Tests

- `Board.test.tsx`, three tests that count what is drawn again and which lists the library is
  handed: collapsing and expanding a column draws that column and no card of another; picking a
  card up and putting it back hands the library the same list for every column and draws no card
  of another column again; a card that enters another column, moved there with the keyboard over
  a layout the test makes up, has the two columns of the move drawn again and leaves the third
  list and its card alone. Each test first shows that its counting sees every column, card, and
  list when the board comes up.
- `model.test.ts`, two tests of `keepUnchangedLists`.
- Deliberate defects, one at a time, by a script that changes one string, runs the tests of the
  board, and puts the file back: 14, all caught. They are: the column not kept; a new function
  for collapsing, and one for adding, in every drawing; a new list of IDs in every drawing; the
  lists of unchanged columns not kept, and what was last drawn forgotten; the card not kept; the
  slide on again; the settings of the pointer sensor, and of the keyboard sensor, made anew; a
  list taken as unchanged by its length alone, and whatever its length; the kept list never used;
  the place of a card handed on as a new value in every drawing.
- The end-to-end test of the dragged card, "a card that is dragged from column to column and
  back, without being let go, stays a card on a board", passes as before.

## What was run

On macOS, on 2026-12-03, all of it after the last change to source code:

- `pnpm check`: format check, lint, docs check, type-check, and the tests: 2908 passed, five of
  them new, and the 3 Windows-only ones skipped.
- `pnpm test:coverage`: the floors passed, 93.6% of lines.
- `pnpm test:e2e`, two complete runs: 61 tests passed each time, among them the one of the dragged
  card.
- `pnpm package`, `pnpm smoke:packaged`, and `pnpm smoke:migrator`: passed.
- gitleaks over the history and over a copy of the files, the new ones included: no leaks.
- The 14 deliberate defects: all caught, and the tests pass with every file put back.
- The build that was measured is, file by file, the build of the source as it stands.

The first complete run stopped at the type-check: the stand-in for an icon in the new test had a
type that did not hold, while the tests, the lint, and the format check passed with it. It was
corrected, and everything above was run after that.

Not run: anything on Windows or Linux, and `pnpm deps:audit`, since no dependency changed. The
frames were measured on the development machine only.

## For the owner to try on Windows

On a large board, the larger the better, with one long column:

1. Drag a card with the pointer from column to column and back without letting go, for some
   seconds. It should feel smoother than in a build from before this change, and the window must
   not go blank.
2. Drag a card down the long column over other cards. The cards make room at once, without a
   slide.
3. Hold the dragged card at the lower and at the upper edge of the long column: the column
   scrolls by itself. Drop the card far down and look at where it is, on the board and after a
   refresh.
4. With the keyboard: Tab to a card, Space, arrow keys down and to the right, Space. Then the
   same with Escape in place of the second Space. The focus ring is on the card before and
   after.
5. Drop a card into an empty column, and open the file of a moved card in an editor: status and
   rank are what the board shows.
