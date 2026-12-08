# 0017. Drafts, unsaved text, and when the app asks

Status: Accepted

Date: 2026-11-20

## Context

Spec 12.4 wants one draft per issue and region, shared by the side panel and the tab of an issue.
Spec 12.9 lists the actions that ask Save, Discard, or Cancel. Spec 11.5 says what happens to a
draft when its file changes, and spec 10.7 how unsaved text survives a crash. Several cases between
these rules had to be decided. The owner decided two beforehand: closing a tab asks even when the
side panel shows the same issue, and Ctrl/Cmd+Enter saves.

## Decision

1. The draft of a description lives in the issue store, by issue ID: the text, and the text and
   hash it started from. Views hold no text of their own. The editor reports every change to the
   store and takes over text that changes there, so two views of one issue cannot differ.
2. A draft counts as unsaved while its text differs from the text it started from. Typing back to
   that text leaves nothing unsaved.
3. Closing a view of an issue with unsaved text asks, for a tab and for the side panel alike, also
   when the other view of the same issue stays open.
4. Showing another issue in the side panel does not ask and loses nothing. The issue that was there
   gets a tab, opened in the background, when it has unsaved text and no tab yet. Its tab carries
   the mark for unsaved text.
5. Closing the workspace, opening another one, and closing the window ask once for all unsaved
   descriptions: Save all, Discard all, or Cancel. A save that fails calls the action off and shows
   the issue with the reason (INV-4).
6. Cancel in Write mode asks before it discards changed text. Without changes it just leaves Write
   mode.
7. The window is held open through a guard in the main process (`main/close-guard.ts`). The page
   switches it on while something is unsaved. A close request is then passed to the page, which
   asks and answers. A page that loads anew, is gone, or stops responding switches the guard off,
   so the window can always be closed.
8. When the description under unsaved text changes on disk, the draft is marked conflicted and Save
   is disabled. Reload current text takes the current text into the editor and keeps the user's
   text on screen to copy from. Compare versions shows the current text beside the editor; only
   there can the user save their own version, which then replaces a text they have seen (INV-1).
   Cancel is the Cancel of Write mode.
9. The emergency draft is written two seconds after the last change and removed when the text is
   saved, discarded, or typed back to the saved text. The main process removes it together with a
   successful save. A draft that holds exactly what its issue file already says is removed when the
   drafts are listed: that is what a crash between a save and the removal leaves behind.
10. A draft whose issue cannot be edited (the file is gone or is a Problem) is listed with its text
    to read and copy, and can be discarded. Discarding a recovered draft asks first.

## Alternatives considered

- Asking when the side panel moves to another issue: consistent with point 3, but it interrupts the
  most common gesture on the board, and one of its three answers destroys text.
- Dropping the draft silently when the last view of its issue closes: against spec 12.9.
- Keeping a draft without any view: nothing would show that it exists until the workspace is
  closed.
- A three-way merge on conflict: spec 11.5 rules it out for V1.

## Consequences

- Unsaved text is always in a tab or in the side panel, with a mark, so the question at closing
  never names an issue the user cannot see.
- The store is the one place that decides what an external change means for a draft; the views only
  show it.
- The guard depends on the page answering. The end-to-end fixture therefore ends an app that does
  not close on request, so a test that stops with unsaved text does not hang.
- A workspace that is closed from under the window (its lock was taken over) takes its unsaved text
  with it, except for what the emergency drafts hold.
