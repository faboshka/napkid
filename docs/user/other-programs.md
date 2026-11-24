# Other programs and hand-written files

The issue files are yours. Any editor, script, or tool may work on them, while napkid is open and
while it is closed.

| Supported | Not supported |
|---|---|
| Editing, creating, and deleting issue files directly in the workspace folder | Changing anything in `.napkid/archive/`, `.napkid/trash/`, `.napkid/history/`, or `.napkid/recovery/` |
| Editing `.napkid/config.yaml` | Two computers writing to one workspace at the same time |

napkid notices a change by itself, looks again whenever its window comes to the front, and looks at
once with **Refresh**. It never writes over a change it has not seen.

## What napkid keeps of your edits

When napkid changes an issue, it changes that one place in the text and leaves the rest of the file
as it is: keys in the header that it does not know, comments, the order of the keys, text outside
its markers, and the line endings of the file. A change that another program made is recorded in
the [history](history.md) of the issue the next time napkid writes to that file.

## Writing an issue file by hand

The least that makes an issue:

```markdown
---
id: 123
title: "Written by hand"
status: todo
---

Any Markdown here is the description.
```

- The name of the file is the number with at least six digits: `000123.md`. It must say the same
  number as `id`.
- The number must not be in use anywhere in the workspace, the archive and the trash included, and
  should never have been in use. The safe choice is the `next_id` of `.napkid/state.json` or a
  higher number: napkid counts on from the highest number it finds.
- `status` is the ID of a status of the workspace, as `.napkid/config.yaml` lists them.

What is missing is filled in when napkid first changes the issue: its place in the column (until
then it stands at the top), its times, and the markers around the description. A file that is only
read is never rewritten.

The full format, with every field and marker, is in
[workspace-format.md](../workspace-format.md). This is also the way to import issues from elsewhere:
a script writes the files.

A file that napkid cannot read as an issue is not shown on the board and is never repaired or
rewritten. It is listed under [Problems](troubleshooting.md#workspace-problems) with the reason,
and returns to the board by itself once it is corrected.

## An issue file that was deleted

An issue whose file another program deleted leaves the board. Its history stays in
`.napkid/history/<number>/`. To bring it back, copy the newest `.md` file of that folder into the
workspace folder under the name of the issue, `000123.md` for issue 123. napkid shows it again, with
its attachments, which stayed where they were.

## Conflicts

A conflict is a change in napkid that meets a change by another program at the same place. napkid
then saves nothing and shows both. It does not merge texts.

| You were | And another program | What happens |
|---|---|---|
| Looking at an issue | Changed its file | The issue shows the new content. |
| Writing a description or an update | Changed another part of the file | Your text stays. The rest is renewed around it. |
| Writing a description or an update | Changed that same text | Saving stops until you choose (below). |
| Setting a field or moving a card | Changed that field, or the place of the card | The change is refused, and the current state is shown. Do it again if it still applies. |
| Writing | Deleted the file, or made it unreadable | The issue says so. Your text is kept as a [recovered draft](troubleshooting.md#recovered-drafts). |

When the text you are writing was changed underneath you, the editor offers:

- **Reload current text**: the editor takes the text of the file. Yours is shown below it as "Your
  earlier text", to copy from. It is not saved anywhere.
- **Compare versions**: both texts side by side. From there **Save my version** puts yours into the
  file; the other one stays in the history.
- **Cancel**: stop editing.

## Changing config.yaml by hand

A valid file is taken over at once and kept as a version in the
[history of the configuration](history.md#versions-of-the-configuration). Issues whose status no
longer exists go to Problems, where a status can be chosen for each.

A file that is not valid is not taken over: the last valid configuration stays in force, the
settings cannot be saved in the app, and Problems says what is wrong with the file.
