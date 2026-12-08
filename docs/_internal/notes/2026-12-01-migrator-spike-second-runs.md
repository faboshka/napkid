# The second runs of the migrator's spike against GitHub (2026-12-01)

After [the first run](2026-12-01-migrator-spike-first-run.md) and the corrections it led to, the
owner ran the spike of M1 ([progress](../progress.md#m1---extraction-and-the-spike)) twice more, on
macOS with the GitHub CLI 2.106.0:

- against <https://github.com/orgs/kubernetes/projects/269> again, and
- against <https://github.com/orgs/github/projects/4247>, the public roadmap of GitHub.

Both are public projects of an organization. The reports are not in the repository. This note says
what they answered, what had to change in the migrator, what was sharpened in the spike, and what
is still not known.

After those changes the owner ran the spike against the roadmap once more.
[That run](#the-run-after-the-corrections) is at the end, with what is left open when M1 ends.

No run wrote anything to GitHub. Each asked for the first byte of a few uploads, without
credentials.

## What had to change in the migrator: archived items

GitHub answered the question about its schema this time. The items of a project take an argument,
`archivedStates`, and
[GitHub's reference](https://docs.github.com/en/graphql/reference/projects) says what it does:

> Filter items by their archived state. Defaults to only returning items that are not archived.

The migrator did not give that argument. It could therefore never have seen an archived item, and
the count it checks itself against left them out as well, so the check held. Both reports say that
no item was archived, and that says nothing about either project.

Changed:

- The query for the items asks for both states, `[ARCHIVED, NOT_ARCHIVED]`. The count of the
  completeness check comes with the same query and so counts both.
- The query that finds the project no longer asks for a count of items. It was read and never used.
- The fake GitHub of the tests leaves archived items out unless a query asks for them, as GitHub
  does. Six tests that were there already failed until the query asked.

The run after the corrections sent the query as it is now: a third of the roadmap had been missing
([below](#the-run-after-the-corrections)).

There is no time of archiving. An item has `isArchived`, `createdAt`, and `updatedAt`, and nothing
that says when it was archived; none of the 51 kinds of event on the timeline of an issue is an
archiving. `archived_at` is therefore always the time of the migration, which is the fallback of
[spec 19.4](../github-migrator-spec.md#194-lifecycle-times).

## What the schema says

| Question | Answer |
|---|---|
| What can stand behind an item? | A draft issue, an issue, a pull request. The type of an item also has `REDACTED`, for an item the session may not see; the migrator skips an item without content as one it cannot read. |
| Which types of field are there? | 21. The migrator maps `SINGLE_SELECT` and `DATE`. A `MULTI_SELECT` exists by now; it is passed over like every field that is not mapped. |
| Which kinds of field definition? | Four. The query for the fields asks through what they share, so a kind that is added later is still read with its name and type. |
| Which kinds of field value? | 13. The migrator reads two and passes over the rest. |
| Which colors can an option have? | Eight, and no other: `GRAY`, `BLUE`, `GREEN`, `YELLOW`, `ORANGE`, `RED`, `PINK`, `PURPLE`. |
| What does a draft have? | A title, a body, its two times, its creator, and assignees. No number, no address, no comments, and no timeline: [spec 9.2](../github-migrator-spec.md#92-draft-issues) assumed as much. |
| What does a change of status hold? | Who did it, its time, the status before, the status after, the project, and whether an automation did it. By the reference both statuses are text and never absent; the project can be absent. |
| Is a hidden comment listed? | A comment has `isMinimized` and a reason for it. The migrator does not ask for either: a comment that was hidden on GitHub is imported like any other. |

## The fields against the project's own page

Nobody had compared what the migrator reads with what GitHub shows. For both projects the data that
the public page of the project carries for its table was set against the report:

| | Fields on the page | Fields read | Single-select fields | Their options |
|---|---|---|---|---|
| Kubernetes | 49 | 48 | 19 | 138 |
| Roadmap | 20 | 19 | 6 | 25 |

Every single-select field has the same options on the page and in the report, by name, by color,
and in the same order. The one field that the page has and the API does not list is the same in
both projects: the type of the issue. The migrator has no use for it.

## The second project

The roadmap is a different kind of project than the first, and it adds to
[what a real project looks like](2026-12-01-migrator-spike-first-run.md#the-shape-of-a-real-project):

- 664 items, all of them issues of one repository, with 721 comments, at most 8 on one issue. Read
  in 29 requests and 44 seconds: one request to find the project, one for its fields, 27 pages of
  items. No issue needed a further request.
- 345 of the 664 items have no status. [Spec 12.4](../github-migrator-spec.md#124-an-item-without-a-status)
  gives each the default status and has the report list it: here that list names more than half of
  the project.
- The status field has four options, and the one for finished work has none of the usual names. As
  in the first project, the mapping file has to say which status is completed.
- One option name has 41 characters, one more than napkid allows. It belongs to a field that is not
  mapped; the shortening of [spec 12.1](../github-migrator-spec.md#121-the-statuses-of-the-configuration)
  is needed in practice all the same. Option names also hold characters outside ASCII.
- CRLF line endings: 184 of 664 descriptions and 81 of 721 comments. The question about listing or
  counting them ([progress](../progress.md#open-questions)) stands.
- Titles are at most 146 characters long. 57 different labels, the longest of 31 characters, none
  with a comma. Every time has the expected form. No author is unknown.
- Not once in 1385 texts: a code fence that is never closed, a line that looks like a napkid
  marker, a control character, a lone CR.
- Uploads are common here: 75 in 51 texts, 50 of which are descriptions. 15 of the 75 stand in an
  `<img>` element, so the rule of [spec 20.2](../github-migrator-spec.md#202-download) for such
  elements is needed.

## History

On the timelines of 15 issues of each project:

| | Kubernetes | Roadmap |
|---|---|---|
| Changes of status | 447 | 58 |
| Of the project that was read | 55 | 58 |
| Of other projects | 392 | 0 |
| Without a project | 0 | 0 |
| Issues with more than 100 changes | 0 | 0 |
| Of this project: the status it went to is an option of the status field today | 38 | 2 |
| It is an option of another field today | 0 | 12 |
| It is no option of any field today | 17 | 44 |
| Issues whose last change went to the status the item has now | 14 of 15 | 1 of 15 |

The last count of the three may hold changes to no status at all: these reports did not tell them
apart from a name that is gone.

What this means:

- An event holds the names of the two statuses as text, as they were called on the day. It is not
  tied to an option. When an option is renamed or removed, the events of before keep the old name.
- A project can reshape its status field altogether. On the roadmap 56 of 58 changes went to names
  that are no status today, and 12 of those names are options of another field now.
- So the last change of an issue is not always the way into the status it has now. On the first
  project it nearly always is. On the roadmap it is not, for the 15 issues that were asked: those
  were the first 15 of the project, and with 345 of 664 items without a status they are probably
  items whose status was removed. These reports cannot say; the run after the corrections did
  ([below](#the-run-after-the-corrections)).
- A change of status can be used for a true `completed_at` exactly when the status it went to is
  the name of the status the item has today. Then it is the way into that status, and its time is
  the time of completion. In every other case the fallback of
  [spec 19.4](../github-migrator-spec.md#194-lifecycle-times) applies.

One request an issue brings its changes of status. For the roadmap that would be 664 requests
more, about ten minutes at the pace of these runs, and well within 5000 an hour.

## Attachments

What a request for the first byte of an upload answered, without credentials:

| Form of the address | Tried | Answer |
|---|---|---|
| `user-images.githubusercontent.com/...` | 3 | The file, from that host. An image type, no file name. |
| `github.com/user-attachments/assets/<id>` | 2 on Kubernetes | A redirect to `github-production-user-asset-6210df.s3.amazonaws.com`, then the file. An image type, no file name. |
| The same form | 2 on the roadmap | 404 from `github.com`, both times. |
| `github.com/user-attachments/files/<number>/<name>` | 2 | A redirect to `objects.githubusercontent.com`, then the file, with its type and its file name. |
| `github.com/OWNER/REPO/assets/<number>/<id>` | 2 | A redirect to the same storage host as the first form, then the file. An image type, no file name. |
| A signed address from the text as GitHub renders it | 4 | The file, from `private-user-images.githubusercontent.com`. |

What follows:

- **Uploads of a public repository can be downloaded without credentials**, in all four forms. Two
  of them lead through a redirect to a host that is neither `github.com` nor under
  `githubusercontent.com`; the list of allowed hosts of
  [spec 20.8](../github-migrator-spec.md#208-redirects) has to name it exactly.
- **An image has no file name and often no extension**: 26 of 75 addresses on the roadmap end in an
  identifier. The name of the stored file has to come from the type of the answer.
- **The size is known before the file is read.** Every file answered a request for a range with its
  whole length, so the size limit of [spec 20.9](../github-migrator-spec.md#209-limits) can be
  checked on the first answer.
- **An upload in a public issue can still be out of reach.** Two of two on the roadmap answered 404,
  and by the counts of the report GitHub's rendered text kept the plain address for those two, where
  it signs the others. They were probably uploaded somewhere the public cannot see. A failed
  download is an ordinary outcome ([spec 20.5](../github-migrator-spec.md#205-failed-downloads)),
  not an exception.
- **GitHub signs images when it renders a text.** The two forms with `assets` come back as addresses
  of `private-user-images.githubusercontent.com` that carry a signature and answer without
  credentials. By the counts, the older form and files that are not images keep their address. The
  report counts addresses by host and does not say which became which, so this is read from the
  numbers, not seen. It is the one route that could reach an upload of a private repository without
  taking credentials out of `gh`. Whether it does is not known: both projects are public.

Each signed address was requested twice by mistake: GitHub renders an image as a link around it, so
its address stands twice in the text. The four signed requests were two images.

## What was sharpened in the spike

1. **Archived items.** The spike now also asks GitHub how many items it counts with the archived
   ones, without them, and when not asked. The report shows the three beside what was read.
2. **Which issues are asked for their history.** They were the first 15. Now they are spread evenly
   over the project, after the archived ones, which make up at most a third.
3. **What the last change says.** For each issue the report now tells apart: it went to the status
   of now; to another status that exists; to a name that is no status any more; and, for an item
   without a status, whether the last event took the status away or names one. It also counts
   changes to no status at all. By the reference a status is text and never absent, so such a
   change can only come as an empty text, if it comes.
4. **Signed addresses.** Each image is requested once.
5. **The two queries that a project seldom needs.** The migrator reads on with a query of its own
   when an item has more than 50 field values or an issue more than 50 labels. No real project
   needed either. The spike now sends both once, from a place GitHub named, so that every query of
   the migrator but one has been answered by GitHub. The one is the project of a user.

23 deliberate defects were put into the changed code, one at a time: the query without the
argument, with one state only, the counts swapped, the sample taken from the front, each case of
the last change, the two places swapped. The tests caught all 23.

## The run after the corrections

The owner ran the corrected spike against the roadmap once more, the same day. It sent the query
for the items as it is now.

Archived items:

| GitHub counts | |
|---|---|
| When a query does not ask | 664 |
| Items that are not archived | 664 |
| Archived items | 310 |
| **Read by the migrator** | **974** |

- The earlier run had read 664 items and taken them for the project. 310 more were archived: 308
  issues and 2 drafts. The count that the migrator checks itself against is now 974, and it held.
- 39 pages of items, 41 requests in all for the reading, 60 seconds. 1052 comments.
- Archived items are told apart from the others by GitHub's own word for each.

The project as a whole reads a little differently than its active part:

- 649 of 974 items have no status.
- CRLF line endings: 462 of 974 descriptions, nearly half, and 141 of 1052 comments.
- 163 uploads in 111 texts, 37 of them in an `<img>` element. Six are videos, by the ending of
  their address; the size limit of [spec 20.9](../github-migrator-spec.md#209-limits) will meet
  those.
- Still not once, now in 2026 texts: a code fence that is never closed, a line that looks like a
  napkid marker, a control character, a lone CR.

The two queries that a project seldom needs: GitHub answered both. Every query of the migrator has
now been answered by GitHub except the one that finds the project of a user.

History, on 15 issues spread over the project, 5 of them archived:

| The last change of status of an issue | Issues |
|---|---|
| Went to the status the item has now | 4 |
| Went to another status that exists today | 0 |
| The item has a status, and the change went to a name that is no status any more | 1 |
| The item has no status, and the change names one | 10 |
| The item has no status, and the change took it away | 0 |

- None of the 35 changes went to no status. An item whose option was removed has no status today,
  and no event says so: that is what the 10 issues show.
- Not once did a change go to another status that exists. Where the names still mean what they
  meant, the events and the present agree.
- Of the five issues that have a status, four have a last change into it. That is the rule from
  above at work: those four would get a true time, and the fifth, whose status was renamed since,
  the time of the migration.
- 19 of the 35 changes have no status before them: the first status an item got.
- Whether archiving leaves a trace on the timeline of an issue could not be told. No kind of event
  is named for it.

Attachments answered as before. The two signed addresses were two different images this time, and
each brought a file of exactly the size that its plain address brought: the signed addresses are
those of the form `github.com/OWNER/REPO/assets`. The two uploads of the form
`github.com/user-attachments/assets` answered 404 again.

## Still open when M1 ends

The owner has no project of their own to run the spike against for now. These were not seen
against GitHub, and nothing that was built depends on a guess about them:

| Not seen | What it means until it is |
|---|---|
| An upload of a private repository: its plain address, a signed one, a file that is not an image | M3 does not build a way to them. Such an upload is a failed download: its link stays and the report names it ([spec 20.5](../github-migrator-spec.md#205-failed-downloads), [20.12](../github-migrator-spec.md#2012-the-limit)). The signed address is the route to try when there is a private project to try it on. |
| The project of a user | The query differs from the one for an organization in one word. It is covered by a test, and GitHub has not answered it. The first migration of a project of the owner's own shows it. |
| A pull request among the items | The schema confirms the kind, and the tests cover the skipping. No real project that was read had one. |

## Where M3 and M4 stand

- **M3 builds `download`**, with `links-only` and `skip`, for what answers without credentials: the
  four forms above, redirects to the two storage hosts only, the name from the type of the answer.
  That covers public repositories. An upload that does not answer keeps its link and is reported,
  as the specification says. M3 does not ask GitHub for rendered texts: nobody has seen that route
  reach a private upload, and code for it could not be tried.
- **M4 can be built** in the shape of [spec 18.5](../github-migrator-spec.md#185-revisions-are-not-events),
  with one rule added: the time of a change becomes `completed_at` only when the change went to the
  name the status has today. How many issues get a true time then depends on the project: nearly
  all where the statuses kept their names, few where the status field was reshaped. The others get
  the time of the migration, named as that in the report. Whether to build it is the owner's
  question ([Appendix B](../github-migrator-spec.md#appendix-b-open-questions-for-the-owner)); the
  recommendation is to build it, after M2 and M3.
