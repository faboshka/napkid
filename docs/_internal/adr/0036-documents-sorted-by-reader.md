# 0036. The documents are sorted by reader

Status: Accepted

Date: 2026-12-08

## Context

[Spec section 20.2](../spec.md#202-docs) put every document directly under `docs/`: the two
specifications, the progress file, and the pages on architecture, development, testing, CI, and
dependencies, beside the folders `adr/`, `notes/`, `user/`, and `releases/`.

Before the first release the owner asked, on 2026-12-07, which of the documents are for users,
which for developers, and which are the notes and records of the work. Counted that day, in lines:
a tenth is for users, a tenth is the reference for developers, more than a quarter is the two
specifications, more than a third is decision records and notes, and the rest is the progress
file and the rules for the assistant. Nothing in the layout showed which is which. Forty-three
documents named the owner: the progress file, the specifications, more than half of the records
and notes, the rules for the assistant, and five pages for developers, in seven sentences. No
page for users did.

On 2026-12-08 the owner asked for a clear separation, and for the owner to be named in the
internal records only.

## Decision

1. `docs/_internal/` holds the papers of the project: `spec.md`, `github-migrator-spec.md`,
   `progress.md`, `adr/`, and `notes/`. The two specifications lie directly in it and not in a
   folder of their own, so that the 292 links among these documents stay as they are.
2. `docs/dev/` holds the pages for work on the code: `architecture.md`, `development.md`,
   `testing.md`, `ci.md`, and `dependencies.md`.
3. `docs/` itself keeps the index, `workspace-format.md`, `user/`, and `releases/`. The format of
   a workspace is read by users who write tools and by developers alike. Two workflows read
   `releases/` by its path. `SECURITY.md` lies in the root of the repository, beside the README.
   GitHub finds a security policy in the root, in `docs/`, or in `.github/`, and shows it on the
   front page of the repository too, where it reads the links of the file from the root wherever
   the file lies. Only in the root does a link lead to the same place from both.
4. The README of the migrator stays beside its code, where GitHub shows it for that folder.
5. The specifications stay the source of truth. The pages under `dev/`, `SECURITY.md`, and
   `workspace-format.md` go on linking to the section that sets a rule. The folder sorts by whom a
   document was written for, not by whether a reader ever needs it.
6. No document outside `docs/_internal/` names the owner. Where a page needs a role, it says "the
   maintainer", as `SECURITY.md` did already; where it told of a decision and its day, it now
   points to the record. Seven sentences of the pages for developers and of the README of the
   migrator were reworded, and one comment in the code.
7. `CLAUDE.md` and the skill for the README are instructions to the assistant and keep their
   words. The paths in them follow the move.
8. A decision record, a note, and the progress file are records of their time: a path that one of
   them names in its text is left as it was written. Their links are another matter, because a
   link is a way to a file and not a statement about the past: the links that the move broke were
   corrected, in three accepted records (0005, 0026, 0035), in two notes, and in the progress
   file. `docs/_internal/README.md` says where the documents were before.
9. Spec 20.2, 20.3, and 20.4 say all of this.

## Alternatives considered

- `.internal` as the name: the check for ASCII takes its files from a pattern that does not go
  into a folder whose name begins with a dot, so most of the documents would have left that check
  without a word. This was tried. The link checker of
  [ADR 0037](0037-links-and-named-paths-are-checked.md) leaves such folders out as well unless it
  is told otherwise.
- `SECURITY.md` under `docs/`, where it lay since 2026-12-05: this change was first built that
  way. On the front page of the repository its four links then led nowhere, which the owner saw
  on the pull request. The check of the links cannot see that: it reads a link from the file.
- A folder `specs/` inside it: 92 links would change, 47 of them in accepted records and dated
  notes, for a folder of two files.
- The specifications under `dev/`: they name the owner 28 times, inside their rules, and would
  have to be reworded right before a release. They also say what is to be built, where the pages
  of `dev/` say what exists.
- The pages for developers left directly under `docs/`: they would be whatever is loose there,
  between the security policy and the format of a workspace.
- The paths in the text of the records rewritten too: an accepted record is not edited, and the
  progress file alone names such paths several hundred times.
- The progress file and the notes taken out of the repository: pages and records link to them, and
  they are how a stretch of work is picked up again.

## Consequences

- A path in the text of an older record may lead nowhere. The table in
  [the README of the folder](../README.md#where-the-documents-were-before) says where to look.
- A link from outside the repository to a document that moved is broken: GitHub does not send a
  reader on from the old path. The repository is public since 2026-12-05, and nothing is known to
  link to these documents. The notes of the release link to `user/`, which did not move.
- The pages of `dev/` lead into `docs/_internal/` 74 times. A developer reads the page, and follows
  the link when the rule behind something matters.
- Whoever writes a page for users or for developers has to keep the owner out of it, and nothing
  checks that. The rule is in spec 20.3.
- The security policy is the one document for readers that is not under `docs/`. The index of
  `docs/` links to it.
- `CLAUDE.md` names the specifications, the progress file, the records, the notes, and three pages
  of `dev/` by their new paths.
