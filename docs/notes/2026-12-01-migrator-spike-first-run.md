# The first run of the migrator's spike against GitHub (2026-12-01)

The owner ran the spike of M1 ([progress](../progress.md#m1---extraction-and-the-spike)) against a
public project of an organization, <https://github.com/orgs/kubernetes/projects/269>, on macOS with
the GitHub CLI 2.106.0. This is what the report showed, what was wrong in the spike itself, and what
is still not known. The report is not in the repository: it holds the names of the project's fields
and options, and in this project some options are names of people.

The run wrote nothing to GitHub and asked for no attachment (see
[what was wrong](#what-was-wrong-in-the-spike)).

What was still open at the end of this note is taken up in the note on
[the second runs](2026-12-01-migrator-spike-second-runs.md), which also found why this run could not
have seen an archived item.

## What GitHub answered

| Question | What the run showed |
|---|---|
| Are the queries of the migrator valid against GitHub? | Yes, those that ran: the project of an organization, its fields, its items in five pages of 25, and the comments beyond the first 50 of an issue. Not shown by this run: the project of a user, and the queries for more than 50 field values or labels of one item. The report did not yet say which queries were sent; it does now. |
| Does the completeness check hold against real counts? | Yes. 108 items were read and GitHub counted 108; 5047 comments were read, 198 of them on one issue, and for every issue the comments read matched GitHub's count. |
| Which kinds of items are there? | 103 issues of one repository and 5 draft issues. No pull request, no item that could not be read, no kind the migrator does not know. Skipping a pull request has therefore not been seen against GitHub. |
| Are archived items among the items? | Not answered. None of the 108 was archived, and the run cannot tell a project without archived items from an API that leaves them out. |
| What does it cost? | One point per request: 45 requests, 45 points, of 5000 an hour. A project of this size is far from any limit. |
| What do times look like? | Every time of every item and comment, 5785 of them, has the form `2026-03-01T10:00:00Z`. |
| Are there authors GitHub no longer knows? | 2 of 5047 comments. No item without an author. The form of [spec 17.7](../github-migrator-spec.md#177-unknown-author) is needed in practice. |

## The shape of a real project

Fields:

- 48 fields, 19 of them single-select with 138 options between them. The status field is one of
  many that look alike; the mapping must name it, and a mapping file is needed as soon as a project
  is more than a plain board.
- The status field has 14 options, and none of them means "done". A project need not have a
  completed status at all.
- Option names hold `@`, `(`, `)`, `/`, `:`, and `-`. The longest has 31 characters, under napkid's
  limit of 40.
- Eight color names occur: `GRAY`, `BLUE`, `GREEN`, `YELLOW`, `ORANGE`, `RED`, `PINK`, `PURPLE`.
  92 of the 138 options are `GRAY`.
- Field types the specification does not name, and which are passed over as built
  ([ADR 0028](../adr/0028-github-adapter-and-extraction-open-points.md), point 11): `PARENT_ISSUE`,
  `SUB_ISSUES_PROGRESS`, `CREATED`, `UPDATED`, `CLOSED`, `LINKED_PULL_REQUESTS`, `REVIEWERS`.
- Several single-select fields keep people as their options. Such a field is no tag and no status;
  it is simply not mapped.

Texts, 108 descriptions and 5047 comments:

| Shape | Descriptions | Comments |
|---|---|---|
| Longest, in characters | 6099 | 6770 |
| Empty | 5 | 0 |
| With CRLF line endings | 1 | 429 |
| With a lone CR | 0 | 0 |
| Ending inside a code fence | 0 | 0 |
| With a line that looks like a napkid marker | 0 | 0 |
| With a control character | 0 | 0 |
| With an HTML element | 4 | 105 |
| With `<details>` | 1 | 103 |
| With `<img>` | 0 | 0 |

Titles are at most 97 characters long (napkid allows 200). There are 33 different labels, the
longest of 28 characters (napkid allows 50 for a tag), none with a comma.

What follows for M2:

- CRLF is ordinary: one comment in twelve has it. [Spec 16.3](../github-migrator-spec.md#163-text-that-napkid-can-store)
  has the report list each change of a text with its issue. For line endings that list would name
  most issues of a project like this one. Whether they are listed or counted is a question for the
  owner before M2 builds the report ([progress](../progress.md#open-questions)).
- The repairs for an open fence and for a line that looks like a marker are needed rarely: not once
  in 5155 texts. They stay, because one such text makes an invalid file.
- `<details>` comes from comments that programs write. napkid shows it as text, and the report
  counts the issues with raw HTML, as [spec 16.2](../github-migrator-spec.md#162-what-is-specific-to-github)
  says.

## History

On the timelines of 15 issues:

- Changes of status are there as events of their own kind, 447 of them. Every one names its project:
  55 belong to the project that was read and 392 to other projects that hold the same issues. Changes
  of this project can therefore be told apart, as [spec 18.3](../github-migrator-spec.md#183-only-this-project)
  requires.
- Entering and leaving a project, closing, reopening, and renaming are events too.
- 12 of the 15 timelines have more than 100 entries, so a timeline is read by kind of event, not as a
  whole.
- Only issues were asked. Whether a draft has anything like a timeline is a question for the schema.

Not shown: whether the last change of status of an item is the status it has now, which is what a
true `completed_at` needs ([spec 19.4](../github-migrator-spec.md#194-lifecycle-times)). The first
report counted something else, by mistake; see below.

## Attachments

Six addresses of GitHub in 5155 texts, none of them in the description of an issue:

| Form | Count | What it is |
|---|---|---|
| `github.com/user-attachments/assets/<id>` | 2 | An upload, written as a Markdown image, without an extension in its address |
| `github.com/user-attachments/files/<number>/<name>` | 2 | An upload, a file with its name |
| `user-images.githubusercontent.com/...` | 1 | An upload in the older form, written as a Markdown image |
| `raw.githubusercontent.com/...` | 1 | A file of a repository. A link, not an attachment |

Nothing was asked of any of them, because of the second mistake below. What answers a request for
an upload is therefore still not known, for a public repository or a private one.

## What was wrong in the spike

1. **The question about the schema was refused.** GitHub answers a query that uses a field of its
   introspection more than twice with an error, and the spike asked for twelve types in one query.
   It now asks for one type in a request. The fake GitHub of the test refuses as GitHub does.
2. **Uploads were looked for in descriptions only**, to decide what to ask GitHub to render and what
   to request. None of the six was in one, so nothing was rendered and nothing was requested. The
   spike now looks at comments as well, asks GitHub to render the comment or the description an
   upload stands in, and tries at most two different uploads of each form.
3. **A file of a repository counted as an attachment.** It is still counted, and never requested:
   only what a person uploaded is a candidate for [spec 20.6](../github-migrator-spec.md#206-what-is-recognized).
4. **One count said nothing.** Whether the status of a change is the name of an option was counted
   over the changes of every project and against the options of every field. The spike now counts,
   for the changes of this project only, whether the status is an option of the status field, and
   for each issue whether its last change is the status it has now.
5. **The report promised more than it kept.** It said it holds no login. It holds the names of
   options as they are, and a project can keep people as options. Nothing private left this public
   project, but the wording was wrong. It is corrected in the report, in the script, and in
   [ADR 0028](../adr/0028-github-adapter-and-extraction-open-points.md), point 15.

Also new in the report: how often each query was sent, and how long the reading took.

A report named `spike-<something>.json` in the repository root is now ignored by git, so that it can
be handed over where it was written and is never committed.

## Still open

| Question | What answers it |
|---|---|
| Are archived items listed, and is there a time of archiving? | A project that has archived items, and the schema |
| Which fields and arguments does GitHub offer for items, drafts, and the events of a project? | The schema, now that the question is asked as GitHub allows |
| Is the last change of status the status of now? | The same project again |
| What answers a request for an upload, and what address does the rendered text hold? | The same project again, for a public repository |
| The same for a private repository | A small project of the owner's own, with a private repository. This decides whether M3 builds downloads |
| The project of a user; a pull request among the items | Any project that has them |

## Where M3 and M4 stand

- **M4** can be built in the shape of [spec 18.5](../github-migrator-spec.md#185-revisions-are-not-events):
  GitHub has the changes of status, with their time and their project, for one request an issue. It
  waits for one more answer, whether the last change matches the status of now.
- **M3** is not decided. Recognizing uploads and the modes `links-only` and `skip` need nothing from
  GitHub. Whether `download` is built depends on what a request for an upload answers, above all in
  a private repository.
