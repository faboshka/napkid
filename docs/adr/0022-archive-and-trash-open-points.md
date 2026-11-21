# 0022. Archive and trash: what the spec left open

Status: Accepted. One point is open: whether Move to trash asks first (point 8)

Date: 2026-11-21

## Context

Spec 8.7 to 8.11 and 12.8 describe archive and trash. Building them raised cases the spec does not
decide, and one place where what was built differs from the illustrative list of events in spec
13.3. None of them changes the on-disk format. This record is what was built, and the spec says the
same. The owner confirmed it on 2026-11-21, but for the first sentence of point 8: the owner asked
why Move to trash does not ask, and has not decided whether it should.

## Decision

Coming back to the board:

1. An archived issue is judged like a trashed one when it comes back. A status or a priority that
   the configuration no longer has is replaced by the user, in the same dialog, and the issue stays
   where it is until then. Spec 8.8 says only that unarchiving has no dialog "in the normal case".
2. A replacement is used only for a value that no longer exists. A request that carries one for a
   value that still exists changes nothing about that value: status is preserved through every
   transition (spec 8.7).
3. "An active issue with the same ID" (spec 8.10) covers the archive when restoring and the trash
   when unarchiving: an ID is in one place only.
4. "Unsafe attachment paths" (spec 8.10) are: something that is not a directory where the stored
   attachment directory belongs, and anything at all where it would go.

Lists:

5. A file in the archive or in the trash that cannot be read as the issue its name stands for is
   listed with the reason (INV-13). It offers no action, except Delete permanently in the trash when
   its name is the canonical one. A name that is not canonical is listed and never acted on.
6. A list is read when its tab is shown and on Refresh. Nothing of it is kept while the tab is not
   on screen, so a change elsewhere never makes the app read a folder nobody is looking at.
7. The toolbar's Refresh reads the lists again. They have no button of their own.

Moving and deleting:

8. Move to trash asks nothing. Delete permanently asks, naming the issue, the number of its
   attachments, and the number of its revisions. Empty Trash asks once, with the count and the size.
9. Empty Trash is refused as a whole when one trashed issue cannot be deleted safely.
10. After an issue is archived or trashed from its view, the panel or the tab stays and shows the
    read-only view with the way back.

Automatic archiving:

11. The window asks for the evaluation, after a workspace has opened and every hour. The main
    process decides what is due. There is no "automatic archiving done" event (spec 13.3): the
    answer to the call says what was archived.
12. An issue is left on the board while one of its texts is in Write mode, changed or not, and while
    an emergency draft of it is on disk. Spec 8.9 says "no unsaved draft".
13. An issue that cannot be archived is logged, left on the board, and tried again at the next
    evaluation. The run goes on with the others.

Not built:

14. The history of an archived or trashed issue cannot be looked at in the app. The read-only view
    says how many revisions there are.
15. Reveal in file manager and Copy file path are not offered for an archived or trashed issue.
16. A card has no Archive or Move to trash in its context menu; both are in the menu of the issue
    view (spec 12.5).

## Alternatives considered

- Unarchiving an issue whose status is gone as it is: it would land in the root as a Problem that
  only Choose status can fix, which is a dialog after all, at a worse moment.
- A timer in the main process for automatic archiving, with the window reporting its unsaved issues
  as they change: two more messages and a state to keep in step, for the same result, and a report
  that is on its way when the timer fires is as late as an answer would be.
- Asking the core alone, with the emergency drafts as the record of unsaved text: a draft reaches
  the disk two seconds after typing stops, so an issue could be archived under the user's cursor.
- Leaving only changed text on the board: an editor that was just opened is about to be typed in.
- Closing the panel after Archive: the user would have to open the Archive tab to undo a slip.
- A question before Move to trash: the move loses nothing, the app never empties the trash, and
  from the issue view the view that stays offers Restore. A question for a step that can be taken
  back makes the two that cannot, Delete permanently and Empty Trash, easier to click through.
  Against that: Restore is not an exact undo. An issue trashed from the archive comes back to the
  board, not to the archive; a rank that was taken in the meantime puts the issue at the top of its
  column; and from a row of the Archive tab the row goes, so the way back is the Trash tab.
- Keeping a list in memory after its tab is closed: every later archive would read the whole folder
  again to keep a list nobody sees up to date.
- Deleting what can be deleted on Empty Trash and reporting the rest: the user confirmed one thing,
  and a half-emptied trash is another.

## Consequences

- One dialog serves the three cases in which a value has to be replaced: a revision is restored
  (spec 9.6), an issue is restored from the trash, an issue is unarchived.
- The evaluation depends on the window asking. If the window never asks, nothing is archived
  automatically, and nothing else is affected. The window cannot make the main process archive an
  issue that is not due.
- An issue can be archived in the moment between the window's question and the user's first
  keystroke in Write mode. Its view then shows it as archived, and what was typed is kept as a draft
  (spec 11.5).
- A workspace with a very large archive reads all of it each time the Archive tab is shown.
