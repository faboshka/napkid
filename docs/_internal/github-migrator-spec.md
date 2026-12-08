# napkid GitHub migrator: V1 specification

| | |
|---|---|
| Status | Working specification, revised after the codebase review of 2026-11-30 |
| Version | 1.1 (1.0 was the owner's draft; [Appendix A](#appendix-a-changes-from-the-draft) lists every change) |
| Program | napkid migrator, a standalone command-line program |
| Command | `napkid-migrate` |
| Package | `@napkid/migrator` in `apps/migrator` |
| Language and runtime | Strict TypeScript on the Node.js line the repository pins |
| Source | GitHub Projects V2 on github.com |
| Destination | A new napkid workspace |
| Direction | GitHub to napkid, one way |

## Contents

- [0. About this document](#0-about-this-document)
- [1. Purpose](#1-purpose)
- [2. Core principles](#2-core-principles)
- [3. What the migrator builds on](#3-what-the-migrator-builds-on)
- [4. Scope](#4-scope)
- [5. Architecture](#5-architecture)
- [6. Command-line interface](#6-command-line-interface)
- [7. GitHub CLI integration](#7-github-cli-integration)
- [8. Extraction and pagination](#8-extraction-and-pagination)
- [9. Supported GitHub item types](#9-supported-github-item-types)
- [10. Field mapping](#10-field-mapping)
- [11. Optional mapping configuration](#11-optional-mapping-configuration)
- [12. Status migration](#12-status-migration)
- [13. Priority migration](#13-priority-migration)
- [14. Due dates and tags](#14-due-dates-and-tags)
- [15. Issue identity](#15-issue-identity)
- [16. Issue descriptions](#16-issue-descriptions)
- [17. Comments as updates](#17-comments-as-updates)
- [18. Historical activity](#18-historical-activity)
- [19. Archive and lifecycle](#19-archive-and-lifecycle)
- [20. Attachment policies](#20-attachment-policies)
- [21. Migration pipeline](#21-migration-pipeline)
- [22. Filesystem safety](#22-filesystem-safety)
- [23. Workspace validation](#23-workspace-validation)
- [24. Error handling](#24-error-handling)
- [25. Progress output](#25-progress-output)
- [26. Migration report](#26-migration-report)
- [27. Logging and temporary data](#27-logging-and-temporary-data)
- [28. Security](#28-security)
- [29. Cross-platform support](#29-cross-platform-support)
- [30. Distribution](#30-distribution)
- [31. Testing strategy](#31-testing-strategy)
- [32. Development phases](#32-development-phases)
- [33. Required acceptance scenarios](#33-required-acceptance-scenarios)
- [34. Documentation](#34-documentation)
- [35. Deferred features](#35-deferred-features)
- [36. Definition of done](#36-definition-of-done)
- [37. Architectural summary](#37-architectural-summary)
- [Appendix A. Changes from the draft](#appendix-a-changes-from-the-draft)
- [Appendix B. Open questions for the owner](#appendix-b-open-questions-for-the-owner)

---

## 0. About this document

This is the specification of the migrator in `apps/migrator`. [spec.md](spec.md) stays the
specification of napkid: of the app, of the core, and of the format of a workspace.

1. The invariants of [spec.md section 3](spec.md#3-invariants) and the on-disk format of spec.md
   sections 5 to 9 win over everything here. The migrator writes that format; it does not define it.
2. Where this document and the code of the core disagree about the format, the code is right and
   this document is corrected.
3. This document changes the way spec.md does (its section 0.3): by an explicit edit, in the same
   change as the code, backed by a decision record where it is a decision.

MUST, SHOULD, and MAY mean what they mean in spec.md section 0.2. The phases of this work are named
M0 to M5 ([section 32](#32-development-phases)), to keep them apart from the phases of spec.md.
"The draft" is version 1.0 of this document.

---

## 1. Purpose

A standalone command-line program that migrates an existing GitHub Project into a new, fully
working napkid workspace.

It reads the configuration of the project, its issues, their comments, and the relevant metadata,
and writes them in napkid's workspace format.

Where practical it also brings over:

- the historical activity of an issue that GitHub still has,
- the status transitions of the project,
- attachments referenced in descriptions and comments.

These additions MUST NOT bring disproportionate complexity. A correct migration of the current
state, with comments as napkid updates, is enough for the first release.

---

## 2. Core principles

### 2.1 One-way migration

The direction is GitHub Project to napkid workspace, only. The migrator MUST never modify the
source project or its issues.

### 2.2 One project per workspace

Each run creates exactly one workspace from one project. Projects are not merged.

### 2.3 New workspaces only

The destination directory MUST NOT exist. That rules out an existing workspace, an empty directory,
a directory with content, a file at that path, and a symbolic link at that path. V1 has no
overwrite and no force option.

### 2.4 An ordinary workspace

The result behaves like any napkid workspace. The app does not need the migrator to open or manage
it, and nothing in it needs a connection to GitHub.

### 2.5 Simplicity over completeness

The current state is mandatory. Historical activity and attachment downloads are best effort.
napkid's architecture is not redesigned for the migrator.

### 2.6 No fabricated history

The migrator MUST never invent an earlier state of an issue, a time, or a status transition that
the source does not establish. Missing history is acceptable; misrepresented history is not.

This rules out one tempting shortcut: creating the issues through the core with its clock set back
to GitHub's times. Every revision the core wrote that way would be a full copy of the issue as it
is today, dated in the past.

---

## 3. What the migrator builds on

The codebase review that the draft asked for is done:
[notes/2026-11-30-migrator-codebase-review.md](notes/2026-11-30-migrator-codebase-review.md). The
code is the reference for the format; where an example in this document differs from what the core
writes, the core is right.

| Subject | Where it is |
|---|---|
| Workspace configuration: schema, validation, defaults | `packages/contracts/src/workspace.ts` |
| Rules for option IDs, tags, timestamps, ranks | `packages/contracts/src/fields.ts` |
| Issue file: reading, editing in place, writing a new one | `packages/core/src/issues/issue-file.ts` |
| Frontmatter | `packages/core/src/issues/frontmatter.ts` |
| Body, markers, updates, code fences | `packages/core/src/markdown/body.ts` |
| Ranks | `packages/core/src/issues/rank.ts` |
| Attachment names and references | `packages/core/src/issues/attachment-names.ts` |
| Revisions | `packages/core/src/history/revisions.ts` |
| Paths inside a workspace, `state.json` | `packages/core/src/workspace/paths.ts`, `state.ts` |
| Creating and opening a workspace, the session | `packages/core/src/workspace/workspace.ts`, `session.ts` |
| Filesystem adapter with its path rules | `packages/core/src/persistence/node-file-system.ts` |
| The format, for people | [workspace-format.md](../workspace-format.md) |

Existing functions are reused wherever they fit. Nothing unrelated is refactored.

---

## 4. Scope

### 4.1 Mandatory in V1

- User-owned and organization-owned GitHub Projects V2.
- Public repositories and the private ones the user can read.
- Projects with issues from several repositories.
- Project name; status definitions; priority definitions where present.
- Current status and priority of each issue.
- Titles and descriptions.
- Labels as napkid tags.
- A mapped date field as the due date.
- Comments as napkid updates, with their original times and authors.
- Original times of the issue, where GitHub has them.
- Draft issues of the project.
- Archived project items.
- GitHub source identifiers and URLs.
- Automatic field discovery, and an optional explicit mapping.
- Generation and validation of the workspace.
- A dry run.
- Migration reports.

### 4.2 Best effort

Built where reasonably practical; none of it may hold back the baseline:

- downloading recognized GitHub attachments and rewriting their references,
- historical status transitions and other historical activity,
- the edit time of a comment.

### 4.3 Excluded from V1

GitHub Projects Classic; GitHub Enterprise Server; pull requests; assignees; the order of cards;
values of custom fields that are not mapped; project views; automation rules and workflows;
iterations and sprints; milestones; relationships between issues; reactions; subscriptions;
permissions; items that were removed or deleted and can no longer be read; complete earlier
snapshots of an issue; importing into an existing workspace; updating an earlier migration;
incremental or two-way synchronization; several projects in one workspace; a graphical interface;
showing imported GitHub activity inside the app.

---

## 5. Architecture

### 5.1 Technology

| Responsibility | Technology |
|---|---|
| Language | Strict TypeScript, the repository's base configuration |
| Runtime | Node.js, the line the repository pins (24). Under an older one the program says what it needs and ends ([30.3](#303-what-is-distributed)) |
| Package management | The existing pnpm workspace |
| Arguments | `parseArgs` of `node:util` |
| Starting `gh` | `node:child_process`, without a shell |
| GitHub API | The `gh` CLI, installed by the user |
| Authentication | The user's existing `gh` session |
| Validation of what `gh` returns and of the mapping file | Zod, the version the repository has |
| YAML | `yaml`, the version the repository has |
| Writing the workspace | `@napkid/core` |
| Attachment downloads | The built-in `fetch` of Node.js |
| Bundle | vite, which the repository already has |
| Tests, lint, format | Vitest and Biome, as everywhere in the repository |
| Logging | The console |
| Database, graphical interface | None |

Built-in modules and what the repository already depends on come first. The migrator's production
dependencies are `@napkid/core`, `@napkid/contracts`, `zod`, and `yaml`. Anything more needs the
owner's word (CLAUDE.md), in particular: Octokit, a GraphQL client, Commander, Inquirer, Axios, a
dependency-injection container, a logging framework, a database.

### 5.2 Placement

```text
apps/
  desktop/
  migrator/
    src/
      cli.ts
      github/        the gh adapter, project, items, comments, history, attachments
      mapping/       mapping file, fields, statuses, priorities, issues
      migration/     preflight, extract, normalize, text, generate, validate
      reporting/     report, format
    spike/           the script of M1 that the owner runs against a real project
    package.json
    tsconfig.json
    README.md
packages/
  core/
  contracts/
```

A guideline, like the layout in spec.md 4.5: a file exists when it has content. Tests stand beside
the code they test, as `*.test.ts`. The source names its own files with their extension, so that
what does not import the core runs under Node.js without a build.

### 5.3 Dependency direction

```mermaid
flowchart TD
  migrator["apps/migrator"] --> core["packages/core"]
  migrator --> contracts["packages/contracts"]
  desktop["apps/desktop"] --> core
  desktop --> contracts
  core --> contracts
```

Forbidden: desktop, core, and contracts importing the migrator; anything specific to GitHub in the
core or the contracts. The architecture test of the repository (`scripts/dependency-rules.ts`)
enforces this (spec.md 4.3).

### 5.4 Offline isolation

The app keeps its offline guarantee (INV-11). The migrator is a separate program, and the only
code in the repository that may start another program or open a connection. The architecture test
and the linter keep the modules and functions for both out of the app, the core, and the contracts
(spec.md 14.1). Nothing of the migrator is part of the app's bundle.

### 5.5 Changes to the core

One addition, independent of where the issues come from:

- `populateWorkspace(fs, environment, { config, issues })` turns an empty directory into a complete
  workspace: the issue files with the times, updates, and extra frontmatter keys they are given,
  ranks, the first revision of each issue, attachments, archived issues in the archive, `state.json`,
  and `config.yaml` last. It is built from the functions the core already uses for these files and
  reads every file back before it writes it (W3, W4 of spec.md 6.6).
- `attachmentFileName` and `attachmentReference` are exported, so that a caller can name a file and
  refer to it the way the core does.

Nothing else changes: no change to the format of a workspace, none to the app, no generic migration
framework, no plugin system. The decision record for the addition is
[ADR 0029](adr/0029-a-workspace-written-in-one-go.md).

The function refuses, before it writes anything, whatever would not open cleanly: a text that
napkid cannot store, and everything the board would warn about. It does not remove what it wrote
when it fails later; that is the migrator's part ([22.3](#223-a-failed-migration)).

---

## 6. Command-line interface

### 6.1 Basic use

```bash
napkid-migrate github \
  --project https://github.com/users/USERNAME/projects/3 \
  --output ./my-workspace
```

A project of an organization:

```bash
napkid-migrate github \
  --project https://github.com/orgs/ORG/projects/12 \
  --output ./my-workspace
```

### 6.2 Complete example

```bash
napkid-migrate github \
  --gh /opt/homebrew/bin/gh \
  --project https://github.com/orgs/ORG/projects/12 \
  --output ./my-workspace \
  --config ./mapping.yaml \
  --attachments download \
  --verbose
```

In Windows PowerShell:

```powershell
napkid-migrate github `
  --gh "C:\Program Files\GitHub CLI\gh.exe" `
  --project "https://github.com/orgs/ORG/projects/12" `
  --output "C:\Workspaces\my-workspace"
```

### 6.3 Arguments

| Argument | Required | Default |
|---|---|---|
| `--project` | Yes | None |
| `--output` | Yes | None |
| `--gh` | No | `gh` from `PATH` |
| `--config` | No | Automatic discovery of the fields |
| `--attachments` | No | `download` |
| `--dry-run` | No | false |
| `--verbose` | No | false |
| `--help` | No | false |
| `--version` | No | false |

`--attachments` takes `download`, `links-only`, or `skip` ([20](#20-attachment-policies)).

### 6.4 Naming the project

A full URL of a GitHub Project V2:

```text
https://github.com/users/USERNAME/projects/NUMBER
https://github.com/orgs/ORGANIZATION/projects/NUMBER
```

The URL of a view of a project MAY be reduced to the URL of the project. Taken from it: the kind of
owner, the login of the owner, the number of the project. Anything else is refused. A URL is never
read as an API endpoint. github.com is the only host in V1.

### 6.5 The output directory

`--output` names the directory to create.

- It MUST NOT exist. Its parent MUST exist and be writable. A chain of missing parents is not
  created in V1.
- This is checked before any expensive request to GitHub.
- The directory is created only when the workspace is about to be written, and created exclusively
  ([22.1](#221-claiming-the-destination)): if anything appeared at the path in the meantime, the
  migration fails and touches nothing.

### 6.6 Dry run

A dry run validates the arguments, finds `gh`, checks the authentication, reads the project and its
fields and items, evaluates the mappings, names what is incompatible or unsupported, and shows
what would be migrated.

It MUST NOT create the destination. It need not download attachments or read optional history to
the end. It says which of its counts are estimates and which were read in full.

As built: a dry run downloads nothing, and it reads the changes of status as a migration does
([18.8](#188-how-the-changes-are-read)), so that what it says of the times of completion is what a
migration would say.

### 6.7 No questions

The program can be scripted and never prompts. When something essential is ambiguous it explains
the ambiguity, names the fields or options concerned, says how to settle it in a mapping file, and
ends without creating anything.

---

## 7. GitHub CLI integration

### 7.1 A prerequisite

`gh` is installed by the user. The migrator neither installs nor bundles it. With `--gh` that
executable is used; without it, `gh` from `PATH`.

The executable is started directly, never through a shell. A `.cmd` or `.bat` file cannot be
started that way on Windows and is refused with a message that asks for the path of `gh.exe`.

### 7.2 Preflight

The equivalent of:

```bash
gh --version
gh auth status --hostname github.com
```

and a read of the project itself: being signed in does not mean that the project, or every
repository it refers to, can be read.

### 7.3 Authentication

- The existing `gh` session is used. There is no OAuth flow of the migrator's own.
- Credentials are never stored, never printed, and no further permission is requested
  automatically.
- When permissions are missing, the message says what to do. Reading a project may need the
  `read:project` scope or the equivalent of the user's way of signing in. Private repositories need
  access to the repository.

### 7.4 Starting gh

With the subprocess functions of Node.js and an array of arguments. For example:

```typescript
import { execFile } from "node:child_process"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

const result = await execFileAsync(
  ghPath,
  ["project", "view", projectNumber.toString(), "--owner", owner, "--format", "json"],
  { timeout: 30_000 },
)
```

`spawn` MAY be used instead for large answers. No command is ever put together as text for a
shell. `gh` is started with its prompts switched off.

Handled: no executable; not an executable; a non-zero exit; authentication errors; timeouts;
cancellation; large answers; invalid JSON; an answer of an unexpected shape.

### 7.5 The boundary

One small adapter stands between the migrator and `gh`. For example:

```typescript
interface GitHubClient {
  checkAvailability(): Promise<void>
  checkAuthentication(): Promise<void>
  getProject(reference: ProjectReference): Promise<GitHubProject>
  getProjectFields(projectId: string): Promise<GitHubProjectField[]>
  getProjectItems(projectId: string): Promise<GitHubProjectItem[]>
  getIssueComments(issueId: string): Promise<GitHubComment[]>
  getIssueHistory(issueId: string): Promise<GitHubHistoryEvent[]>
}
```

The interface follows what the implementation needs. It is not a general GitHub client. What
starts the process is given to the adapter from outside, so that tests replace it.

### 7.6 API access

The high-level commands (`gh project view`, `gh project field-list`, `gh project item-list`) where
they are enough, and `gh api` where more control is needed. `gh project item-list` returns 30 items
unless told otherwise, so it never stands for "the whole project".

GraphQL is preferred for: field definitions and option IDs; the field values of items; telling
archived items apart; issues from several repositories; the status history that is available.
REST where it is simpler or more reliable.

### 7.7 Read-only, by construction

The adapter can start only a fixed list of invocations: the version, the authentication status,
and GraphQL queries. A REST request with GET may join the list when something needs one; none does
yet ([ADR 0028](adr/0028-github-adapter-and-extraction-open-points.md)). The GraphQL documents are
constants in the source, and each is a query. There are no mutations, no edits of issues, no
comments, no changes to project items or repositories. A GraphQL query travels as an HTTP POST; that
permits nothing else.

A test fails when a document is a mutation or an invocation uses another method
([28.5](#285-no-writes-to-github)).

---

## 8. Extraction and pagination

### 8.1 Of the project

ID, name, owner, number, URL, the relevant field definitions with their options, the items.

The items are asked for in both states, archived and not: left to itself GitHub lists and counts
only those that are not archived ([ADR 0028](adr/0028-github-adapter-and-extraction-open-points.md)).

### 8.2 Of each supported item

The ID of the project item; the kind of content; whether it is archived; the current values of the
mapped fields; the identity of the issue behind it, where there is one; title; body; time of
creation; time of the last change; the author, where known; the URL, where there is one; labels;
comments.

### 8.3 Pagination

Every connection that is needed is read to its end, with `pageInfo` and cursors. This holds
separately for project items, field definitions, field values of an item, labels of an issue,
comments of an issue, and optional historical events. Reading the pages of an outer connection does
not read the pages of the connections nested in it. Results are deduplicated by their stable IDs.

### 8.4 Completeness

Where the API gives a total, it is compared with what was read, accounting for supported items,
kinds that are skipped on purpose, items that could not be read, and archived items. An answer
that is cut short without explanation is not accepted.

### 8.5 Rate limits

Bounded concurrency, starting conservatively: as built, one request after the other. Bounded retries
with a growing pause for network failures, server failures that pass, and rate limiting. A permanent
authorization or validation failure is not retried.

After a rate limit the pause is at least a minute and doubles. What an answer says about when to
come back is in headers that `gh` does not pass on, so it is not read
([ADR 0028](adr/0028-github-adapter-and-extraction-open-points.md)).

A pause of ten seconds or more is said, with its length. A pause ends as soon as the run is
ended, and a run that was ended asks GitHub nothing more ([22.4](#224-cancellation)).

### 8.6 Partial answers

A GraphQL answer can carry data and errors together; both are read. Four cases are told apart:
optional information that is not available; a single item that cannot be read; required
extraction that is incomplete; access to the project or the API failing as a whole. A failure of
required extraction never produces a workspace that looks complete.

---

## 9. Supported GitHub item types

### 9.1 Issues of a repository

Imported. A project can hold issues of several repositories; the repository is kept in the source
identity ([15.2](#152-source-identity)).

### 9.2 Draft issues

Imported, without the number and URL of a repository issue: the IDs of the project item and of the
draft stand in. Title, body, times, and mapped fields are imported as far as they exist. Nothing
about a repository and no comment is made up for a draft.

### 9.3 Pull requests

Skipped in V1. The report gives their number and the reason. This is expected, not a failure.

### 9.4 Items that cannot be read

A single item that cannot be read is skipped; its identifier, as far as it is known, and the reason
go into the report, and the migration continues where that is safe. When the project or its
structure cannot be read, the migration stops.

### 9.5 Removed or deleted items

Not reconstructed. Nothing is put into napkid's trash from what a project once held: the trash of
the new workspace is empty.

---

## 10. Field mapping

### 10.1 What maps to what

| GitHub | napkid |
|---|---|
| Title of the project | Name of the workspace |
| Options of the status field | Statuses of the configuration |
| Status of an item | `status` |
| Options of the priority field | Priorities of the configuration |
| Priority of an item | `priority` |
| Title of the issue | `title` |
| Body of the issue | Description |
| Labels | `tags` |
| The mapped date field | `due_date` |
| Comments | Updates |
| Time of creation | `created_at` |
| Time of the last change | `updated_at` |
| Archived item | Issue file in `.napkid/archive/` |
| Source identity | The `github` mapping in the frontmatter |

### 10.2 Automatic discovery

By the name of the field, its type, its options, and the usual names: `Status`, `Priority`,
`Due date`, `Target date`. Names are compared without regard to case where that is safe. Once a
mapping is settled, the stable IDs of the field and its options are used, not their names. A field
of an unsuitable type is never mapped because of its name.

As built ([ADR 0030](adr/0030-baseline-migrator-open-points.md)): a name is compared without
case and without regard to spaces, hyphens, and underscores. A single-select field with the usual
name is the status or the priority; without one, a single-select field with that word in its name
is a candidate. The due date is a date field with one of its two usual names.

### 10.3 Ambiguity

With several plausible fields none is chosen at random: the candidates are reported, and an
essential field needs an explicit mapping. An optional field that is ambiguous MAY stay unmapped
with a warning when the user did not ask for it. A field named in the mapping file that does not
exist fails the validation.

### 10.4 What is not mapped

It is left out on purpose. Values of other project fields are not kept in the frontmatter:
assignees, effort, sprint, iteration, customer, fields of a single repository, and the like. The
report MAY name the field definitions that were not mapped. The source identity is the exception
and is always kept.

---

## 11. Optional mapping configuration

### 11.1 The file

An optional YAML file:

```yaml
fields:
  status: "Status"
  priority: "Priority"
  due_date: "Target date"

statuses:
  default: "Backlog"
  completed:
    - "Done"
    - "Cancelled"

priorities:
  order:
    - "P3"
    - "P2"
    - "P1"
    - "P0"
```

Priorities are listed from the lowest to the highest, as in napkid's configuration (spec.md 7.5).

### 11.2 Validation

Field names and types; the options referred to; the default status; the completed statuses; the
order of the priorities; duplicates; unknown keys. An unknown key and an incompatible mapping are
refused.

### 11.3 Precedence

What the file says wins over discovery. What it does not say is discovered, where that is safe.

### 11.4 Whose file it is

The mapping file belongs to the migrator. It is not `config.yaml`, and it is not copied into the
workspace. The workspace gets its ordinary configuration.

---

## 12. Status migration

### 12.1 The statuses of the configuration

Every option of the mapped status field becomes a status, in the order of the options.

- ID: made from the name, matching `^[a-z0-9][a-z0-9-]{0,31}$` (spec.md 7.2). A name that yields
  nothing usable gets a numbered ID. IDs that collide are told apart by a suffix. The migrator keeps
  the mapping from GitHub option IDs to napkid status IDs.
- Name: one line of at most 40 characters. A longer name is shortened, and the report gives the
  full one.
- Color: napkid stores `#RRGGBB`. Each of GitHub's eight named option colors has a fixed value, in
  the table of [ADR 0030](adr/0030-baseline-migrator-open-points.md), which the README of the
  migrator repeats from M5 on; a name the table does not know becomes gray, and the report says so.

### 12.2 Categories

napkid knows active and completed statuses; a GitHub option does not say which it is. The usual
names of completed work are recognized, conservatively: `Done`, `Completed`, `Complete`, `Closed`.
A status with a name of the user's own is not assumed to mean completed work. The mapping file
wins: with a list of completed statuses in it, exactly those are completed. A workflow that cannot
be classified with confidence needs the mapping file.

The configuration needs at least one active status (spec.md 7.2).

### 12.3 The default status

A status with a usual backlog or to-do name (`Backlog`, `Todo`, `To do`), if it is active.
Otherwise the first active status of the resolved configuration. If there is none, the mapping
file is required. The default is always an active status.

### 12.4 An item without a status

It gets the default status, and the report lists it. The status is never derived from the issue
being closed.

### 12.5 A project without a status field

The workspace gets napkid's default statuses, and every item the default status. The report says
so. This is not the same as several ambiguous status fields ([10.3](#103-ambiguity)).

### 12.6 Closed issues

Whether the issue is open or closed does not override the status of the project. An issue that is
closed on GitHub and stands in `In Review` in the project is `In Review` in napkid.

---

## 13. Priority migration

### 13.1 Options

With a suitable priority field, its options become the priorities: names, colors, and IDs by the
rules of [12.1](#121-the-statuses-of-the-configuration).

### 13.2 Order

napkid lists priorities from the lowest to the highest. The order of the options on GitHub need not
mean that. The usual systems are recognized when they are unambiguous: `Low`, `Medium`, `High`,
`Urgent`, and `P3`, `P2`, `P1`, `P0`. A system is recognized when every option belongs to it. Other
systems use the mapping file, whose order names every option once. When no order of importance can
be determined, the order of the options is kept, and the report says that it is only that.

### 13.3 No priority

An issue without a priority has none. None is made up.

### 13.4 A project without a priority field

`fields.priority.mode` is `off` in the new configuration, and the configuration keeps napkid's
default priorities, so that the field can simply be switched on later.

---

## 14. Due dates and tags

### 14.1 Due dates

A mapped date field becomes `due_date`, as a date and nothing more:

```yaml
due_date: "2026-12-01"
```

A date is never turned into a time that depends on a time zone, and never derived from a milestone
or an iteration. Without a mapped date field, `fields.due_date.mode` is `off`.

### 14.2 Tags

Labels become tags, with their names:

```yaml
tags:
  - backend
  - bug
  - documentation
```

napkid's rules for a tag hold (spec.md 7.6): 1 to 50 characters, no comma, no line break. Capitals,
spaces, colons, slashes, and emoji are kept as they are; napkid compares tags exactly. A label that
breaks a rule is adjusted in the smallest way that makes it a tag, and the report lists it. A tag
appears once per issue. Labels of the same name in different repositories are one tag.
Descriptions and colors of labels are not imported.

### 14.3 Optional stays optional

No field becomes required in napkid because the project had it.

---

## 15. Issue identity

### 15.1 napkid IDs

New IDs, counting from 1 in the order of [15.4](#154-order). The core checks them and sets
`next_id` behind the highest (INV-8). GitHub's issue numbers are never used as IDs: `frontend#42`,
`backend#42`, and `infrastructure#42` in one project are three issues.

### 15.2 Source identity

Enough to find the issue on GitHub again, as one mapping in the frontmatter:

```yaml
github:
  repository: "owner/repository"
  issue_number: 153
  issue_node_id: "I_example"
  project_item_id: "PVTI_example"
  url: "https://github.com/owner/repository/issues/153"
  author: "octocat"
```

For a draft issue:

```yaml
github:
  project_item_id: "PVTI_example"
  draft_issue_id: "DI_example"
  author: "octocat"
```

The author is left out where GitHub no longer knows one.

napkid does not know this key. It keeps a key it does not know through every edit, byte for byte
(INV-2, spec.md 6.7), and never reads it. An ordinary napkid issue does not have it. When a title
had to be shortened ([16.4](#164-titles)), the mapping also holds the full `title`.

### 15.3 No duplicates

Extracted data is deduplicated by GitHub's stable IDs. A repeated answer or a retried page never
makes a second issue or a second update.

### 15.4 Order

The order of cards on GitHub is not kept. Issues are imported in a fixed order, by time of creation
and then by source ID, and stand in their columns in that order, with ranks that the core spreads
evenly. No view of GitHub is reconstructed.

---

## 16. Issue descriptions

### 16.1 Markdown is kept

The current body of the issue is the description, as close to the source as possible: headings,
lists, tables, code blocks, task lists, links, images, inline code.

### 16.2 What is specific to GitHub

It need not look the same in napkid. Not reproduced: mentions, automatic references to issues,
resources addressed relative to a repository, embedded HTML, GitHub's own extensions of Markdown.
The source text is kept where that is safe.

Two rules of the app matter here (spec.md 14.4): raw HTML is shown as the text it is, and remote
images are not fetched. A body full of `<details>` or `<img>` reads worse in napkid than on GitHub.
The report counts the issues with raw HTML.

### 16.3 Text that napkid can store

A body or a comment can hold anything, also what napkid cannot store as it is (W4 of spec.md 6.6).
The migrator makes exactly these changes, and the report lists each with the issue it concerns.
The JSON report lists them all. The Markdown report lists the rare ones and gives a count for line
endings, which are common and change nothing a reader sees
([ADR 0030](adr/0030-baseline-migrator-open-points.md)):

| In the source | What is written |
|---|---|
| Line endings other than LF | LF |
| A code fence that is never closed | The same text with the fence closed at its end, which is how GitHub shows it |
| A line outside a code fence that napkid would read as one of its markers | The same line behind one space |
| A character that a napkid file cannot hold: half a surrogate pair, and nothing else | Removed |

Everything is written by the core, which reads each file back before it writes it. A text that
still does not survive that fails the migration of the workspace: it is a defect of the migrator,
not something to import half.

### 16.4 Titles

A napkid title is one line of at most 200 characters; GitHub allows more. A longer title is
shortened, and one of several lines is made one line. Whenever the title in the workspace is not
the one on GitHub, the full one is kept in the `github` mapping, and the report lists the issue.

---

## 17. Comments as updates

### 17.1 Mandatory

Every comment that can be read becomes an update. Historical activity never replaces this.

### 17.2 Order

Oldest first, by the time of creation, with the source ID deciding between equal times.

### 17.3 Author

napkid has no author of an update. The author is kept twice (the owner's decision of 2026-11-30):

- as an `author` attribute on the marker, which napkid keeps through every edit and does not show
  (INV-2);
- as a first line of the text, so that it can be read in the app.

```markdown
<!-- napkid:update:start id="IC_example" at="2026-06-05T14:30:00Z" author="octocat" -->
### 2026-06-05 14:30 UTC

**@octocat** on GitHub:

Implemented the initial functionality.
<!-- napkid:update:end -->
```

The heading is napkid's own; it is made from `at` and is not part of the text (spec.md 6.4). The
update model of napkid is not changed for imported authors.

### 17.4 Identity

The `id` of the update is the node ID of the comment. napkid accepts any ID that is unique in the
file and holds no double quote (spec.md 6.7).

### 17.5 Edited comments

The newest text that can be read is imported. When GitHub gives the time of the last edit, it
becomes `edited_at`, which napkid knows and shows. A comment is not called edited merely because
its general time of change differs from its time of creation. Earlier versions of the text are not
imported.

### 17.6 Deleted comments

Not reconstructed, and no tombstone is made up for one.

### 17.7 Unknown author

The marker has no `author`, and the first line reads `**Unknown author** on GitHub:`. The signed-in
user is never put in the author's place.

---

## 18. Historical activity

### 18.1 Priority

An optional addition. The current state comes first, and the baseline works without any of this.

### 18.2 What could be imported

Status changes in the project; creation, closing, and reopening of the issue; changes of the
title; changes of labels; the item entering or leaving the project. Status transitions matter
most. Not every event of GitHub's timeline is imported.

### 18.3 Only this project

An issue can be in several projects. Only status transitions of the migrated project are imported.
A change of another project is counted and left out, and so is one whose project GitHub does not
name: the project that is migrated can be read, so such a change is not one of its own.

### 18.4 Completeness

GitHub may not show every transition, every change of a field, deleted comments, earlier
descriptions, or complete earlier snapshots. History is best effort. An empty answer does not prove
that nothing happened.

A change of status names the status before and the status after as text, as they were called on
that day. It is not tied to an option: when an option is renamed or removed, the events of before
keep the old name, and an item that lost its status with a removed option has no event that says
so ([note](notes/2026-12-01-migrator-spike-second-runs.md#history)).

### 18.5 Revisions are not events

A napkid revision is a complete copy of the issue file that can be restored, and the Activity view
is computed from the metadata of revisions and from nothing else (spec.md 9). An event from GitHub
is an observation without a snapshot. It is therefore never written as a revision, and V1 adds no
second kind of history to the format and nothing to the app.

What V1 does with events, as built in M4
([ADR 0032](adr/0032-historical-activity-open-points.md)):

- the time of the transition into the current completed status becomes `completed_at`
  ([19.4](#194-lifecycle-times));
- the events are listed, per issue, in the JSON report ([26](#26-migration-report)).

The events are the changes of status, and no other kind. Which change is the transition into the
current status:

- It is the last change of status of the issue in this project, and it went to the name that the
  status of the item has today. The names are compared as they are written, with the whole name of
  the option on GitHub.
- A last change that went to another name gives no time: the status was renamed since, or the item
  came into its status with no change on record ([18.4](#184-completeness)).
- When one change of an issue has a time that cannot be used, none of its changes gives a time:
  which one was the last is then not known.
- An issue that moved from one completed status to another gets the time of that move.
- An issue that is not in a completed status has no `completed_at`, whatever it once was.

Where no change gives the time, the fallback of [19.4](#194-lifecycle-times) applies, and the
report gives the reason for the issue: no change on record, a last change to another name, changes
that could not be read, a draft issue, or a time that cannot be used.

### 18.6 The first revision

Each imported issue has one revision: the file as the migration wrote it, with the time of the
migration, source `external`, and the event `issue_created`. That is what napkid records by itself
for a file it finds without history (spec.md 9.3). The times of the issue on GitHub are in
`created_at` and `updated_at`, not in the history: the first revision does not pretend to be from
the day the issue was created.

### 18.7 The limit

If anything more would need a new architecture of history, changes inside the app, a migration of
the schema, unreliable reconstruction, or a new dependency of weight, it is left out. The report
then says that the workspace holds the current state and the comments. That outcome is acceptable.

### 18.8 How the changes are read

- Only when the statuses of the workspace come from the field of the project that is called
  `Status`: a change of status on GitHub is a change of that field. Where a mapping file names
  another field as the status, or no status field is mapped, GitHub is not asked, and the report
  says why.
- After everything required is read, in requests of their own ([8.6](#86-partial-answers)): the
  items of the project are walked a second time, 25 to a page, and each issue is asked for its
  changes of status, 100 to a page; an issue with more is asked by itself for the rest
  ([8.3](#83-pagination)). A draft is not asked about: it has no timeline.
- An issue whose changes GitHub answers with an error, or that is gone when it is asked about, is
  named in the report as not read. A request that fails after the retries of
  [8.5](#85-rate-limits) ends the reading: what was read stays, and every issue that was not
  reached is named with the reason. A timeline that cannot be read to its end is not read at all.
- None of this fails a migration: it is a warning ([24.2](#242-warnings)). A run that the user
  ended is ended here as anywhere else.
- No argument switches the reading off.

---

## 19. Archive and lifecycle

### 19.1 Active items

A project item that is not archived becomes an active issue, also when it stands in a completed
status.

### 19.2 Archived items

An archived project item becomes an archived issue: its file in `.napkid/archive/`, its
attachments in `.napkid/archive/attachments/<id>/` (spec.md 8.8). It keeps its status, priority,
description, updates, and attachments, has its first revision like every imported issue
([18.6](#186-the-first-revision)), is valid against the new configuration, and can be unarchived in
the app like any other.

### 19.3 Automatic archiving

Switched off in the new workspace (`archiving.automatic.enabled: false`), so that completed issues
of long ago do not leave the board the first time it is opened. The user switches it on in
Settings. The default of an ordinary new workspace does not change.

### 19.4 Lifecycle times

Original times are kept where GitHub establishes them. A time of completion is never taken from the
creation of the issue, its general time of change, or its closing: those can be other events.

napkid expects `completed_at` on an issue in a completed status and warns without it (spec.md
6.8), and an archived issue has `archived_at`. For `completed_at` GitHub gives the time where a
change of status is the way into the status of today ([18.5](#185-revisions-are-not-events)).
GitHub records no time of archiving, so for `archived_at` it never gives the time. Where GitHub
does not give the time:

- the time of the migration is written;
- the report names it as a fallback of the migration, per issue;
- nothing claims that it is when the thing happened.

### 19.5 Trash

Empty.

---

## 20. Attachment policies

### 20.1 Modes

`download` (the default), `links-only`, `skip`:

```bash
napkid-migrate github \
  --project https://github.com/orgs/ORG/projects/12 \
  --output ./my-workspace \
  --attachments links-only
```

### 20.2 download

Recognized GitHub attachments in descriptions and comments are downloaded. On success the file is
stored as an attachment of that issue, under a name the core makes safe and unique, and the
reference is rewritten to the relative path napkid uses:

```markdown
![Screenshot](https://github.com/user-attachments/assets/example)
```

becomes

```markdown
![Screenshot](attachments/000042/screenshot.png)
```

An `<img>` element that refers to a downloaded attachment becomes a Markdown image, because napkid
shows raw HTML as text.

As built ([ADR 0031](adr/0031-attachments-open-points.md)): an address that stood by itself becomes
the Markdown the core writes for an attachment. A file that napkid does not show as an image, such
as a video, is linked, also where it was written as an image. An upload is fetched once for an
issue, however often its text refers to it. The name of the file is the one GitHub's answer gives,
else the last part of the address when that is a file name, else what the reference called it with
the ending of its type.

### 20.3 links-only

References stay as they are, and nothing is downloaded. The app does not fetch remote images: it
shows the alternative text and the address. That is expected.

### 20.4 skip

Recognized references are removed and nothing is downloaded. The Markdown around them, other
links, ordinary text, and a useful label or alternative text stay. A paragraph or a comment is not
removed because it held an attachment.

The text of a link and the description of an image are what stays of a reference. A description
that is only the word GitHub puts there by itself, `image`, is not kept.

### 20.5 Failed downloads

A failed download does not fail the issue: the original reference stays, the failure is recorded,
and the migration continues. Reasons include authorization for a private attachment, an address
that expired, a missing file, a host that is not supported, a network failure, the size limit, and
unsafe content or names.

### 20.6 What is recognized

Only resources of GitHub that are explicitly allowed. There is no general downloader for addresses
found in issues. Links to other sites stay unchanged.

Recognized are the uploads of GitHub, by the form of their address:

```text
https://github.com/user-attachments/assets/<id>
https://github.com/user-attachments/files/<number>/<name>
https://github.com/OWNER/REPO/assets/<number>/<id>
https://github.com/OWNER/REPO/files/<number>/<name>
https://user-images.githubusercontent.com/<number>/<name>
```

An address with a query or a fragment is not recognized: a signed address expires. A reference is
found where it is written as a Markdown image or link, as an `<img>` element, as the address in
another element, between angle brackets, or by itself; never inside code
([ADR 0031](adr/0031-attachments-open-points.md)).

### 20.7 Authentication

The existing `gh` session where it can be used safely for the resource. Not every private
attachment can be reached with it. Where a download cannot be done safely and simply, the link
stays and the failure is reported. Credentials are never taken out of `gh` or stored to reach more
attachments.

As built: no credentials are sent for an upload, and the `gh` session is not used for one. What
GitHub hands out without credentials is downloaded: the uploads of public repositories. An upload
of a private repository answers 404 and is a failed download
([ADR 0031](adr/0031-attachments-open-points.md)).

### 20.8 Redirects

Addresses and every redirect are validated. HTTPS only. Credentials of GitHub never go to another
host. No address may reach the local machine or a private network.

Four hosts may be asked, and no other: `github.com`, `user-images.githubusercontent.com`,
`objects.githubusercontent.com`, and `github-production-user-asset-6210df.s3.amazonaws.com`. The
last two are where GitHub sends a request for an upload on to. A redirect is looked at before it
is followed, and one to any other host, to another scheme, or to a port of its own ends the
download.

### 20.9 Limits

On the size of a file, the duration of a download, the number of redirects, and the downloads that
run at once. There is no administration of attachments.

| Limit | Value |
|---|---|
| The size of a file | 100 MB |
| The time of one request, to its last byte | 60 seconds |
| Redirects | 3 |
| Downloads at once | 1 |

A download is not tried a second time. An answer that is a page is not taken for a file.

### 20.10 Ownership

An attachment belongs to one issue. The same address in two issues makes two files.

### 20.11 Archive

Attachments of an archived issue are stored with it in the archive. The references in its text are
the same as for an active issue, so they hold when it is unarchived.

### 20.12 The limit

Downloading is wanted, not required. If reliable downloads turn out disproportionately hard,
`links-only` and `skip` stay, `download` is reported as not available or as partial, and nothing
pretends that files were downloaded. The baseline does not wait for private attachments.

---

## 21. Migration pipeline

```mermaid
flowchart TD
  preflight["Preflight"] --> extract["Extract from GitHub"]
  extract --> normalize["Normalize"]
  normalize --> mapping["Resolve the field mappings"]
  mapping --> model["Prepare what napkid gets"]
  model --> attachments["Download attachments (optional)"]
  attachments --> claim["Claim the destination"]
  claim --> generate["Write the workspace"]
  generate --> validate["Validate by opening it"]
  validate --> report["Write the report"]
```

### 21.1 Preflight

Arguments; that the destination is free; `gh`; authentication; that the project can be read; the
syntax of the mapping file.

### 21.2 Extraction

The required data of the project, and the optional history where the built set of features has it.
The history is asked for after the fields are resolved, because whether it is read depends on which
field gives the statuses ([18.8](#188-how-the-changes-are-read)).

### 21.3 Normalization

GitHub's answers become one small representation. For example:

```typescript
interface ExtractedProject {
  id: string
  title: string
  url: string
  fields: ExtractedField[]
  items: ExtractedItem[]
}

interface ExtractedItem {
  projectItemId: string
  kind: "issue" | "draft"
  archived: boolean
  title: string
  body: string
  createdAt?: string
  updatedAt?: string
  comments: ExtractedComment[]
  fieldValues: ExtractedFieldValue[]
  source: GitHubSourceIdentity
  history?: ExtractedHistoryEvent[]
}
```

Existing types are used where they fit. The same data is not kept in several shapes.

### 21.4 Mapping

The normalized data becomes a napkid configuration and napkid issues. Every essential question of
mapping is settled before anything is written.

### 21.5 Generation

The destination is claimed ([22.1](#221-claiming-the-destination)), and the core writes the whole
workspace in one call ([5.5](#55-changes-to-the-core)): configuration, issues with their updates,
the first revisions, attachments, the archive, the counter of IDs. Nothing is written in a form
that the app understands only in part.

### 21.6 Validation

The workspace is opened through the core, as the app opens it, and checked
([23](#23-workspace-validation)).

### 21.7 The report

Written into the workspace after the validation ([26](#26-migration-report)). A migration counts as
done only when the report is written.

---

## 22. Filesystem safety

### 22.1 Claiming the destination

The destination directory is created by the migrator with a call that fails when anything is at
that path. That call is the guarantee that nothing is overwritten: it is atomic on every supported
system, which a check followed by a rename is not. If it fails, the migration fails and touches
nothing.

The workspace is written into that directory. `config.yaml` is written last: until it exists, the
directory is not a workspace for napkid (spec.md 5.7), so a migration that was cut off cannot be
mistaken for a finished one.

### 22.2 Nothing is overwritten

Every file is created exclusively, through the filesystem adapter of the core. A file that is
already there is an error.

### 22.3 A failed migration

Before the workspace is complete and validated, a failure removes what the migrator wrote, then
the directory, and reports the failure. The directory is removed only when it is then empty:
anything in it that the migrator did not write stays, and the report names the path. Nothing that
the migrator did not create is ever deleted.

### 22.4 Cancellation

Ctrl+C and the termination signals are handled where the system supports them, and so is a
terminal that is closed: running subprocesses are ended, a pause is cut short, and what was
written is removed as in 22.3. A process that is killed outright can leave a directory without
`config.yaml`. Continuing such a run is not supported.

Output that nobody reads any more, because the program it was piped into has ended, does not end
a migration: the lines are lost and the work goes on.

### 22.5 Paths

The filesystem rules of the core hold (INV-10, spec.md 16.1): no unsafe path, no directory
traversal, no symbolic link, no invalid name, no attachment outside its directory. The names of
attachments come from the core, which handles the restrictions of Windows and names that differ
only in case.

### 22.6 Resuming

Deferred. A migration is run again from the start.

---

## 23. Workspace validation

The finished workspace is opened through the core and must show:

- a valid configuration of the supported schema version;
- no Problem (spec.md 6.8) and no warning on any issue;
- every issue under its ID, once, with the right file name;
- valid statuses, priorities, ranks, and times;
- active issues in the root and archived issues in the archive, with no problem on any archived
  file;
- every reference to an attachment resolved, and every attachment with its issue;
- every update with a valid marker;
- a first revision of every active issue that is not damaged and equals the file (INV-6);
- `next_id` behind the highest ID, so that the next issue gets an unused one (INV-8);
- the counts of the import model.

A workspace that fails any of these is removed as in [22.3](#223-a-failed-migration). Opening and
validating need neither `gh` nor a network.

The counter of IDs is read before the workspace is opened, because opening moves it past every ID
that is there.

---

## 24. Error handling

### 24.1 Fatal

Invalid arguments; an unsupported project URL; an existing output path; no `gh`; failed
authentication; a project that cannot be read; an invalid explicit mapping; an essential field
that stays ambiguous; incomplete required extraction; the API failing as a whole; a failed write;
an invalid workspace; a destination that cannot be claimed.

### 24.2 Warnings

The migration continues, where safe, with: single items that cannot be read; pull requests; missing
optional fields; unavailable history; an unknown author; failed downloads; unavailable times;
items without a status that get the default.

### 24.3 Comments are required

When the comments of an issue that can be read cannot be read completely after the retries, the
issue is not imported as if they were all there. The extraction fails, unless the issue itself
counts as an item that cannot be read and is skipped with an entry in the report.

### 24.4 No silent loss

The report tells apart: what is not supported on purpose; what GitHub does not have; optional
information that failed; required information that failed.

### 24.5 Exit codes

| Code | Meaning |
|---|---|
| 0 | The migration or the dry run succeeded |
| 1 | The migration failed |
| 2 | Invalid arguments or mapping file |
| 130 | Cancelled by the user |

A successful migration can have warnings; the terminal and the report show them plainly. V1 has no
further exit codes.

Code 2 is for what was asked wrongly: arguments that cannot be used, an address that is no
project, a mapping file that is not valid or names what the project does not have. An output path
that exists, and a mapping that is needed and missing, end with 1.

---

## 25. Progress output

Short. For example:

```text
napkid GitHub migrator

Checking GitHub CLI...
Authentication verified.

Reading project: Project Alpha
Found 310 project items.

Resolving fields...
  Status: Status
  Priority: Priority
  Due date: Target date

Extracting issues and comments...
  310 / 310 items processed

Reading the history...
  412 changes of status
  113 of 120 completed issues have their time of completion from GitHub

Processing attachments...
  83 downloaded
  4 unavailable

Writing workspace...
Validating workspace...
Writing migration report...

Migration completed with warnings.

Workspace: /Users/example/workspaces/project-alpha

Active issues:    248
Archived issues:   62
Updates:         1432
Warnings:           4
```

Nothing per item unless `--verbose` is given. No library for progress display. Never printed:
credentials, authentication headers, the complete body of a private issue, raw answers of the API.

---

## 26. Migration report

### 26.1 Always

Every workspace that was generated has a report. It makes the limits of the migration visible.

### 26.2 Where

```text
.napkid/import/
  migration-report.md
  migration-report.json
```

The app reads nothing in `.napkid/import/` and never takes a file there for an issue.
[workspace-format.md](../workspace-format.md) names the directory from M2 on.

### 26.3 Contents

- Source: name, URL, and ID of the project; the time of the migration.
- Environment: versions of the migrator, of the workspace schema, and of `gh`.
- Field mappings: the status field; the statuses with their categories; the default status; the
  priority field and its order; the due date field; the field definitions that were not mapped.
- Counts: project items found; repository issues and draft issues imported; active and archived
  issues; pull requests skipped; items that could not be read; comments imported.
- Attachments: the mode; references recognized; downloads that succeeded and that failed;
  references skipped; remote references kept.
- History: whether it was tried; whether the workspace can hold it; the number of events; the
  limits. As built: whether GitHub was asked and, if not, why; the changes of status that were
  read, and those of other projects that were left out; for every issue in a completed status
  whether its time of completion is that of a change or that of the migration, with the reason;
  the issues whose changes could not be read; and, in the JSON report, every change by issue,
  with its time and the status before and after.
- Changes made for napkid: texts adjusted ([16.3](#163-text-that-napkid-can-store)); names, titles,
  and labels adjusted; issues with raw HTML.
- Warnings: missing field values; default statuses; times that are fallbacks of the migration;
  items that could not be read; failed downloads; other limits.

### 26.4 Example

```markdown
# napkid migration report

Source: Project Alpha

## Result

Migration completed with warnings.

- Active issues: 248
- Archived issues: 62
- Imported comments: 1432
- Skipped pull requests: 7

## Attachments

- Downloaded: 83
- Failed: 4

Failed attachment references were preserved.

## Historical activity

GitHub was asked for the changes of status of every issue in this project and has 412 changes on
198 issues.

- Issues in a completed status: 120
  - with the time of the change into that status, from GitHub: 113
  - with the time of the migration, because GitHub has no change of status for it in this
    project: 7

The workspace holds the current state of every issue and every comment that could be read, as
napkid updates. No history was made up.

## Configuration

Automatic archiving was disabled to preserve the imported board.
```

### 26.5 Privacy

Never in a report: authentication tokens or headers; raw answers of the API; private issue content
that is not needed; download addresses that expire or carry credentials. Issues are named by their
source identifiers.

---

## 27. Logging and temporary data

- Logging is console output, with more detail under `--verbose`. No logging framework.
- Raw answers of the API are not kept. They are processed in memory, or in temporary files where
  that is needed.
- Temporary files are in a controlled local directory with fitting permissions, are not logged,
  and are removed after success and, where safe, after failure. The only ones are the uploads that
  were fetched and wait for the workspace to be written: they are in a folder of their own in the
  system's place for temporary files, which the migrator removes however the run ends.
- A migration of a private project makes local copies of private content. The documentation says
  so. The workspace is not encrypted.

---

## 28. Security

### 28.1 The source is untrusted

Everything from GitHub is untrusted input. Nothing found in it is run: no command, no code block,
no downloaded file, no script, no HTML.

### 28.2 Subprocesses

An explicit executable and an array of arguments. No shell. Extensions of `gh` are never run.

### 28.3 Network

Only the migrator uses the network. The API is reached through `gh`. The download of attachments is
narrow, validated, and no part of the app.

### 28.4 Credentials

Never stored, never in a workspace, a log, or a report, never sent to another service.

The GitHub CLI prints no token, and what it says of a failure goes into messages. Anything in it
that has the form of a token of GitHub is taken out first, so that this holds whatever the CLI
does.

### 28.5 No writes to GitHub

The migrator only reads ([7.7](#77-read-only-by-construction)). Automated tests show that only the
approved reading operations are used.

### 28.6 The app stays apart

The workspace holds no live integration with GitHub. Source URLs are ordinary Markdown or metadata.
The app applies its own rules for rendering and for external links to them as to any other.

---

## 29. Cross-platform support

Windows, macOS, and Linux, as napkid itself. Supported: executable and output paths with spaces;
Unicode in paths and content; the path separators of each system; `gh.exe` and the POSIX `gh`;
attachment names that are valid everywhere; relative paths in Markdown that hold everywhere.

Neither Bash nor PowerShell is needed inside: Node.js starts `gh` directly.

Development is on macOS and use is mostly on Windows (CLAUDE.md). No test skips itself on a system:
a test is set up so that it runs everywhere, and a failing Windows job blocks.

---

## 30. Distribution

### 30.1 A program of its own

Distributed apart from the app. It shares the repository, the core, the contracts, and the CI. It
is not in the app's bundle.

### 30.2 Running it in development

The core is consumed as TypeScript source and cannot be run by Node.js as it is, so the migrator is
built first and then run:

```bash
pnpm migrator:build
node apps/migrator/dist/cli.js github \
  --project https://github.com/orgs/ORG/projects/12 \
  --output ./my-workspace
```

### 30.3 What is distributed

One bundled file for Node.js that holds the migrator and everything it imports, with an entry in
the manifest:

```json
{
  "bin": {
    "napkid-migrate": "./dist/cli.js"
  }
}
```

It depends on no path of the repository.

As built ([ADR 0033](adr/0033-migrator-hardening-and-distribution-open-points.md)):

- The file a release holds is `napkid-migrate-<version>.js`, made by `pnpm package:migrator` from
  the built file. The version is that of the app, which the manifest of the migrator and its
  `--version` carry too.
- Its first line lets a system start it as a program, and it asks its runtime for nothing but
  parts of Node.js.
- It carries, at its end and as comment lines, the license of napkid and the notices of the
  packages that are built into it: it is handed out by itself, and a release artifact carries the
  notices of what it holds (spec.md 16.3).
- Before anything else of it is loaded, it looks at the Node.js it runs under. Under a line older
  than 24 it says what it needs and what is there, and ends with code 1.
- A smoke test starts the file away from the repository on every system
  ([31.9](#319-the-built-file)).

### 30.4 Standalone executables

Optional, and not worth a packaging system of their own. `gh` stays a prerequisite either way.

### 30.5 Releases

Each release of the migrator says which workspace schema it writes. No second repository is made
for it.

Decided by the owner on 2026-12-02: the migrator is released with the app. Its file is one more
file of the napkid release, under the version and the tag of the app, so that one release holds
both and "which schema does it write" has one answer for each release. The release workflow still
has one job that may write. The file is the same for every system: each system builds it and tries
its own copy, and the release holds the copy that was built on Linux.

napkid 1.0.0 is released after the baseline of the migrator, that is after M2 and M5; M3 and M4 do
not hold it (the owner's decision of 2026-11-30,
[ADR 0027](adr/0027-github-migrator-in-the-repository.md)). The addition to the core
([5.5](#55-changes-to-the-core)) is therefore part of the first release and does not wait for a
tag.

---

## 31. Testing strategy

### 31.1 In general

The testing setup of the repository ([testing.md](../dev/testing.md)): Vitest, tests beside the code,
deterministic local fixtures, nothing that needs a real GitHub project. Fixtures are made by hand
in the shapes the spike of M1 recorded; they hold no private content and nothing that looks like a
secret. The package has the coverage floors of the core.

### 31.2 The gh adapter

Finding the executable; building the arguments; no shell; authentication errors; invalid JSON;
large answers; pagination; API errors; rate limiting; retries; cancellation. What starts the
process is replaced by a fake. One test starts a real process, with the Node.js executable standing
in for `gh`, on every system.

### 31.3 Mapping

Discovery of the usual status field; other field names; ambiguous names; invalid explicit mappings;
items without a status; completed statuses; the order of priorities; no priority; no due date; IDs
that collide; labels of several repositories.

### 31.4 Issues

Repository issues; drafts; empty descriptions; Unicode; large bodies; code fences; text that looks
like a marker; several repositories with the same issue number; unknown authors; comments at the
same time; the edit time of a comment.

### 31.5 Attachments

Successful downloads; `links-only`; `skip`; failed downloads; names that collide; invalid names;
hosts that are not supported; unsafe redirects; the size limit; paths in the archive. With fixtures
and faked answers; never against real attachments.

### 31.6 Filesystem

On real temporary directories: a new workspace; an existing destination refused; an existing empty
directory refused; a destination that appears during the run; a write that fails; cleanup after a
failure; cancellation; paths of every system; symbolic links refused; validation.

### 31.7 Compatibility with napkid

A workspace is generated and opened through the core. Checked: the issues stand in the right
columns; updates are read; history can be read; attachments resolve; archived issues can be
unarchived; a new issue gets an unused ID; issues can be edited; nothing needs GitHub. Where
practical, the packaged app is started on a migrated workspace.

### 31.8 Live tests

Optional and started by hand. CI needs no GitHub credentials. A project made for the purpose, or
one that is representative and can be read, serves for checking by hand. Nothing ever modifies the
source project.

### 31.9 The built file

The file of a release is copied to a folder that holds nothing of the repository and started
there with Node.js, on every system: its version and its help; arguments and an address it cannot
use; an output folder that exists; a real program started in the place of `gh`, without a shell;
a Node.js that is too old. The file is read as well: its first line, what it asks its runtime for,
and its notices. Nothing is asked of GitHub.

A whole migration is not part of it. That needs a program that answers as `gh` does, and on
Windows only an `.exe` can be started without a shell. The tests of 31.2 to 31.7 drive the whole
run on every system.

---

## 32. Development phases

One phase per stretch of work (CLAUDE.md). The state of each is in [progress.md](progress.md).

### M0 - Rules and documents

Deliverables: this specification; the decision record that brings the migrator into the repository
([ADR 0027](adr/0027-github-migrator-in-the-repository.md)); the edits of spec.md and CLAUDE.md; the
check that keeps the app, the core, and the contracts offline; the codebase review.

Acceptance: the format as it exists is understood; the points of reuse are written down; required
changes are apart from optional ones; no product code; `pnpm check` passes.

### M1 - Extraction and the spike

Deliverables: the package; the `gh` adapter; authentication checks; parsing of the project URL;
extraction of fields, items, and comments with pagination; archived items told apart; a read-only
spike script that the owner runs against a real project, and a note with what it showed about
history and attachments.

Acceptance: a real project is read; every relevant field option is found; items beyond the default
page are found; every comment that can be read is found; issues, drafts, and pull requests are told
apart, as are active and archived items; it is known whether history can be read well enough and
what limits attachment downloads; nothing is written to GitHub.

The outcome decides whether M3 builds downloads and whether M4 is built.

### M2 - Baseline migrator

Deliverables: `populateWorkspace` in the core; arguments; preflight; discovery and the mapping
file; issues, updates, source identity; configuration; archive; ranks; first revisions; claiming
the destination; validation; the report; the dry run.

Acceptance: a project becomes a valid new workspace; an existing destination is refused; the
current state is kept; every comment that can be read is an update with its time and author;
archived items are in the archive; automatic archiving is off; what is not supported is left out;
the workspace opens without GitHub; napkid's architecture is not changed beyond
[5.5](#55-changes-to-the-core).

This is the smallest release.

### M3 - Attachments

Deliverables: the three modes; recognition; a safe download; rewritten references; failures in the
report; the archive.

Acceptance: recognized attachments that can be reached are imported; a failed download keeps its
reference; `links-only` downloads nothing; `skip` removes recognized references safely; other
Markdown is kept; nothing unsafe or arbitrary is downloaded; a failed attachment does not fail the
migration. If downloads prove disproportionate, the simpler modes stay and the limit is documented.

### M4 - Historical activity (optional)

Deliverables, where practical: extraction of events; status transitions of this project only; what
[18.5](#185-revisions-are-not-events) names; the limits in the report.

Acceptance: transitions that GitHub has are represented accurately; other projects are left out;
no snapshot is made up; napkid's history works as before.

Exit: if it grows out of proportion, the phase stops and the baseline ships without it. It never
blocks a release.

Built on 2026-12-01: changes of status only ([18.5](#185-revisions-are-not-events),
[18.8](#188-how-the-changes-are-read)).

### M5 - Hardening and distribution

Deliverables: complete reports; error handling; rate limits; security, filesystem, and
cross-platform tests; the bundle; documentation; release artifacts.

Acceptance: the migrator works on Windows, macOS, and Linux; its workspaces pass the validation;
failed required extraction is never passed over; a failed migration overwrites nothing; credentials
are not exposed; the app stays offline by itself; installation and use are documented.

Built in M5 ([ADR 0033](adr/0033-migrator-hardening-and-distribution-open-points.md)).

---

## 33. Required acceptance scenarios

A test of a scenario carries its name in its title, as `MIG-A`.

| | Scenario | Expected |
|---|---|---|
| MIG-A | A project with statuses, priorities, issues, labels, descriptions, and comments | A valid workspace; the right mappings; comments are updates; the source identity is kept |
| MIG-B | `frontend#42` and `backend#42` in one project | Two issues with their repositories; no collision of IDs |
| MIG-C | The output directory exists and is empty | Refused; the directory is unchanged |
| MIG-D | An archived item with comments and attachments | In the archive; its status is valid; it can be unarchived; its local attachments resolve |
| MIG-E | Several plausible status fields | The ambiguity is reported; the mapping file is asked for; no workspace is created |
| MIG-F | GitHub shows no historical status transitions | The current state migrates; comments are updates; the report says what is missing; no history is made up |
| MIG-G | A private attachment that cannot be downloaded | The issue migrates; the reference stays; the report has the failure |
| MIG-H | More items than the default page, and an issue with several pages of comments | Every page is read; nothing is cut short; no duplicate issue or update |
| MIG-I | An issue completed months ago | It stays where it was imported; opening the workspace does not archive it |
| MIG-J | A write fails during generation | Existing directories are unchanged; the destination is not presented as generated; what was written is removed |
| MIG-K | The workspace is copied to a computer without `gh` and opened without a network | Issues, updates, history, and local attachments are there; the workspace can be edited |
| MIG-L | A new issue is created in the migrated workspace | It gets an unused ID; the `github` mapping of the others is not in the way of editing |
| MIG-M | An issue with text like a marker, embedded HTML, and remote images | The file is valid; no boundary appears where none was meant; nothing is run; the rendering rules of the app hold |

---

## 34. Documentation

`apps/migrator/README.md` and a page of the user documentation cover:

- Prerequisites: the Node.js version; installing `gh`; being signed in; the permissions needed for
  the project and the repositories.
- Installation: running from the repository; the bundled program; installing a release.
- Use: projects of users and of organizations; a `gh` at another path; the rules for the output
  directory; the dry run; verbose output.
- Field mapping: discovery; the mapping file; completed statuses; the order of priorities; the due
  date; the color table.
- Attachments: the three modes; the limits with private attachments; what a failed download leaves.
- Historical activity: the current state is migrated; comments become updates; history can be
  incomplete or absent; an event is not a revision.
- Privacy: private content of GitHub becomes local data, to be stored and backed up with care.
- Limits: pull requests; assignees; fields without a mapping; the order of the project; incremental
  migration; synchronization; existing workspaces; GitHub Enterprise Server; history that GitHub no
  longer has; how raw HTML and remote images look in the app.

---

## 35. Deferred features

Incremental migration; updating an earlier migration; continuing an interrupted one; several
projects; other sources; GitHub Enterprise Server; pull requests; richer field mapping; relations
between issues; rewriting references between issues; fuller attachment downloads; more historical
activity, and showing it in the app; standalone executables; a graphical interface.

None of this is built to prepare for it.

---

## 36. Definition of done

The baseline is complete when the migrator:

1. is a command-line program of its own in this repository;
2. is strict TypeScript;
3. uses the `gh` the user installed;
4. accepts an explicit path to `gh`;
5. accepts the URL of a GitHub Project V2;
6. accepts the path of a new workspace;
7. refuses every destination that exists;
8. discovers the relevant fields;
9. accepts an explicit mapping;
10. imports the issues and draft issues that can be read;
11. imports the current status and priority;
12. imports labels and the mapped due date;
13. imports descriptions;
14. imports the comments that can be read as updates;
15. keeps their times and authors;
16. keeps the source identity;
17. gives valid napkid IDs and ranks;
18. puts archived items into the archive;
19. switches automatic archiving off in the new workspace;
20. writes a valid first revision of each issue;
21. makes up no history;
22. has the three attachment policies, with downloads as best effort;
23. validates the workspace;
24. has a dry run;
25. writes the report as Markdown and as JSON;
26. reads every page;
27. reports what is incomplete or not available;
28. never modifies GitHub;
29. never overwrites a destination;
30. exposes no credentials;
31. is independent of the app, and the app of it;
32. works on Windows, macOS, and Linux;
33. produces workspaces that work completely offline;
34. is documented: installation, use, limits.

Historical activity is complete when either the available events are imported accurately without
disproportionate complexity, or it is deferred and the limit is documented. Fuller attachment
downloads do not block a release.

---

## 37. Architectural summary

```mermaid
flowchart TD
  github["GitHub"] --> gh["gh"]
  gh --> migrator["napkid migrator"]
  migrator --> core["napkid core"]
  core --> workspace["napkid workspace"]
  desktop["napkid app"] --> core
```

The migrator reads from GitHub and writes napkid's own format through napkid's own core. The app
stays offline and knows nothing of GitHub.

In order of priority:

1. an accurate migration of the current state;
2. every comment that can be read;
3. a valid and portable workspace;
4. attachment downloads, as best effort;
5. historical activity, optionally.

A reliable migrator of the current state is worth more than a complicated, unreliable
reconstruction of history.

---

## Appendix A. Changes from the draft

The draft (version 1.0) was written before the repository was looked at and said so. These are the
changes the review brought, by section. Wording was also brought into the style of the other
documents (ASCII, mermaid diagrams, the name written `napkid`); that is not listed.

| Section | Draft | Now | Why |
|---|---|---|---|
| 0 | - | New: how this document stands to spec.md | Two specifications need an order of precedence |
| 2.6 | No fabricated history | Adds: issues are not created through the core with its clock set back | The session stamps every revision with its clock; a revision is a full copy of the file |
| 3 | A list of things to inspect | A table of where they are | The inspection is done |
| 4.3 | - | Adds: showing imported GitHub activity inside the app | Follows from 18.5 |
| 5.1 | "Node.js LTS"; workspace generation by "existing napkid core" | The pinned line; names the bundler and the built-in `fetch` | The core is TypeScript source with imports that Node.js cannot resolve by itself, so the program is bundled |
| 5.2 | An illustrative tree, tests "by the repository's conventions" | The same tree with a place for the text pass; tests beside the code | The convention is known now |
| 5.3, 5.4 | Rules | Rules, with the checks that enforce them | Nothing enforced the offline rule outside the running app |
| 5.5 | Five possible changes to the core | One function, `populateWorkspace`, and two exports | The public API cannot set `created_at`, extra keys, update IDs, or marker attributes; the functions that can are internal |
| 6.5, 21, 22 | A staging directory beside the destination, then a rename that does not replace | The destination is created exclusively and written in place; `config.yaml` last | A rename replaces an empty directory on POSIX; renaming a tree that was just written is fragile on Windows; the core needs its root to exist; an exclusive create is atomic everywhere |
| 7.1 | - | `.cmd` and `.bat` are refused | They cannot be started without a shell |
| 7.4 | - | `gh` is started with its prompts switched off | The program never asks (6.7), so neither may `gh` |
| 7.7, 28.5 | Read-only as a rule | Read-only by a fixed list of invocations and constant queries, with a test | A rule that a test can hold |
| 6.6 | A dry run need not read optional history to the end | As built, it reads the changes of status as a migration does | So that it says of the times of completion what a migration would |
| 8.1 | - | Adds: the items are asked for in both states, archived and not | Left to itself GitHub lists only those that are not archived |
| 8.5 | Honor what an answer says about when to come back | A fixed pause after a rate limit | `gh` does not pass on the header that says it |
| 10.2, 12.2, 12.3, 13.2 | The usual names, recognized "conservatively" and "where that is safe" | The names, and how they are compared | Built in M2 ([ADR 0030](adr/0030-baseline-migrator-open-points.md)) |
| 12.1, 13.1 | "Preserve display names and colors where practical" | The ID rule, names of at most 40 characters, a table from named colors to `#RRGGBB` | What the configuration schema accepts |
| 13.4, 14.1 | "Hide or disable" | `mode: off` | The setting that exists |
| 14.2 | "Apply napkid's tag rules" | The rules, and what happens to a label that breaks one | 50 characters, no comma, no line break; compared exactly |
| 15.1 | IDs from "existing core logic where practical" | IDs 1 to N in import order, checked by the core | References to attachments hold the ID, so it must be known before the text is written; spec.md 6.7 lets other programs choose IDs |
| 15.2 | "Use existing metadata conventions if appropriate" | A `github` mapping, as a key napkid does not know | Unknown keys survive every edit byte for byte (INV-2); spec.md 6.7 names this route for importers |
| 15.4 | "A deterministic order where practical, for example by source identity" | By time of creation, then by source ID; the same order in the columns | The oldest issue gets ID 1, and a column reads in the order the work came in |
| 16.2 | GitHub's rendering is not reproduced | Adds: raw HTML is shown as text and remote images are not fetched; the report counts the issues with raw HTML | Rules of the app (spec.md 14.4) that decide how an imported issue reads |
| 16.3 | "Use the serializer; escape if required" | Four named changes, each reported | W4 refuses an open code fence and a marker line |
| 16.4 | - | New: titles longer than 200 characters | GitHub allows longer titles than napkid |
| 17.3 | An `author` attribute if compatible, else visible text; example with `kanban:` markers and an author in the heading | Both, by the owner's decision; the example as the core writes it | Markers are `napkid:`; the heading is made from `at` and is not content; an unknown attribute survives but is not shown |
| 17.4 | "Preserve comment identifiers where practical" | The node ID of the comment is the update ID | Any ID without a double quote is valid |
| 17.5 | "Preserve edit metadata where supported" | `edited_at` | It is a native attribute |
| 18.4 | - | Adds: a change of status names the statuses as text, as they were called then | Seen against GitHub in M1; it decides which events can give a time of completion |
| 18.3 | - | Adds: a change whose project GitHub does not name is one of another project | The project that is migrated can be read |
| 18.5 | An `imported-events.jsonl` beside the revisions, shown by a small extension | No second kind of history; events feed `completed_at` and the JSON report; which change gives the time, and the reasons when none does | Activity is computed from revision metadata only; anything shown in the app is a change of format and app. The rule was built in M4 ([ADR 0032](adr/0032-historical-activity-open-points.md)) |
| 18.8 | - | New: when and how the changes are read | Built in M4, on what the spike of M1 showed |
| 18.6 | A first native revision | Source `external`, event `issue_created`, time of the migration | What spec.md 9.3 defines for a file without history; `migration` means a bulk change of the configuration (spec.md 7.7) |
| 19.2, 26.2 | `.kanban/` | `.napkid/` | The name of the directory |
| 19.4 | An import-time value "if required" | `completed_at` and `archived_at` get the time of the migration when GitHub gives none, which for `archived_at` is always | A completed status without `completed_at` is a warning on the board; GitHub records no time of archiving |
| 20.2 | Rewrite Markdown references | Also `<img>` elements of downloaded attachments | Raw HTML is shown as text |
| 20.2, 20.4, 20.6 to 20.9 | Rules in general terms, values "chosen in M3" | The forms that are recognized, the hosts, the limits, and that no credentials are sent | Built in M3 ([ADR 0031](adr/0031-attachments-open-points.md)), on what the spike of M1 showed |
| 23 | A list of properties | The same, as what opening through the core must show; the counter of IDs is read before opening | There is no validator apart from opening; opening is what the app does, and it corrects the counter |
| 24.5 | Four exit codes | The same, with what counts as "invalid arguments" | A script has to tell a wrong call from a failed run |
| 26.3 | Contents of the report | Adds: the changes made for napkid (texts, names, titles, labels) | Every adjustment of 12.1, 14.2, 16.3, and 16.4 has to be visible |
| 29, 31 | - | No test skips itself on a system; coverage floors of the core; fixtures without private content; one test with a real process | Rules of the repository |
| 22.4, 28.4 | - | Adds: a closed terminal ends the run like Ctrl+C; output that nobody reads does not end it; what has the form of a token is taken out of what the CLI says | Built in M5 ([ADR 0033](adr/0033-migrator-hardening-and-distribution-open-points.md)) |
| 30.2, 30.3 | `pnpm --filter ... dev`; "a compiled CLI" | Build, then run; one bundled file, with its notices, under the version of the app, and with a look at the Node.js it runs under | The source cannot be run unbundled; the file is handed out by itself |
| 34 | A README | A README and a page of the user documentation; adds the color table and how HTML and remote images look | The repository has user documentation; 12.1 and 16.2 |
| 30.5 | "Use independent release artifacts" | One more file of the napkid release, under its version and tag | The owner's decision of 2026-12-02. The release workflow expects an exact set of files and has one job that may write |
| 31.9 | - | New: a smoke test of the built file | The one file is the program a user gets |
| 32 | Phases 0 to 5 | M0 to M5; the review of Phase 0 is part of M0 | spec.md has phases 0 to 7 of its own |
| 33 | Scenarios A to M | MIG-A to MIG-M | spec.md 18.5 uses the bare letters in test titles |

Not changed in substance: sections 1, 2.1 to 2.5, 4.1, 4.2, 6.1 to 6.4, 6.7, 7.2, 7.3, 7.5,
7.6, 8.2 to 8.4, 8.6, 9, 10.1, 10.3, 10.4, 11, 12.4 to 12.6, 13.3, 14.3, 15.3, 16.1, 17.1, 17.2,
17.6, 17.7, 18.1, 18.2, 18.7, 19.1, 19.3, 19.5, 20.1, 20.3, 20.5, 20.10 to 20.12, 24.1 to 24.4,
25, 28.1 to 28.4, 28.6, 35, 36, 37.

---

## Appendix B. Open questions for the owner

1. The release (M5). Recommended: the bundle is one more file of the napkid release, under the
   same version and tag, so that napkid 1.0.0 holds both ([30.5](#305-releases)). Then the release
   workflow still has one job that may write, and "which schema does it write" has one answer per
   release. The alternative is a tag and a workflow of its own, which lets the migrator be released
   without the app.

   Answered by the owner on 2026-12-02: with the app, as recommended.
2. Historical activity (M4). Whether to build it at all is decided with the results of the spike of
   M1. [18.5](#185-revisions-are-not-events) is the recommended shape.

   The spike showed ([note](notes/2026-12-01-migrator-spike-second-runs.md#history)): GitHub has
   the changes of status of an issue, each with its time and its project, and they hold the names
   of the statuses as they were then. Recommended: build it, after M2 and M3, with one rule added
   to 18.5. The time of a change becomes `completed_at` only when the change went to the name that
   the status of the item has today; otherwise the fallback of [19.4](#194-lifecycle-times) applies
   and the report says so. In one real project that gave a true time for 14 of 15 issues. In
   another, whose status field had been reshaped, it gave one for 4 of the 5 issues that still had
   a status, of 15 that were asked; no change ever went to another status that still exists.

   Built in M4, in that shape, after the owner asked for the next phase on 2026-12-01
   ([ADR 0032](adr/0032-historical-activity-open-points.md)). The record is Proposed until the
   owner has read it.
