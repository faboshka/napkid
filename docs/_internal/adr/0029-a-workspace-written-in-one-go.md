# 0029. A workspace written in one go: `populateWorkspace` in the core

Status: Accepted

Date: 2026-12-01

## Context

The GitHub migrator has to write a workspace whose issues come with times, updates, and identifiers
of their own ([migrator spec 5.5](../github-migrator-spec.md#55-changes-to-the-core)). The session
of the core cannot write that: it stamps what it creates with its clock, chooses the IDs of issues
and updates, and writes no key and no attribute it does not know. Setting its clock back would
write revisions that are full copies of the issue as it is today, dated in the past, which
[the review](../notes/2026-11-30-migrator-codebase-review.md) ruled out.

The functions that can write such an issue were inside the core and not exported: `renderNewIssue`
and `editIssueFile`, which read their result back before they return it (W3, W4 of
[spec 6.6](../spec.md#66-writing-rules)).

The owner confirmed this record on 2026-12-03.

## Decision

1. The core gets one function, `populateWorkspace(fs, environment, { config, issues })`. It turns
   an empty directory into a complete workspace: the issue files, a first revision of each,
   attachments, archived issues in the archive, `state.json`, and `config.yaml` last. It knows
   nothing of where the issues come from.
2. An issue is given with its ID, its fields, its times, its updates, extra keys of the
   frontmatter, attachments, and the time it was archived at. An issue with that time goes into
   the archive; without it, onto the board.
3. Every file is settled in memory before the first one is written, with the functions that write
   an issue everywhere else. A request that cannot be written as it stands is refused, and the
   directory stays empty. This includes everything the board would warn about: an unknown
   priority, a completed status without its time, a title that is too long. A workspace that is
   made in one go starts without a warning.
4. The first revision of each issue is the file itself, with the time of writing, the source
   `external`, and the event `issue_created`: what napkid records by itself for a file it finds
   without history ([spec 9.3](../spec.md#93-external-changes-in-history)). Nothing is dated back.
5. Ranks are given by the function: each column in the order its issues are given, evenly spread,
   as after a rebalance. An archived issue gets one like any other, so that it has a place when it
   comes back.
6. `next_id` is one more than the highest ID given. The IDs need not be consecutive.
7. Every file is created and none is replaced. Until `config.yaml` is there the directory is not a
   workspace ([spec 5.7](../spec.md#57-creating-a-workspace)), so a call that was cut off cannot
   be taken for one that finished. The function does not remove what it wrote after a failure:
   that is the caller's part, who made the directory. No lock is taken, because nothing can open
   the directory before the function is done with it.
8. Two things can now be written that could only be kept before:
   - extra keys of the frontmatter on a new issue: text, a whole number, or one level of such
     values by name. They stand behind napkid's own keys. A key of napkid's own cannot be one.
   - an edit time and further attributes on an update that is added. A name of napkid's own
     (`id`, `at`, `edited_at`, `deleted_at`) cannot be a further attribute.
9. `attachmentFileName` and `attachmentReference` are exported, so that a caller names a file and
   refers to it the way the core does. An attachment is given under the name it is to have, and
   the function refuses a name that `attachmentFileName` would not give. Its content is given as
   it is, or as a function that reads it; the function is called when the file is written and not
   before, one attachment at a time, so that a caller with many large files never holds them all
   (added on 2026-12-01, with M3 of the migrator).
10. `createWorkspace` and `populateWorkspace` share the step that writes `config.yaml` and starts
    its history. Nothing else of the existing code changed, and `hasLineBreakOrControl` is exported
    from the contracts.

The format of a workspace does not change, and the app does not change.

## Alternatives considered

- **The session with its clock set back.** Wrong history, as above.
- **Creating the workspace with `createWorkspace` and filling it afterwards.** The directory would
  be a workspace from the first step on, with the default configuration and a part of its issues.
  A run that was cut off would leave something that opens.
- **Exporting `renderNewIssue`, `editIssueFile`, `spreadRanks`, and the paths, and letting the
  migrator put the workspace together.** The layout of a workspace would then be known in two
  places, and the second one would not be covered by the tests of the first.
- **Accepting issues that carry warnings.** The migrator would have to open the workspace to learn
  that it wrote something the board complains about. Refusing first means nothing is written.

## Consequences

- A program that brings issues from elsewhere has one call to make, and gets back either a whole
  workspace or a reason and an empty directory.
- A large import holds every issue file in memory before it writes.
- Every file is flushed as it is written, like everything the core writes. A thousand issues are a
  few thousand flushes.
- The caller has to remove what was written when the call fails after it began to write.
