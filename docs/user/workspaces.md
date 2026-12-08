# Workspaces

A workspace is a folder. The issues on the board are the Markdown files directly in it, named by
their number (`000001.md`). Files that issues carry are in `attachments/`. Everything else napkid
needs is in `.napkid/`: the configuration, the history, the archive, and the trash.

The whole folder is the workspace, `.napkid/` included. Whoever copies only the Markdown files loses
the history, the archive, the trash, and the configuration.

Other files and folders in the workspace folder are left alone: napkid does not show them, change
them, or complain about them. A workspace can live inside a notes folder or a Git repository.

## Where to keep one

- Use a plain folder on a drive of the computer.
- Avoid folders that a sync service mirrors. On Windows, Documents and Desktop are often such
  folders. A synced folder works only while one program at a time writes to it, and the copies that
  sync services make of a conflict are not issue files for napkid.
- Avoid network drives. Locking and safe writing are not guaranteed there.
- Git is fine. napkid writes a `.napkid/.gitignore` that leaves out the lock and the recovery
  folder, which belong to one computer. Whether the history goes into the repository is your choice.

## Creating

1. Choose **Create workspace** on the welcome screen, or **File > New Workspace...**.
2. Pick a folder, then give the workspace a name.

A new workspace has five statuses, four priorities, and no issues. All of that can be changed in
[the settings](settings.md).

A folder that is not empty can become a workspace. napkid says so before it creates anything, and it
says how many files in the folder have a name like an issue file (digits and `.md`): those will be
read as issues. A folder that is a workspace already is opened and not created again.

## Opening

Choose **Open workspace** on the welcome screen or **File > Open Workspace...** and pick the folder,
or take the workspace from the list of recent ones (welcome screen, **File > Open Recent**).

What can come in the way:

| Message | Meaning |
|---|---|
| The workspace is open in another napkid window, or on another computer | One napkid at a time works on a workspace. Close it there. |
| "Is this workspace still open somewhere?" | The workspace was not closed properly, or napkid cannot tell. **Open it here** takes it over. Do that only when you are sure that nothing else has it open: another napkid that still has it stops saving. |
| A newer napkid is needed | The workspace has a newer format. Nothing is written. Update napkid. |
| The configuration is not valid | `.napkid/config.yaml` was changed by hand into something napkid cannot use. The message names the file and not the fault. Correct the file ([format](../workspace-format.md#configyaml)) and open again. |
| "An interrupted change could not be completed" | See [troubleshooting](troubleshooting.md#an-interrupted-change). |

## Switching and closing

One workspace is open at a time. Opening another one closes the current one first; no restart is
needed. **Close workspace** at the top of the window, or **File > Close Workspace**, leads back to the welcome
screen. Closing the window quits napkid.

When text is not saved yet, napkid asks before any of these whether to save or to discard it
([unsaved text](issues.md#unsaved-text)).

## Moving, renaming, copying

1. Close the workspace, or quit napkid.
2. Move, rename, or copy the whole folder, `.napkid/` included.
3. Open the folder where it is now.

The entry of the old place stays in the list of recent workspaces until you remove it with the
button beside it. The list holds the ten workspaces opened last, so an entry also leaves it when
ten others were opened since.

A workspace has nothing of one computer in it, so a copy opens the same way on Windows, macOS, and
Linux. Two computers must not work on the same folder at the same time.

A folder that is moved away while it is open closes in napkid with a message; see
[troubleshooting](troubleshooting.md#a-workspace-that-closed-by-itself). Windows may refuse to move
or rename a folder while napkid has it open.
