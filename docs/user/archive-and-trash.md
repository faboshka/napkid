# Done, archived, trashed

Three different things:

| | Meaning | Where the file is | On the board | Ends by itself |
|---|---|---|---|---|
| Done | The issue has a status of the kind "completed". It is finished work. | In the workspace folder | Yes, in its column | Yes: it is archived after a while (below) |
| Archived | Put away, to keep the board small. Nothing is deleted. | `.napkid/archive/` | No | Never. Archived issues are kept for good. |
| Trashed | Removed on purpose. The way back is open. | `.napkid/trash/` | No | Never. The trash is emptied only by you. |

The attachments of an issue move with it. Its history stays where it is and stays complete. The
status of an issue is kept through all of it.

```mermaid
stateDiagram-v2
  [*] --> OnTheBoard: create
  OnTheBoard --> Archived: archive (by hand or automatically)
  Archived --> OnTheBoard: unarchive
  OnTheBoard --> Trashed: move to trash
  Archived --> Trashed: move to trash
  Trashed --> OnTheBoard: restore
  Trashed --> [*]: delete permanently
```

## Archiving

**Archive** in the menu of an issue (**More actions**) archives it, whatever its status.

Automatic archiving is on in a new workspace: an issue that has been in a completed status for 30
days is archived. napkid looks when a workspace opens and then every hour while it is open, and
says how many issues it archived, with a link to the archive. An issue with unsaved text is left
alone. Taking an issue out of the archive or the trash starts its 30 days again.

The number of days, and whether this happens at all, is in **Settings**, under **Automatic
archiving**.

## The Archive and Trash tabs

**Archive** and **Trash**, at the top of the window, open the lists, newest first. An entry opens
the issue to read: archived and trashed issues cannot be edited until they are back on the board.

The box above a list narrows it to the issues whose title holds the text, or to a number (`42` or
`#42`), as quick find does on the board. It does not search descriptions.

The Trash tab also shows how much room the trash takes: issue files, history, and attachments.

## Bringing an issue back

**Unarchive** and **Restore** put the issue back on the board, in the column of its status.

- When the status or the priority of the issue no longer exists, napkid asks for one to use
  instead, and the issue stays where it is until you chose.
- An issue that lacks a field which has become required since comes back and carries a Warning.
- An issue is never put over another file. When something is in the way, napkid says what, and
  changes nothing.

## Deleting for good

Only from the trash, and only after a confirmation that says what will be lost:

- **Delete permanently** removes one issue: its file, its attachments, and its whole history.
- **Empty trash** does that for everything in the trash, all of it or nothing.

This cannot be undone, and it is the only thing in napkid that removes an issue together with its
history. The number of a deleted issue is not given to another one.

A file in the archive or the trash that napkid cannot read as an issue is listed with the reason. It
cannot be brought back in the app. One in the trash can still be deleted permanently, when its name
is that of an issue.
