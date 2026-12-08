# The board and its issues

## The board

Each column is a status, in the order of [the settings](settings.md). A card shows the number and
the title of an issue, and the fields that the settings put on cards. Where the due date is one of
them, a date that has passed is marked **(overdue)**, unless the status is a completed one. A badge
on a card says that something in its file needs a look (a Warning, listed in the issue).

| To | Do this |
|---|---|
| Create an issue | **New issue** in the toolbar (it gets the default status), or the plus of a column (it gets that status). A new issue goes to the top of its column. |
| Open an issue beside the board | Click the card, or press Enter on it. |
| Open an issue in a tab | Ctrl/Cmd+click or middle click the card, or use the button in its lower right corner, which shows while the pointer is over the card. The context menu of a card offers both ways: **Open in side panel**, **Open in tab**. |
| Archive an issue or move it to the trash without opening it | The context menu of the card: **Archive**, **Move to trash**. |
| Move an issue or change the order | Drag the card. With the keyboard: Space picks the focused card up, the arrow keys move it, Space puts it down. |
| Fold a column away | The button beside its name. |
| See changes made by other programs | They appear by themselves. **Refresh**, at the top of the window, looks at the folder at once. |

The order inside a column is yours and is stored in the issue files.

## Finding, filtering, sorting

- The search box of the toolbar (**Find by title or #ID**) narrows the board to issues whose title
  holds the text, or to a number (`42` or `#42`). It does not search descriptions.
- The filters are **Priority** and **Tags**. Several values of one filter widen the choice; the two
  filters together narrow it.
- **Sort** orders every column by priority, due date, or last change, each also reversed. **Manual
  order** is the stored one.

None of these is saved, and none changes a file. While one of them is on, cards cannot be dragged,
because the place of a drop would not be clear. The status can still be changed in the issue.

## Editing an issue

| What | When it is saved |
|---|---|
| Status, priority, due date, tags | At once, with the choice. |
| Title | With Enter, or when you leave the field. Escape puts the saved title back. The title looks like text: click it to change it. |
| Description | With **Save**. |
| An update | With **Add update**, or **Save** for one that is edited. |

The description opens as a preview. **Write** shows the editor, with **Save** and **Cancel**. Text
is Markdown, with tables, task lists, and code blocks. Raw HTML is shown as text and never runs.
Pictures from the web are not loaded: the preview shows their address as text. A link opens in your
browser only after napkid has shown its full address and asked, and only when it is an `https` link.

Two things are refused in a description or an update, with a message: a code block that is not
closed, and a line that is one of napkid's own markers (`<!-- napkid:... -->`) outside a code block.

Nothing is called saved before it is in the file. When a save fails, your text stays in the editor
and the reason is shown.

The menu of an issue (**More actions**) holds **Archive**, **Move to trash**, **Copy file path**,
and **Reveal in file manager**.

## Updates

Updates are dated notes under the description. **Add an update** opens the editor for a new one. An update can be edited, which marks it as edited, and deleted, which leaves a note in
its place with **Restore**. What deleting does and does not remove is in
[history](history.md#deleting-is-not-erasing).

They are shown oldest first, or newest first when you prefer that: the button beside **Updates**
turns the order around for the issue you are looking at, until you close it, and **Order of
updates** in [Settings](settings.md#order-of-updates) says how every issue opens. In the file the
updates stay oldest first.

## Attachments

Add files to an issue with **Add files**, by dropping them on the issue, or by pasting.

- The file is copied into `attachments/<number of the issue>/` in the workspace at once. Its name is
  kept where every system allows it; a file that is there already is never replaced.
- A reference to the file goes into the text where the cursor is. It is part of the unsaved text
  and is saved with it.
- PNG, JPEG, GIF, WebP, and SVG files are shown as pictures in the preview. Any other file is a
  link that shows the file in the file manager.
- A file above 100 MB is copied only after you confirmed it.

The list of attachments marks files that the text no longer refers to. Each file can be referred to
again, shown in the file manager, or deleted. Removing a reference from the text never deletes the
file. Deleting an attachment asks first and cannot be undone: attachments have no history.

## Unsaved text

Whatever would throw unsaved text away asks first: closing a tab or the panel, closing or switching
the workspace, quitting, archiving or trashing the issue. The answers are **Save**, **Discard**, and
**Cancel**; with unsaved text in several issues they read **Save all** and **Discard all**. A tab
with unsaved text is marked.

About two seconds after you stop typing, napkid also keeps a copy of unsaved text in the workspace,
in case the app or the computer stops. See
[troubleshooting](troubleshooting.md#recovered-drafts).

## Keyboard shortcuts

Ctrl on Windows and Linux, Cmd on macOS.

| Shortcut | Action |
|---|---|
| Ctrl/Cmd+S, Ctrl/Cmd+Enter | Save the text that is being edited |
| Ctrl/Cmd+N | New issue |
| Ctrl/Cmd+W | Close the current tab (the board stays) |
| Ctrl/Cmd+F | Go to the search box of the toolbar |
| Escape | Leave the field. With no field in use, close the side panel when nothing in it is unsaved. |
| Enter on a card | Open the issue beside the board |
| Space on a card | Pick the card up, and put it down |
