# 0024. Configuration: what the spec left open

Status: Accepted

Date: 2026-11-21

## Context

Spec section 7 and 12.8 describe the configuration and its Settings view. Building them raised cases
the spec does not decide. None of them changes the format of an issue file; the format of the
configuration history is in [ADR 0023](0023-configuration-changes.md). This record is what was built,
and the spec says the same. The owner confirmed it on 2026-11-21.

## Decision

`config.yaml`:

1. Settings keeps comments, unknown keys, and layout in `config.yaml` as the app does in frontmatter
   (review question Q15). A comment on an option that is deleted goes with it. A file the app cannot
   change without changing something else in it is refused, with a message that says to change it by
   hand.

The Settings view:

2. The workspace part is one form with one Save. One save is one version of the configuration and,
   where it rewrites issues, one transaction. Tags and the versions of the configuration act at
   once, each after a question. The theme acts at once and is no part of the form.
3. The ID of a new status or priority is made from its name (lower case, hyphens) and cannot be
   edited. An ID that the configuration in effect has is not given to a new option, also not when
   that option is deleted in the same change.
4. The order of statuses and priorities is changed with Move up and Move down buttons, not by
   dragging.
5. The default status cannot be deleted before another one is the default. A status that takes the
   issues of a deleted one cannot be deleted in the same change.
6. A save that rewrites issue files says how many at most, on the board and in the archive, and
   asks before it does. A save that rewrites none asks nothing.
7. Changes to the settings that are not saved are asked about like unsaved text (spec 12.9): when
   the Settings tab, the workspace, or the window is closed. The form keeps them while another tab
   shows.
8. When another configuration comes into effect while the form has changes, the form says so and
   cannot be saved; the changes are discarded by the user.
9. With a workspace open the theme is in Settings and in the View menu. Without one it is in the
   header, where Settings cannot be reached.

Bulk changes:

10. Active issues that a deleted status moves go to the top of the column of the replacement, in the
    order they had. When no rank fits there, the whole column gets new ranks, and the issues that
    were in it are rewritten with it. Archived issues keep their rank; it is judged when they come
    back.
11. A rewritten issue gets a new `updated_at`. An issue that only gets a new rank does not, as for
    any reorder.
12. A status that becomes a completed one sets `completed_at` to now where it is absent and keeps a
    time that is there. An issue that enters a completed status through a replacement gets the time
    of the change (spec 8.9).
13. "An affected file is a Problem" (spec 7.7) means: a file that napkid cannot manage and that can
    be read far enough to see that the change concerns it, in the root or in the archive. A file
    that cannot be read that far is passed by; should it carry the deleted status, it is a Problem
    that Choose status can fix.
14. "Unsaved draft" (spec 7.7) means what it means for automatic archiving: a text in Write mode in
    the window, changed or not, and an emergency draft on disk. For archived issues too.
15. A priority counts as in use when a file carries it, also while the field is switched off.

The history of the configuration:

16. A version can be restored when every status and priority that an active or archived issue
    carries exists in it, the ones the current configuration does not have included. The trash does
    not count.
17. The first snapshot of a workspace from before this phase says it was changed by another program,
    because that is all the app can know about a file it finds.
18. The preview of a version is its text. There is no difference view between versions.

Tags:

19. Rename refuses a name that is in use and says to merge. Merge takes any number of tags into one,
    which may be a new one. A merge cannot be taken apart again; the question says so.
20. A name that differs from a tag only by case is allowed and pointed out, in Settings and in the
    issue view (spec 7.6).
21. Tags are listed without regard to case, so that tags which differ only by case stand together.
22. No tag operation is offered while the field Tags is switched off.

The board:

23. A filter for a priority or a tag that is not offered any more is dropped, so that no issue is
    hidden by a filter nobody can see.

Not built:

24. Automatic colors or a palette for new options: a new option starts gray.
25. A way to take back a tag rename or merge, other than renaming again.

## Alternatives considered

- Settings that apply each change at once: every keystroke in a name would be a version of the
  configuration, and a change that rewrites issues could not say what it does before it does it.
- IDs the user types: one more thing to validate and explain, for a value that is never shown again.
- Moving issues of a deleted status to the bottom of the new column: a status change in the issue
  view goes to the top (spec 8.4), and a bulk change should not differ.
- Stopping every bulk change while any unreadable file is in the root: one broken file would block
  every change to statuses and tags.
- Restoring a version that lacks a status only archived issues carry: they would come back as
  questions later, one by one. The spec asks for the refusal.
- Renaming a tag into an existing one as a silent merge: two operations with different consequences
  under one button.

## Consequences

- The history of the configuration has one entry per save, not per value.
- A user who wants another ID for a status has to edit `config.yaml` by hand, and the issues with it.
- A bulk change can rewrite issues that the user did not name: the issues of a column that had to
  be re-ranked. They show in the count the app reports afterwards.
- A workspace with an archived issue whose status is not in any version cannot restore any version
  until that issue is unarchived with another status.
