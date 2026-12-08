# 0028. The GitHub adapter and the extraction: what the migrator's specification left open

Status: Accepted

Date: 2026-11-30

## Context

M1 of the migrator builds the adapter for the GitHub CLI and the extraction of a project
([migrator spec](../github-migrator-spec.md), sections 7 and 8). Building it raised points the
specification does not decide, and two where what it says could not be built as written. None of
them changes the format of a workspace or the app. This record is what was built, and the
specification says the same. The owner confirmed the points on 2026-12-03.

Points 15 to 17 were changed on 2026-12-01, after the first run of the spike against GitHub
([note](../notes/2026-12-01-migrator-spike-first-run.md)). Points 13 and 16 were changed and points
18 to 21 added on the same day, after three more runs
([note](../notes/2026-12-01-migrator-spike-second-runs.md)).

## Decision

The package:

1. The source of the migrator names its own files with their extension (`./gh.ts`). The parts that
   do not import the core can then be run by Node.js as they are, which is how the spike is run
   without a build. The scripts of the repository do the same.

The adapter (spec 7):

2. The adapter has three invocations: the version, the status of the session, and a GraphQL query
   with its variables. The specification also allowed REST requests with GET; none is needed yet,
   so none can be started. Whether a set of arguments is one of the three is one function, and the
   adapter asks it before every start.
3. A GraphQL document is made by one function that refuses everything but one named query, and the
   adapter sends only documents that this function made. A variable is text or a whole number that
   is not negative. Text is always sent as text (`-f`), so that nothing in it is read as a file,
   a number, or a truth value.
4. `gh` is started with its prompts and its update notice switched off and without color, and
   three variables are taken out of its environment: the one that makes it write as for a
   terminal, the one that makes it trace its requests, and the one that forces color. Each would
   put something into the output that is not the answer.
5. What `gh auth status` prints is never passed on, in a message or anywhere else: it names the
   account and how it signed in.
6. An answer is limited to 64 MB and a request to 60 seconds.

Failures and retries (spec 8.5, 8.6):

7. A request is sent four times at most. After a failure that is expected to pass (a server error,
   a broken connection, a timeout) the pause is one second and doubles. After a rate limit it is
   one minute and doubles.
8. The specification asked to honor what an answer says about when to come back. `gh api` does not
   pass the headers that say it unless it is asked to print them among the output, which the
   migrator does not do. The pause after a rate limit is therefore fixed, as in point 7.
9. A refusal is not retried: a session that is not accepted, missing permission, a query GitHub
   rejects, an answer in an unexpected form.
10. An error beside the data of an answer is fatal, with one exception: an error that belongs to
    one item of a page of items. That item is skipped as one that cannot be read, with what GitHub
    said, also when most of its content came. An issue is not imported as if it were whole.
11. A kind of content, field, or field value that the migrator does not know is passed over. A kind
    it does know, with something missing, is an answer in an unexpected form and stops the
    extraction: it is not taken for an unknown kind.

Completeness (spec 8.3, 8.4):

12. A page holds 25 items, each with the first 50 of its field values, labels, and comments. The
    rest of each is read by a query of its own, 100 at a time, one request after the other.
13. Two counts are checked: the items of the project against what GitHub counts, and the comments
    of each issue against what GitHub counts. A difference fails the extraction and asks for
    another run. The count of the last page read is the one that holds, so a comment added while
    the issue is read does not fail it. Each count comes with the page it belongs to; the query
    that finds the project asks for none.
14. A page whose cursor was seen before, or that says there is more and gives no cursor, ends the
    extraction. It is not followed.

The spike:

15. Its report holds the names of the fields and options of the project as they are, because the
    mapping is judged by them. Where a project keeps names of people as options, those are in the
    report. Nothing else in it names anything: no title, text, repository, or address, and no login
    of an author. A test holds it to that. Git ignores a report named `spike-<something>.json` in
    the repository root.
16. Unless told not to, it asks for the first byte of at most two uploads of each form, without
    credentials, and follows a redirect only to a host of GitHub or of its storage. An address of a
    file of a repository, or of an image that GitHub passes on from elsewhere, is counted and never
    asked for. Of the signed addresses in a text as GitHub renders it, it asks for two different
    images.
17. It asks GitHub about its schema one type in a request. GitHub refuses a query that uses a field
    of its introspection more than twice.

Added after the second runs against GitHub:

18. The extraction asks for the items in both states, archived and not. Left to itself GitHub lists
    and counts only those that are not archived, so a query without the argument reads a project
    without its archive and its own check still holds. The fake GitHub of the tests does the same.
19. The spike asks for the history of a sample of the issues: the archived ones first, at most a
    third of the sample, then the others spread evenly over the project.
20. The spike sends the two queries of the migrator that a project seldom needs, for more than 50
    field values of an item and more than 50 labels of an issue, once each, from a place that
    GitHub named. A query that GitHub has never answered is not counted as working.

What the runs showed, for the phases to come. These are proposals, not built:

21. Attachments (M3): `download` is built for what answers without credentials, which covers the
    uploads of public repositories. A redirect is followed to two hosts of storage and to no
    other, and the name of a file without one comes from the type of the answer. No way to the
    uploads of a private repository is built: none was seen to work, because no run had a private
    repository, and such an upload is reported as a failed download. History (M4): the
    time of a change of status becomes `completed_at` only when the change went to the name that
    the status of the item has today; an event holds names as they were, and options are renamed
    and removed.

## Alternatives considered

- **Printing the headers with `gh api --include`** and reading the time to come back from them
  (point 8). The answer would then be a status line, headers, and a body in one stream, read by
  the migrator's own parser of HTTP. More code that reads untrusted input, for a case that a
  migration of a few hundred requests does not reach.
- **Reading several issues at once** (point 12). Faster for a project with long threads. The
  specification asks to start conservatively, and one request at a time cannot run into the limit
  on concurrent requests at all.
- **Importing an item whose error concerns only a part** (point 10), for example one comment
  without its author. The migrator cannot tell a harmless part from a missing comment, and the
  specification makes comments required.
- **Counting only items** (point 13). A thread that GitHub cut short would then be imported as
  complete, which is the one thing section 24.3 rules out.

## Consequences

- A rate limit costs at least a minute, also when GitHub would have answered sooner.
- A project with many issues of more than 50 comments is read slowly, one request per 100
  comments.
- An item with a transient error in one corner of it is reported as skipped. Another run usually
  brings it.
- When something needs a REST request, the list of invocations grows by one, with its tests.
