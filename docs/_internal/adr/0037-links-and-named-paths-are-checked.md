# 0037. Links and named paths are checked

Status: Accepted

Date: 2026-12-08

## Context

The documents hold 640 links from one to another, 313 of them to a heading. Beside the links, the
files of the repository that are no record name a path under `docs/` in plain text 87 times: a
comment that points to a note, a message that names a page. Nothing checked either.
[ADR 0036](0036-documents-sorted-by-reader.md) moved most of the documents, which broke 136 links
and 58 named paths at once.

The owner asked, on 2026-12-08, for a linter of the links, lychee or the like: fine if it runs on
GitHub only, better if it runs on the development machine too. Before the decision lychee 0.24.2
was tried on the documents as they were and on copies with breaks put into them:

- It found the same 640 links as a throwaway script of our own, all of them sound, in 14 ms.
- It caught a missing file, a missing folder, a renamed file, a wrong heading in another file and
  in the same one, a reworded heading, the icon and both pictures of the README, and a link written
  by reference. It left a link inside a code block alone.
- It names a heading as GitHub does, in fifteen shapes that were tried: full stops dropped, three
  hyphens in a row, code in a heading, a second heading of the same name.
- On a copy with the move made and no link corrected it reported 136 broken links in 18 files, by
  file, line, and column. The throwaway script counted 136 as well.
- It does not read a path that is no link, in a comment or in a sentence.
- It took a file name in the wrong case for right, on the file system of a Mac.

## Decision

1. lychee follows every link of `README.md`, `SECURITY.md`, `CLAUDE.md`, the README of the
   migrator, the skills under `.claude/`, and `docs/`: the file is there, and so is the heading.
   The script is `pnpm check:links`, and its settings are in `lychee.toml`.
2. Links to the network are not followed. The check needs no network and does not fail because
   another site does, and the notes of a release link to a tag that is not there until the release
   is.
3. lychee is a program of its own and no package, so `pnpm check:links` is not a step of
   `pnpm check`, which needs nothing beyond the package manager. Where lychee is not installed the
   script fails and says so; it does not pass by doing nothing.
4. On GitHub the `static` job of `ci` runs it, with lychee downloaded at a pinned version and
   verified against a pinned checksum, as gitleaks is. `required` needs that job, so a broken link
   blocks a merge.
5. A second check, of our own, is a step of `pnpm check:docs` and so of `pnpm check`: every path
   under `docs/` that a file of the repository names in plain text is there, letter for letter.
   It reads code, tests, scripts, workflows, configuration, `CLAUDE.md`, the skills, and the
   documents. It does not read the records, which name a file by the path it had (ADR 0036), nor
   build output and test data. A decision record may be named by its number alone, as comments do.
6. Spec 19.2, 19.3, and 20.3 say all of this.

## Alternatives considered

- A script of our own for the links too. The throwaway one agreed with lychee in every count, and
  it would run inside `pnpm check` with nothing to install. But reading Markdown for its links and
  naming a heading as GitHub does is a general problem that a maintained tool solves better than
  a small implementation (spec 17), and the owner preferred the tool.
- lychee through its action for GitHub: the settings of the repository allow GitHub's own actions
  and one more, so the list would have to grow. A download with a checksum is what the secret scan
  does already.
- Following the links to the network as well: there are thirteen of them, three of which lead to
  the tag of the coming release. If the documents come to hold more of them, a job on a schedule
  that blocks nothing is the place.
- lychee as a step of `pnpm check`: the gate would fail on every machine without it, and in the
  Windows and macOS jobs.
- A package that checks links, installed with the others: several exist, each with dozens of
  packages behind it for one check. None was tried.

## Consequences

- On the development machine `pnpm check:links` needs lychee installed. Without it a broken link
  shows only on GitHub.
- A file name in the wrong case passes on a Mac and on Windows. The job on Linux is where it is
  expected to fail, which was not tried. The check of named paths compares letter for letter on
  every system.
- A heading in capital letters where GitHub writes small ones passes lychee.
- lychee reads a link from the file that holds it. Where GitHub shows a file in another place and
  reads its links from there, as it does with a security policy on the front page of a
  repository, a link passes here and leads nowhere there. The policy lies in the root for that
  reason (ADR 0036).
- The version of lychee and its checksum stand in `ci.yml` and are brought up to date by hand,
  as those of gitleaks are.
- A test or a comment that needs a made-up path under `docs/` puts it together from its parts, or
  names a real one: the check of named paths reads tests and comments too.
- A change that moves or renames a document, or rewords a heading that is linked to, now fails
  until the links follow.
