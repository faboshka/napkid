# The repository, read for the GitHub migrator (2026-11-30)

The owner's draft of the migrator's specification asked for the repository to be inspected before
anything is built (its Phase 0). This is what was found. The decisions that followed are in
[ADR 0027](../adr/0027-github-migrator-in-the-repository.md), and the specification as revised is
[github-migrator-spec.md](../github-migrator-spec.md). Nothing here was run against GitHub.

## What a generator can reuse

| Need | What exists | Usable |
|---|---|---|
| A core without Electron | `packages/core` imports only Node.js built-in modules, `yaml`, `zod`, and the contracts. Its clock, random IDs, and filesystem are given to it (`Environment`, `FileSystem`). | As it is |
| A new workspace | `createWorkspace(fs, environment, { name })` writes `.napkid/` with the default configuration, `config.yaml` last. It takes a name and nothing else, and does not create the root directory. | For an empty workspace only |
| An issue with given times | `session.createIssue` takes title, status, priority, due date, tags, description. It sets `created_at`, `updated_at`, and `completed_at` from the clock, chooses the ID, and puts the issue at the top of its column. | No |
| The same, inside the core | `renderNewIssue` and `editIssueFile` (`issues/issue-file.ts`) take every field and every time, and add an update with a given ID and time. They read their result back (W3, W4). They are not exported. | Yes, from inside the core |
| Extra frontmatter keys | Kept byte for byte through every edit; proven by the fixture `valid--unknown-keys-and-comments.md` and `issue-file.test.ts`. No function writes one. | Reading yes; writing needs a small addition |
| An author on an update | No such notion anywhere. An unknown attribute on `napkid:update:start` is kept (`session-updates.test.ts`). No function writes one. | The same |
| An update ID of the caller | Any text without a double quote, unique in the file (spec 6.7). The session writes a random ID. | Yes, from inside the core |
| The edit time of a comment | `edited_at` is a native attribute; the heading then says "(edited)". | Yes |
| Ranks | `spreadRanks(count)` gives evenly spread ranks in order (`issues/rank.ts`). Not exported. | Yes, from inside the core |
| IDs | `next_id` in `.napkid/state.json`. On open it becomes the larger of itself and one more than the highest ID found in the root, the archive, the trash, and the history. | As it is |
| A first revision | `renderRevisionMetadata` (`history/revisions.ts`). A file without history is valid: before its first change the app records it as found, source `external`, event `issue_created` (spec 9.3). | Yes, from inside the core |
| Attachments | `session.importAttachment(id, { name, data })` for an active issue. `attachmentFileName` makes a name safe and unique, `attachmentReference` writes the Markdown path; neither is exported. | The two functions, once exported |
| Archived issues | `session.archiveIssue` moves the file to `.napkid/archive/` and the attachments to `.napkid/archive/attachments/<id>/`, and sets `archived_at` from the clock. Nothing creates an issue in the archive directly. | No |
| Configuration | The schema and its validation are in the contracts (`workspace.ts`). `renderDefaultConfig(name)` writes the default one. | The schema as it is; the writer for any configuration is a small step |
| Validation of a whole workspace | There is no validator. Opening is the validation: `session.problems()`, the warnings of `listActive()`, `listStored("archive")`, `listRevisions(id)`. Opening writes the lock and may complete `state.json`. | As it is |
| Path safety | The filesystem adapter refuses traversal, symbolic links, device names of Windows, and trailing dots and spaces, and creates files exclusively (`createExclusive`). | As it is |

## Why the session cannot do it

The obvious way, creating each issue through the session with the clock set to GitHub's times,
writes a wrong history. Every change through the session writes a revision that is a full copy of
the file and carries the clock's time. An issue created with the clock at its GitHub creation time
would have a first revision that shows today's title, description, and status under a date of years
ago, and `completed_at` would be that date too. The draft forbids exactly this (its 2.6).

With the clock at the real time, the session cannot set `created_at`, cannot keep GitHub's
`updated_at`, cannot write a comment's own time or ID, and cannot write a key or an attribute it
does not know.

So the core gets one function that writes a complete workspace into an empty directory from a
description of it, built from the internal functions of the table. It is specified in section 5.5
of the migrator's specification.

## Required and optional

Required for the baseline:

- that function, with the two small additions it needs: extra frontmatter keys on a new issue, and
  extra attributes and `edited_at` on an added update;
- the export of `attachmentFileName` and `attachmentReference`;
- a way to write `config.yaml` for a configuration that is not the default one.

Not required, and not planned:

- any change to the format of a workspace or to the app;
- an author shown in the app;
- a second kind of history for imported events: the Activity view reads revision metadata only,
  and a revision is a full snapshot;
- a validator apart from opening.

## What the format asks of imported data

| GitHub | napkid | Consequence |
|---|---|---|
| Option names of any length, with emoji | Option ID `^[a-z0-9][a-z0-9-]{0,31}$`; name one line of at most 40 characters | IDs are made from names; long names are shortened and reported |
| Named option colors | `#RRGGBB` only | A fixed table |
| Any set of options | At least one active status; the default status is active | The mapping must end in such a configuration |
| A project title of any length | A workspace name of at most 100 characters | Shortened and reported |
| Titles up to 256 characters | 200 characters; longer is a warning on the board | Shortened; the full title kept in the `github` mapping |
| Labels | Tags of 1 to 50 characters, no comma, no line break; compared exactly | Kept as they are; the rare label that breaks a rule is adjusted and reported |
| Times with a `Z` | `YYYY-MM-DDTHH:MM:SSZ`; an offset is invalid | As they come |
| A completed status | Expects `completed_at`, warns without it | The true time when GitHub gives it, else the time of the migration, reported |
| Bodies with CRLF, with a code fence that is never closed, or with a line like a marker | A save refuses an open fence and a marker line outside a fence (W4) | A small text pass, each change reported |
| `<img>`, `<details>`, and other HTML | Shown as text | A limit; an `<img>` of a downloaded attachment becomes a Markdown image |
| Remote images | Not fetched; the alternative text and the address are shown | Download, or accept it |

## What the tooling does with a new package

- `scripts/typecheck.ts` finds `apps/*/tsconfig*.json` by itself. Biome checks every file.
- `vitest.config.ts` lists its projects one by one. A package that is not listed has tests that
  never run, and nothing says so.
- Coverage is measured for `packages/*/src` and `apps/desktop/src` only.
- `scripts/dependency-rules.ts` checks the areas it lists. Code elsewhere is not checked.
- `scripts/third-party-notices.ts` asks pnpm for the production licenses of the whole workspace and
  writes them into the notices of the app.
- The `package` workflow expects exactly nine release files and fails on a tenth. Only the `draft`
  job of `release` may write, and it reads the version of the app.
- The docs check accepts ASCII only. The draft held arrows, dashes, and box-drawing characters.
- The core's `exports` point at TypeScript source with imports that carry no extension. Node.js
  cannot run that; Vitest and the app's bundler can. vite is already in the lockfile.

## What cannot be checked from here

- The development machine has no `gh`. Whether the items of a project include archived ones,
  whether GitHub gives a time of archiving, which status transitions the timeline of an issue
  shows and for which project, and how private attachments can be fetched are questions for a
  spike that the owner runs (M1).
- Nothing was built or run on Windows.
