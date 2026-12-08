# When something is in the way

napkid never repairs a file by guessing and never hides a file it could not use. It says what it
found and leaves the decision to you.

## Recovered drafts

About two seconds after you stop typing in a description or an update, napkid keeps a copy of the
unsaved text in `.napkid/recovery/drafts/`. Saving or discarding the text removes the copy. If the
app or the computer stops before that, the copy is still there.

The next time the workspace opens, a notice above the board says that text was kept, and lists
each such text:

- **Recover** puts the text back into the editor of its issue. The file changes only when you save.
- **Show text** shows it, to read and to copy.
- **Discard** deletes it, after a question.

When the issue was changed in the meantime at the place of the draft, both texts are shown and you
choose, as with any [conflict](other-programs.md#conflicts). When the issue cannot be edited, because
its file is gone or is listed under Problems, the text can be read, copied, and discarded.

The last seconds of typing before a crash can be missing. This is a safety net and not automatic
saving.

## Workspace problems

A Problem is a file that napkid cannot use as an issue. The file is not on the board, is not
changed, and stays listed until it is put right: a banner on the board says how many files need
attention, and **Problems**, at the top of the window, shows the number.

| What is wrong | What to do |
|---|---|
| The header cannot be read, or `id`, `title`, or `status` is missing or of the wrong kind | Correct the file in an editor. The entry names the line where it can. |
| The name of the file and its `id` differ, or the name is not the six-digit form (`42.md`) | Rename the file, or correct the `id`. napkid never renames a file. |
| Two files have the same number | Give one of them a number that was never in use. Each of them in the workspace folder is listed; one in the archive or in the trash is named in the entry of the other. |
| The markers of napkid in the text are missing in part, doubled, or out of order | Correct them ([format](../workspace-format.md)). A file with no markers at all is fine. |
| The status is not one of the workspace | **Choose status** and **Apply**, here in the list. |
| The file is not valid UTF-8, or cannot be read | Save it as UTF-8; check the permissions. |
| A symbolic link stands where a file or folder of the workspace belongs | Replace it with a real file or folder. napkid never follows a link. |
| `.napkid/config.yaml` is not valid | Correct it. Until then the last valid configuration stays in force. |

Each entry offers **Retry** (look at the file again), **Open in editor** (the program your system
has for the file; not offered for a symbolic link, which napkid never follows), and **Reveal in
file manager**. **Check the workspace again** looks at everything. A file that is corrected leaves
the list and returns to the board by itself.

A Warning is less: the issue is on the board, with a badge, and can be edited. It says that a value
in the file is not usable, such as a priority the workspace does not have, a due date that is not a
date, or a reference to an attachment that is missing. The value stays in the file untouched until
you set that field.

## A change that waits

"... is recorded and not finished yet" on the board means that napkid had begun to save a change and
then could not write to one of its files, most often because another program has the file open
(on Windows an editor, a preview, or a virus scanner can do that). Nothing is lost. Close what holds
the file and choose **Try again**. Nothing else can be changed until that change is through.

## An interrupted change

Changes that touch several files, such as archiving an issue with its attachments, are recorded
before they are made. If napkid or the computer stops in the middle, the change is finished the
next time the workspace opens, and you notice nothing.

If it cannot be finished, the workspace does not open, and "An interrupted change could not be
completed" says what was being done, which file stopped it and why, every file of the change, and
the folder that holds what it was going to write.

- **Try again**, after putting right what the message names: a file that is in use, for example.
  While napkid tries, the screen says so. If nothing changed, it says that it tried and that the
  change still cannot be completed.
- **Keep the files, set the change aside**: the workspace opens with the files as they are now. What
  the change was going to write is moved to `.napkid/recovery/set-aside/<ID of the change>/`, and
  nothing of it is deleted. Use this when trying again cannot help. Afterwards, look at the issues
  the message named, and take from that folder what is missing.
- **Cancel** leaves everything as it is. The workspace stays closed.

## A workspace that closed by itself

| Message | Cause | What to do |
|---|---|---|
| The folder of this workspace is gone or cannot be reached | The folder was moved, renamed, or deleted, or its drive was removed, while it was open. Nothing was written where it had been. | Open the workspace where it is now, or connect the drive and open it again. |
| Another napkid instance took over this workspace | Someone answered **Open it here** elsewhere. | Work in one place only. |
| A file changed while napkid was writing to it | Another program wrote to a file in the middle of a change. | Open the workspace again. It finishes the change or shows the screen above. |

Unsaved text of that moment is in the recovered drafts when the workspace opens again, as far as it
had been kept.

A folder that went away while it was open can be opened again as soon as it is there, at its old
place or at a new one. napkid knows the mark it left in the folder and asks nothing.

## The window could not be shown

If something fails inside napkid while it draws its window, the window says "napkid could not show
this window" in place of going blank. Your files are not affected: drawing the window writes
nothing.

- **Load the window again** shows the workspace as it is on disk. Text that you had typed and not
  saved is offered again as a recovered draft, as far as it had been kept.
- **Close the workspace**, if the window fails again right away. The workspace is closed and can be
  opened again from the list of recent workspaces.

"What failed" on that screen shows the error. If you report the problem, copy that text. Where in
napkid it failed is written to [the log](#the-log) as well: the kind of error and the place in the
program, and not the text of the error, which could quote one of your issues.

## The log

napkid keeps a log on this computer: when it started, and what went wrong, with file paths and error
details and never with the content of an issue. The log is never sent anywhere. **Help > Open Log
Folder** shows it: `napkid.log`, and `napkid.1.log` for what came before. Together they stay at
about two megabytes at most.
