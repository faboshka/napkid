# 0020. Updates and restoring a revision: what the spec left open

Status: Accepted

Date: 2026-11-20

## Context

Spec 8.5 describes updates and spec 9.6 the restore of a revision. Building them raised cases that
the spec does not decide. Two of them are question Q10 of the
[reference project review](../notes/2026-11-12-reference-project-review.md): what deleting an
edited update keeps, and whether a deleted update can be edited. This record is what was built. The
owner confirmed it on 2026-11-21.

## Decision

Updates:

1. An edit, a deletion, and a restore of an update carry the hash of the update as the user saw it.
   If the update is no longer in the file, or its text is another one, the change is a conflict
   (spec 8.1): nothing is written and the answer carries the issue as it is now.
2. Adding an update needs no such hash: it replaces nothing.
3. An update needs text. An empty one is refused, with a hint to delete instead when it was an edit.
4. A deleted update keeps `edited_at` beside `deleted_at`. Its heading says `(deleted)`.
5. A deleted update cannot be edited. It is restored first.
6. Deleting a deleted update, restoring one that is not deleted, and an edit to the text that is
   already there change nothing and create no revision.
7. Restoring a deleted update takes its text from the newest revision in which it was not deleted
   (spec 8.5). If no revision has it, the restore is refused and says why.
8. Attributes on an update marker that the app does not know stay where they are, with their
   values. New attributes of the app's own follow the known ones.

Restoring a revision:

9. The request carries the version of the issue file the user was looking at. If the file is
   another one now, the restore is a conflict and writes nothing.
10. A revision that is damaged (spec 9.2), is missing, or cannot be read as an issue file is never
    restored.
11. The updates region is replaced as a whole by that of the snapshot: the update blocks with their
    IDs, times, and attributes, and the text between them. Text before the description, between
    the regions, and after the updates stays as it is in the current file (INV-2).
12. A field that the configuration has switched off is left as it is. A title in the snapshot that
    is not a valid title is not restored.
13. A status or a priority that the configuration no longer has is not replaced silently. The
    answer names the field and the value, and the user chooses a replacement; for a priority, none
    is also a choice.
14. A restore that would change nothing writes nothing and creates no revision.
15. The interface offers Restore only while no text of the issue is unsaved, so that a restore
    never meets a draft.

Drafts:

16. Each update that is being edited, and the update that is being written, has a draft of its own
    in the issue store and an emergency draft of its own on disk. The rules of ADR 0017 apply to
    each.
17. Unsaved text for an update that another program removed from the file stays on screen, with
    nothing to save it into, until the user discards it.

Not built:

18. Q16 of the review: an issue file that another program deletes leaves the board (spec 11.5).
    Its history stays on disk. The app does not offer to bring it back from its last revision. The
    owner decided against it for now and wants to come back to the question.

## Alternatives considered

- Removing `edited_at` when an update is deleted: loses a fact, and a restore would have to guess
  it back.
- Letting a deleted update be edited: the edit would have to restore it on the side, two changes
  in one.
- Restoring updates one by one, matching by ID: an update that exists now and did not exist then
  would have to be deleted with a tombstone or kept, and either choice makes the result something
  that never was a revision.
- Restoring the whole file byte for byte: would undo `rank`, the lifecycle fields, and
  `created_at`, against spec 9.6, and would drop text that another program put outside the regions
  since.
- Choosing the default status in place of one that no longer exists: against spec 9.6, which wants
  the user to choose.
- Letting a restore run over unsaved text and marking the draft as conflicted afterwards: correct
  by the rules of spec 11.5, but it turns one deliberate action into a conflict the user did not
  ask for.

## Consequences

- A restore gives back a state the issue once had in its regions, and leaves alone what the app
  does not manage.
- The text of a deleted update is in the history and nowhere else. A workspace whose history folder
  was removed cannot restore it, and says so.
- Restoring a revision can restore references to attachments that are gone. The issue then has a
  Warning (spec 9.6).
- Between update blocks a restore can remove text that another program put there after the
  revision was made. That text is in the revision that the restore records the file as before it
  writes, like every external change (spec 9.3).
