# 0034. The interface before the first release: places, the issue view, and what the owner's list left open

Status: Accepted

Date: 2026-12-03

## Context

Before 1.0.0 the owner went through the app and wrote down what to change, most of it in the
interface: the row of the board held too much, the arrow of a list sat against the edge of its
box, a tab and its close button did not act as one, the title of an issue was a box before anybody
wanted to change it, and the view of an issue in a tab had nothing between its parts. The list
also asked for Archive and Move to trash in the menu of a card, a simple search in the Archive and
the Trash, an order of updates that can be turned around, and a page failure that is written to the
log. Two of the notes were left to consideration (the tags, the lines in the issue view).

None of it changes the on-disk format of a workspace. This record is what was built and why, where
the list left a choice; the specification says the same (12.1 to 12.5, 12.8, 12.13, 12.15). Points
1, 2, 5 to 8, and 10 to 12 are choices of this record. The owner confirmed them as built on
2026-12-05: "they're fine for now".

## Decision

Places:

1. The header of the window holds what belongs to the workspace as a whole: Problems while there
   are any, Archive, Trash, Settings, Refresh, and Close workspace. The owner proposed Refresh and
   Close workspace there; the ways to Archive, Trash, Settings, and Problems went with them,
   because they are about the workspace as well and were what made the row of the board long. The
   header had held the name of the workspace and nothing else.
2. The toolbar holds what acts on the board (New issue, quick find, filters, sort) and shows with
   the Board tab alone. On the Archive, Trash, Settings, and Problems tabs and on the tab of an
   issue its controls did nothing. Refresh is in the header on every tab and still reads the lists
   of the Archive and the Trash again. This changes point 7 of
   [ADR 0022](0022-archive-and-trash-open-points.md) in its wording only: the lists still have no
   button of their own, and the Refresh that reads them is the one of the header.
3. Archive, Trash, and Settings in the header are a picture and a name. On a window narrower than
   the `lg` breakpoint the name is kept for assistive technology and the picture alone is shown.
   Refresh is a picture with a name for assistive technology and a tooltip.

Controls:

4. A list (`select`) stays the platform's own control ([ADR 0014](0014-platform-dialogs-and-controls.md))
   and draws no arrow of its own: `components/ui/input.tsx` puts an arrow over it, inside the
   padding of the box. The arrow takes no click, so a click on it is a click on the list. The
   arrow is an element of the page and not a background picture, because the content policy has
   no `data:` pictures.
5. A tab and its close button are one box that takes the color of the selection or of the pointer
   as one. The close button of a tab that is not selected shows while the pointer or the focus is
   on the tab, the focus included so that the keyboard never lands on a button nobody sees. It
   keeps its place while it does not show, so that a tab does not change its width under the
   pointer; the cost is an empty space at the end of each such tab.

The issue view:

6. The title is a text field that looks like text: no border and no ground of its own until the
   pointer is on it or it has the focus. It is a `textarea` that grows with its text, so that a
   long title is read whole in a narrow panel; a title is still one line, and a line break that is
   pasted becomes a space. It stays a field for assistive technology and for the keyboard at all
   times, which a text that turns into a field on a click would not be.
7. The fields are one column of names beside their controls, with the status first. The status was
   under the title, apart from the other fields.
8. The tags of an issue are shown in the box in which a tag is added, as one field. Suggestions
   stay the platform's `datalist` (ADR 0014). A list to choose several tags from with a search of
   its own was considered and not built: it needs a popover, which the content policy and ADR 0014
   keep out, for a field that takes a tag with a few keys as it is.
9. The parts of the issue view are set off by lines: the fields from the text, and the description,
   the updates, the attachments, and the history from each other. In a tab on a wide window the
   fields are a column at the right behind a line.

Updates:

10. The order of updates on screen is an application preference, `updatesOrder`, with the values
    `oldest-first` and `newest-first`. It is kept in the preferences file of the application and
    not in `config.yaml`: it is how one person likes to read, on one computer, and the workspace
    format stays as it is. The file of the preferences holds it only while it is not oldest first.
11. The other order for one issue is kept in the UI store for as long as the issue has a view, in
    the side panel or in a tab, and is dropped with the last of them. It is not kept in the view
    itself, which is drawn anew whenever its tab is shown again: the choice would have been lost on
    every change of tab. Nothing of it is stored on disk.
12. The editor for a new update is where the new update lands: after the list when it is oldest
    first, before it when it is newest first. The order is offered from two updates on. The
    read-only view of an archived or trashed issue follows the preference and offers no other
    order.

Archive and Trash:

13. The find box of a list matches as quick find does: the title contains the text, or the text is
    the ID. A file that cannot be read is found by its name. The text is kept in the UI store while
    the tab is open. It is the simple search the owner asked for; anything more is left for later.
14. Archive and Move to trash in the menu of a card open no view. A refusal has to be said
    somewhere (INV-13): in the tab of the issue when it has one, otherwise in the side panel, which
    opens for it.

A page that fails while it is drawn:

15. The page reports where it failed, and the main process writes the entry. The report has the
    name of the error, the lines of its stack that say where, and the components around it. It has
    no place for the message: a message can quote what it failed on. The schema of the call takes
    lines that start with `at` and a name as code writes one, so the main process writes nothing
    else even for a page that sends something else.
16. A draw that fails in several places is reported once, with the first failure. The screen says
    that the log has it only after the main process has said so, and a report that fails or throws
    leaves the screen as it is.

Left for later, by the owner's word of 2026-12-03: the history of an archived or trashed issue with
Reveal and Copy path, the difference view for a conflict, progress while a large file is attached,
and in Settings reordering by drag, the color of a new option, and comparing two versions of the
configuration.

## Alternatives considered

- Leaving Archive, Trash, and Settings in the toolbar and moving only Refresh and Close workspace:
  the row of the board would still have held seven controls of three kinds.
- A menu in the header for all of it: one click more for each, and the number of Problems out of
  sight.
- A title that is plain text and becomes a field on a click: not reachable by the keyboard without
  more work, and it changes its size and place at the click.
- The order of updates in `config.yaml`: a change of the on-disk format, and one person's way of
  reading would become that of everyone who opens the folder.
- The order of updates per issue kept in the view: lost on every change of tab.
- Writing the whole stack of a page failure, message included: the log would hold issue content
  whenever an error quotes what it failed on.

## Consequences

- The toolbar is not on screen on the Archive and Trash tabs any more, which the owner had
  confirmed after Phase 5. The same controls are one row up, on every tab; the owner confirmed
  that on 2026-12-05.
- The header is the one place for the workspace: a new action for the workspace goes there, and a
  new tool for the board goes to the toolbar.
- The preferences file has one more value. A file from before it is read as oldest first.
- The page has one more call, `app.reportPageFailure`. It writes to the log and nowhere else.
- What depends on the styles (the arrow, the tab, the title) is tested in the built app, in
  `e2e/interface.spec.ts`: the component tests do not apply styles.
