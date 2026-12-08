# 0012. Drag and drop with the stable dnd-kit packages (P1)

Status: Accepted

Date: 2026-11-20

## Context

Cards are moved between columns and reordered within one, with the pointer and with the keyboard
(spec 8.4, 12.3). The spec names dnd-kit and leaves a choice to a spike: its long-stable packages, or
its newer React package, by maturity at the time (P1).

## Decision

1. `@dnd-kit/core` 6.3, `@dnd-kit/sortable` 10.0, and `@dnd-kit/utilities` 3.2, all MIT. They have
   been stable for two years. The newer `@dnd-kit/react` is at 0.5 and still changes between minor
   releases.
2. One drag context for the board. Every column is a sortable list of issue IDs and also a drop area
   of its own, so a card can be dropped into an empty column. Two sensors: the pointer, which needs
   four pixels of travel before a press becomes a drag, and the keyboard with the sortable coordinate
   getter.
3. While a card is dragged the board keeps an arrangement of its own: issue IDs per status, copied
   from the stored order at the start and changed as the card enters other columns. At the drop, the
   arrangement names the two neighbors for the core, and the store keeps showing it until the reloaded
   order arrives. A card dropped where it came from sends nothing.
4. Dragging is switched off while quick find, a filter, or a sort is active, and the toolbar says why
   (spec 8.4).
5. A card that makes room for the dragged one is at its new place at once: the library's slide is
   switched off. A column hands the library the same list of IDs for as long as its cards are the
   same, which is what makes a drag on a large board smoother; with such a list the library would
   slide every card over 200 ms, and that cost more frames than the board had lost before
   ([note](../notes/2026-12-03-smoother-dragging-on-a-large-board.md)). Until then a card jumped
   aside and slid back. Added on 2026-12-03, on the owner's word of that day: it is the one change
   of that day that can be seen.

## Alternatives considered

- `@dnd-kit/react`: fewer lines for the same board, but before 1.0.
- The browser's own drag and drop: no keyboard dragging, and it would compete with files dropped on
  the issue view in Phase 4.

## Consequences

- The library sets positions through the style properties of elements, which the content policy
  allows, and injects no style sheet.
- It announces pick-up, move, and drop in a live region of its own. The Problems banner is therefore a
  named region and not a second status region.
- It starts listening for arrow keys in a timer set at the pick-up. A key sent by a test before that
  timer has run is lost; the end-to-end test waits for one timer turn. A person cannot be that fast.
- The test DOM has no layout, so dragging itself is covered by the end-to-end tests: one drag with the
  pointer across columns and one with the keyboard within a column. Component tests cover what
  surrounds it.
- Not verified here: auto-scroll of a long column during a drag, and the behavior with several hundred
  cards. Both belong to the performance work of Phase 7. The behavior with several hundred cards
  was measured on 2026-12-01 and again on 2026-12-03, with the change of point 5
  ([note](../notes/2026-12-03-smoother-dragging-on-a-large-board.md)); auto-scroll was not.
