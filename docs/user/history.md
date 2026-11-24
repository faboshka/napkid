# History

Every change that napkid saves to an issue also stores a full copy of the issue file, a revision,
in `.napkid/history/<number of the issue>/`. Revisions are never changed and never removed, for as
long as the issue exists. A change that another program made to the file is stored as a revision
too, the next time napkid writes to that file.

Open **History** at the end of an issue. It has two parts.

## Activity

What happened, newest first: created, a field changed from one value to another, the description
changed, an update added, archived, restored, and so on. Changes of the order alone are folded
together.

## Versions

Every revision with its time and where it came from: the app, another program, automatic archiving,
or a change of the settings that rewrote issues.

- Choosing a version shows the issue as it was.
- **Difference** shows what changed in the text of the file since the version before it.
  **Compare with** picks another version to compare.
- **Restore this revision** takes the title, the status, the priority, the due date, the tags, the
  description, and the updates from that version. It is a new change on top: every later version
  stays in the history. When a status or a priority of that version no longer exists, napkid asks
  for one to use instead.

Restore is offered only while no text of the issue is unsaved. A version that is damaged on disk is
shown as damaged and cannot be restored.

Attachments have no history. A version shows the attached files as they are now, and a restored
text can refer to a file that is gone; the issue then carries a Warning.

## Deleting is not erasing

**Deleting text does not remove it from the history.** A description that you replaced, an update
that you deleted, a title that you changed: all of it stays in the earlier revisions, readable in
the Versions list and as plain files in `.napkid/history/`.

- A deleted update leaves a note in its place and can be restored from there.
- The one way in napkid to remove what an issue ever said is to move the issue to the trash and
  delete it permanently, which removes the issue with its whole history
  ([deleting for good](archive-and-trash.md#deleting-for-good)).
- Copies of the workspace, backups, and a Git repository that holds the workspace keep what they
  have.

## Versions of the configuration

Every change of the settings of the workspace stores a version of `.napkid/config.yaml` in
`.napkid/config-history/`. **Settings** lists them under **History of the configuration**, with a
preview and **Restore**.

- The newest 30 are kept, and older ones are removed as new ones come. The number can be changed in
  the settings, also to keep every version.
- A version can be restored only when every status and priority that issues use exists in it.
  Otherwise napkid refuses and lists what is missing.
- Restoring a version does not undo what an earlier change did to issues. An issue that was moved
  to another status when its status was deleted stays where it is.

## What history is not

History is not a backup. It is inside the workspace folder and is lost with it. See
[backups](backups.md).
