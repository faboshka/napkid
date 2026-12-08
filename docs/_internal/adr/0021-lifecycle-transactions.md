# 0021. Archive, trash, and deletion as journal transactions

Status: Accepted

Date: 2026-11-21

## Context

Spec 8.7 moves an issue file between the root, `.napkid/archive/`, and `.napkid/trash/`, changes
lifecycle fields in it on the way, takes its attachment directory along "in the same transaction",
and adds a revision. Spec 8.11 removes a trashed issue with its attachments, its history, and its
drafts "as one transaction": after a crash the deletion is completed, never half done. The journal
of [ADR 0008](0008-redo-journal.md) has had `put`, `move`, and `remove` steps since Phase 1. What
was open is which steps a transition is made of, and in which order.

One property of the journal decides most of it. Recovery applies a journal from its first step
again, and a step is skipped when its result is already in place. So no step may disturb the result
of an earlier one: a file that is moved and then written over would, on the second pass, be neither
what the move expects before nor what it expects after, and the transaction would stop as needing
attention although nothing is wrong.

## Decision

1. A transition is one transaction with these steps, in this order:
   1. when the file was edited outside the app, the revision that records it as found (spec 9.3);
   2. `put` the new content at the new place, which must be free;
   3. `remove` the file at the old place, which must still be the content the change was based on;
   4. `move` the attachment directory, when there is one;
   5. `put` the snapshot and the metadata of the new revision;
   6. for an issue that comes back to a column that has to be re-ranked, the files and revisions of
      its neighbors.
2. The file is written anew at its new place and removed at the old one. It is not moved and then
   edited, for the reason above.
3. The new file is in place before the old one is removed. A crash between the two leaves the issue
   in both places and a journal that says which one goes; at no moment is it in neither.
4. Before the transaction, the session checks what the journal would only report as a conflict, and
   refuses with the reason: the new place of the file is taken, what stands where the attachment
   directory belongs is not a directory, or the place the directory would go to is taken. The
   journal checks the same again at its commit point.
5. A permanent deletion is one transaction of `remove` steps: the attachment directory in the
   trash, the history directory, each draft of the issue, and last the issue file.
6. Empty Trash is one transaction with the steps of every trashed issue, one issue after the other.
7. An issue is named for deletion by a regular file under its canonical name in the trash. A link
   there is not such a file. A link or a file where one of the two directories belongs refuses the
   deletion before it starts.
8. The code is in `workspace/lifecycle.ts`, which uses the session through a narrow interface
   (load, plan the steps of an issue file, commit, take into and out of the index), and in
   `workspace/stored.ts`, which reads the two folders and plans the steps that need nothing else.

## Alternatives considered

- Moving the issue file with a `move` step and then writing the new content over it: one step less
  on paper, and the file would never exist twice. It breaks recovery, as described.
- Removing the old file first: a surprise at the old place, which is the one other programs may
  touch, would then stop the transaction before anything else was written. But between the two
  steps the issue would exist only as staged content, and the app's first duty is to the user's
  files.
- Moving the attachment directory outside the journal, like an import (ADR 0018): an import adds a
  file that nothing refers to yet. A move that is cut short would leave an issue in one place and its
  attachments in another, with every reference in it broken.
- Copying the attachments and deleting the originals: twice the disk space for a moment, a crash
  window per file, and nothing a rename of the directory does not do in one step.
- Deleting the issue file first, so that the issue is gone from every list at once: when the rest
  cannot be removed and the user sets the transaction aside, what is left would be attachments and
  history that no view lists and nothing can delete.
- One transaction per issue for Empty Trash: a crash in the middle would leave the trash half
  emptied, which is neither what the user confirmed nor what was there before.

## Consequences

- A lifecycle transition is all or nothing after a crash at any point, with the attachments.
  `lifecycle-crash.test.ts` enumerates every crash point of every transition.
- When the old file changes between the check and the removal, the transaction stops and the
  workspace has to be opened again (spec 10.5). Setting it aside then leaves the issue in both
  places, which the scan reports as a duplicate ID. Nothing is lost, and nothing is chosen for the
  user.
- A directory cannot be renamed on Windows while a file in it is open in another program. The move
  then waits as a pending operation, later writes wait behind it, and Retry finishes it. At that
  moment the issue file is already at its new place and its attachments are still at the old one.
- A link inside an attachment directory moves with the directory and is removed with it. What it
  points at is never read, written, or removed.
- The journal of Empty Trash has four or more steps per issue and no staged content. Its check
  reads every trashed issue file once, to know what it removes.
- A deletion needs no read of the history or of the attachments: both are removed as directories.
