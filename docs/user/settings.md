# Settings and themes

**Settings**, at the top of the window, opens a tab with two parts: the settings of the workspace, which are
stored in the workspace (`.napkid/config.yaml`), and those of the application, which are stored on
this computer.

## Workspace

The workspace part is one form with one **Save settings**. Nothing changes before you save, and one
save is one version in the [history of the configuration](history.md#versions-of-the-configuration).

| Section | What it sets |
|---|---|
| Name | The name of the workspace, as the title bar and the list of recent workspaces show it. |
| Statuses | The columns of the board: name, color, order, and kind (active or completed). One active status is the default for new issues. |
| Priorities | Name, color, and order, from lowest to highest. A default priority for new issues, or none. |
| Fields | For priority, due date, and tags: **Off**, **Optional**, or **Required**, and whether the field is shown on cards. |
| Automatic archiving | On or off, and after how many days ([archiving](archive-and-trash.md#archiving)). |
| Versions of the configuration | How many versions are kept: a number of the newest, or every one. |

Below the form, **History of the configuration** lists the versions that were kept
([history](history.md#versions-of-the-configuration)), and **Tags** lists the tags
([below](#tags)).

Good to know:

- A status or a priority gets an ID from its first name. The ID is what the issue files hold, and it
  never changes; renaming changes the name only and rewrites no issue.
- Deleting a status that issues have asks which status they get instead. Deleting a priority that
  issues have asks for another one, or for none. Issues on the board and in the archive are
  rewritten; issues in the trash are asked about when they are restored.
- Changing the kind of a status changes whether its issues count as completed, and with that
  whether they are archived automatically.
- A change that rewrites issue files says how many at most, and asks first. It is applied
  completely or not at all, and nothing else can be started while it runs. It does not start while
  an issue it would rewrite has unsaved text.
- A field that is switched off is hidden everywhere. Its values stay in the files and are back when
  the field is switched on again.
- A required field must be filled in for new issues. Older issues without it stay usable and carry
  a Warning.

### Tags

Tags need no setting up: a tag exists as soon as an issue has it. The Tags section lists every tag
with the number of issues that carry it, and offers:

- **Rename**: gives a tag another name on every issue of the board and the archive. A name that is
  in use is refused; merge instead.
- **Merge**: puts several tags into one.

Both act at once, after a question. Tags that differ only in upper and lower case are different
tags, and are listed together so that this is seen.

## Application

### Theme

**Light**, **Dark**, or **System**, which follows the setting of the operating system and changes
with it. The choice is in **Settings**, in **View > Theme**, and on the welcome screen. It applies
at once and is remembered on this computer, for every workspace.

The colors of statuses and priorities are yours and are the same in both themes.

### Order of updates

**Oldest first** or **Newest first**: the order in which an issue shows its updates when it is
opened. An open issue can show the other order until it is closed
([updates](issues.md#updates)). Nothing in a file changes with it.

### What else is remembered on this computer

The list of recent workspaces, the size and place of the window, and the width of the side panel.
None of this is in a workspace.
