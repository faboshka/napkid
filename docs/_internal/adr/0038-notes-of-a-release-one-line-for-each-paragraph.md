# 0038. The notes of a release have one line for each paragraph

Status: Accepted

Date: 2026-12-08

## Context

The release workflow hands `docs/releases/<version>.md` to GitHub as the text of the draft
([ci.md](../../dev/ci.md#release)). The notes of 1.0.0 were written like every other document,
with prose wrapped at about 100 columns. In the draft of 2026-12-08 every one of those line ends
was a line break on the page: a sentence stopped in the middle of the line and went on in the
next. The owner asked why, and quoted a few such lines.

GitHub shows a file of the repository with the lines of a paragraph joined, and what somebody
writes into an issue, a pull request, or a discussion with every line break kept. Its
[page on formatting](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#line-breaks)
says so, read on 2026-12-08. It does not name the text of a release; the draft showed that a
release is shown as a comment is. So the same file reads well in the repository and badly in the
release, and nothing on the development machine shows the second.

For 1.0.0 the owner put a copy into the draft by hand in which each paragraph and each item of a
list is one line, with the same words in the same order, and published the release with it. The
owner agreed the same day to what follows, for the pull request after the release.

## Decision

1. The notes of a release are written with one line for each paragraph and each item of a list.
   Everything else about them is as it was: what they say (spec 16.3), ASCII only, one file for
   each version.
2. A step of `pnpm check:docs`, and so of `pnpm check` and of the `static` job of `ci`, reads
   every file of `docs/releases/` and fails on a line that goes on with the paragraph, the item,
   or the quote of the line before it. It is `pnpm check:docs:releases`, with its rules in
   `scripts/release-notes.ts`.
3. A line break that is meant is written with a backslash at the end of the line, which is a line
   break in a file and in a release alike. The check does not report the line after it.
4. `docs/releases/1.0.0.md` is written that way, from the copy that went into the draft.
5. The workflow does not change: it hands over the file as it is.
6. Spec 20.3 says this, and the conventions in
   [development.md](../../dev/development.md#conventions) name the exception to the 100 columns.

## Alternatives considered

- The workflow joins the lines when it makes the draft. Knowing where a paragraph of Markdown ends
  is a general problem, the code would run in the one job that may write to the repository, and a
  mistake in it would show on the day of a release and not before. The text of the release would
  also be no file of the repository any more.
- The draft is corrected by hand at every release, as it was for 1.0.0. It is a step that is
  forgotten once, and the text of the release then differs from the file.
- A line break tag or two spaces at the end of a line, the other two ways GitHub's page names for
  a line break that is meant. Two spaces are not seen in a review and are removed by many editors.
  The check knows the backslash only.
- A formatter for Markdown that would take the wrapping out. No tool formats the documents
  ([ADR 0001](0001-lint-and-format-with-biome.md)), and one for a single folder would be more
  machinery than the check.
- Whether GitHub can be told to show a release with the lines joined was not looked into.

## Consequences

- The notes are the one kind of document with lines of any length. An editor has to wrap them on
  the screen, and a change of one word shows the whole paragraph in a diff.
- In the repository the notes read as before: GitHub joins the lines of a file, and one line has
  nothing to join.
- The check knows the Markdown that the documents here use. Three things it does not know, and
  reports where their lines follow one another: a code block made by indentation, a table whose
  rows do not begin with a pipe, and text between the tags of a block of HTML. A fence, a pipe, or
  an empty line makes each of them pass.
- Notes that are written out of habit, wrapped, now fail `pnpm check` with the file and the line.
  The `version` job of `package` already fails while the notes of the version are missing
  ([ci.md](../../dev/ci.md#package)).
- What a release shows of the notes otherwise is still seen in the draft only: a link, a table, a
  heading. Reading the draft before it is published stays a step of a release.
