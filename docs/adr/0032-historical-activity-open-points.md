# 0032. Historical activity of the migrator: what its specification left open

Status: Accepted

Date: 2026-12-01

## Context

M4 of the migrator reads what GitHub has of the past of an issue
([migrator spec, section 18](../github-migrator-spec.md#18-historical-activity)). The phase is
optional. What GitHub answers was seen in M1, on thirty issues of two projects
([note](../notes/2026-12-01-migrator-spike-second-runs.md#history)), and the specification gave
the shape: a change of status can give the time of completion, every change is listed in the JSON
report, and nothing is written as a revision. This record is what was built, and the
specification says the same. The owner confirmed the points on 2026-12-03.

## Decision

Whether and when:

1. The phase is built. Whether to build it was the owner's question
   ([Appendix B](../github-migrator-spec.md#appendix-b-open-questions-for-the-owner), question 2).
   After M3 the owner asked for the next phase, and that was taken as the answer. It can be left
   out again as a whole: nothing else depends on it.
2. There is no argument that switches it off. It costs about one request for every 25 items, and
   nothing that goes wrong in it ends a migration.
3. GitHub is asked only when the statuses of the workspace come from the field of the project
   that is called `Status`. A change of status on GitHub is a change of that field. Where a
   mapping file names another field as the status, or the project has no status field that is
   mapped, a change says nothing about an issue of the workspace, and none is read. The report
   says so.
4. A dry run reads the changes as a migration does, so that what it says of the times of
   completion is what a migration would say. The specification allowed it to read less (6.6).

What is read:

5. Changes of status, and no other kind of event: not closing and reopening, not renaming, not
   labels. Only the status has a place in napkid that a time from GitHub can fill.
6. Of a change: its time, the status before, the status after, and its project. Not who made it
   and not whether an automation did: neither is needed, and a report holds no name that it does
   not need (spec 26.5).
7. In a pass of its own, after everything required is read. One query walks the items of the
   project a second time, 25 to a page, and asks each issue for its changes, 100 to a page. An
   issue with more is asked by itself for the rest. So nothing about the past can keep an item
   from being read, and a project of 1000 items needs about 40 requests more, where one request
   an issue would need 1000.
8. Only the changes of the project that is migrated (spec 18.3). A change of another project is
   counted and left out. A change whose project GitHub does not name is one of another project:
   the project that is migrated can be read, or nothing would have been. An entry that GitHub
   does not show at all is passed over.
9. A draft is not asked about: it has no timeline.

What a change gives (spec 18.5, 19.4):

10. The time of completion of an issue in a completed status is the time of its last change of
    status in this project, when that change went to the name that the status of the item has
    today. The names are compared as they are written, with the whole name of the option on
    GitHub, also where napkid's name of the status is a shortened one.
11. In every other case the time of the migration stands in, as before, and the report gives the
    reason for each issue: no change on record, a last change to another name (a status that was
    renamed since, or an item whose status was set with no change on record), changes that could
    not be read, a draft, or a time that cannot be used.
12. When one change of an issue has a time that cannot be used, no change of that issue gives a
    time: which one was the last is then not known.
13. With two completed statuses, an issue that moved from one to the other gets the time of that
    move. napkid itself keeps the earlier time when an issue moves between completed statuses
    (spec.md 8.9). To do the same here, the names of the past would have to be read as the
    statuses of today, which is the guess that point 10 avoids.
14. Nothing else of an issue follows from a change. `updated_at` stays what GitHub says it is,
    also when the time of completion is later; an issue that is not in a completed status has no
    time of completion, whatever it once was.

What can go wrong (spec 8.6, 24.2):

15. An issue whose changes GitHub answers with an error, or that is gone when it is asked about,
    is named in the report as not read, with what GitHub said. The others are read.
16. A request that fails after the usual attempts ends the reading. What was read stays, and
    every issue that was not reached is named with the reason. The pages after it are not asked
    for: each would be tried as often again.
17. A timeline that cannot be read to its end is not read at all: a part is never taken for the
    whole.
18. None of this fails a migration or changes its exit code. It is a warning. Only a run that
    the user ended is passed on.

The report (spec 26.3):

19. The JSON report lists every change that was read, by issue, with time, status before, and
    status after, and says for every issue in a completed status where its time comes from. The
    Markdown report gives the counts, by reason, and names the issues that could not be read.

## Consequences

- How many issues get a true time depends on the project: nearly all where the statuses kept
  their names, few where the status field was reshaped.
- A project whose `Status` field was renamed, or whose statuses come from another field, gets no
  time from GitHub.
- The query that asks 25 issues at once for their changes was built from two parts that GitHub
  answered in M1, and was not itself sent to GitHub before the owner's first run.
- A status that is completed in napkid by a mapping file works like any other: what counts is
  the name.
