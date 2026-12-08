# napkid - V1 Product and Technical Specification

| | |
|---|---|
| Status | Development-ready |
| Spec version | 1.2 (refined from the 1.0 draft; see Appendix A) |
| Repository | github.com/faboshka/napkid |
| Application | napkid - offline Markdown Kanban. Your issues. Your files. Your board. |
| Platforms | Windows, macOS, Linux |
| Architecture | Electron + React + Node.js core + strict TypeScript |
| Storage | Local-first, Markdown and YAML files, no database |
| Distribution | Manual installation from GitHub Releases |

## Contents

- 0. About this document
- 1. Product overview
- 2. Terminology
- 3. Invariants
- 4. Architecture
- 5. Workspace on disk
- 6. Issue file format
- 7. Workspace configuration
- 8. Issue operations
- 9. History
- 10. Persistence and recovery
- 11. External changes
- 12. User interface
- 13. IPC contract
- 14. Security and offline operation
- 15. Performance
- 16. Cross-platform behavior, packaging, distribution
- 17. Dependency policy
- 18. Testing strategy
- 19. Tooling and CI
- 20. Documentation
- 21. Development phases
- 22. Provisional decisions
- 23. V2 candidates
- 24. Definition of done
- Appendix A. Review notes: changes from the draft
- Appendix B. Open questions for the owner

---

## 0. About this document

### 0.1 Purpose

This document defines what napkid V1 does, how its data is stored, which guarantees it gives, how it is
built, and how it is verified. It is the single source of truth for V1 behavior.

### 0.2 Requirement language

- MUST / MUST NOT: required for V1.
- SHOULD: expected unless there is a recorded reason not to.
- MAY: optional.
- Provisional: a recommended default that a focused spike has to confirm. The outcome is recorded as an
  ADR (section 20.4). Section 22 lists all provisional decisions.
- Deferred: explicitly outside V1 (sections 1.3 and 23).

### 0.3 Precedence and change control

1. Invariants (section 3) win over everything else.
2. The rest of this spec wins over implementation convenience.
3. If the spec is silent, choose the simplest behavior that keeps the invariants, and record it.

Agreed behavior changes only through an explicit edit of this document, made in the same change as the
code and backed by an ADR. Implementation details may change freely as long as behavior, data
portability, and safety requirements stay satisfied.

### 0.4 Conventions

- Documentation uses ASCII characters only, unless a non-ASCII character is unavoidable.
- Diagrams are written in mermaid.
- `workspace/` means the root directory of an open workspace.
- Version numbers named here are the current lines as of 2026-11. They are informative; exact versions
  are chosen and pinned at install time.

---

## 1. Product overview

### 1.1 Concept

napkid manages a Kanban board backed by a local directory. One workspace directory is one board. Each
issue is one Markdown file with YAML frontmatter (metadata), a description, and a chronological list of
updates. The app is a graphical front end for those files; the files stay readable and editable with any
other tool. There is no server, database, account, or network dependency.

### 1.2 Goals

| ID | Goal | Meaning |
|---|---|---|
| G1 | Local-first | All data is local. Every feature works offline. |
| G2 | Portable workspaces | Copying the workspace directory to another computer or OS carries everything: issues, configuration, attachments, history, archive, trash. No machine-specific paths. |
| G3 | Human-readable storage | Markdown and YAML are the authoritative representation. No proprietary store is needed to interpret a workspace. |
| G4 | Simple issue management | Create, move, reorder, edit, update, review history, archive, restore, trash, permanently delete. |
| G5 | Data integrity | External changes are never silently overwritten; existing content is never silently discarded; destructive actions need confirmation. |
| G6 | Maintainable architecture | Established libraries for hard general problems, no speculative abstractions, no heavy frameworks of little value. |

### 1.3 Non-goals for V1

Collaboration and accounts:
- Multi-user or real-time collaboration, user accounts, authentication.
- Cloud sync, hosted backend, background cloud backup, native integration with Git hosting services.
- Editing one workspace from several app instances or machines at the same time.

Platform and distribution:
- Mobile apps, browser deployment, multiple application windows.
- Automatic updates, update checks, update notifications, telemetry, analytics, error-report uploads.

Features:
- Full-text search, saved filters, filter presets, query languages.
- Custom field types, plugins, workflow automation, issue dependencies, issue-aware cross-references.
- WYSIWYG editing, side-by-side editor, interactive task-list checkboxes in preview.
- Tag colors, tag descriptions, hierarchical tags, tag administration screens.
- Inline editing on cards, WIP limits, swimlanes.
- Spellcheck (section 14.5 explains why), localization of the UI (English only).
- Remote attachment fetching, versioning of binary attachment contents.

Engineering:
- Database-backed primary storage or a secondary index cache.
- A read-only workspace mode: a workspace either opens for editing or does not open.
- A general schema-migration engine (section 7.9).
- Automatic pruning or compaction of issue history; automatic permanent deletion of anything.
- Board virtualization, unless measurements at the target scale (section 15) require it.

These are the non-goals of the app. The GitHub migrator (6.7) is a separate program; what it does
and does not do is in [github-migrator-spec.md](github-migrator-spec.md).

---

## 2. Terminology

| Term | Definition |
|---|---|
| Workspace | A directory holding the files and metadata of one board. |
| Issue | A uniquely identified item stored in one Markdown file. |
| Active issue | An issue in the workspace root. Eligible for the board. A completed issue stays active until archived. |
| Archived issue | An issue moved out of the board for organization. Still managed: it stays compatible with the current configuration. |
| Trashed issue | An issue the user chose to remove. Kept for recovery, but not maintained against configuration changes. |
| Revision | An immutable snapshot of an issue file plus metadata, stored in history. |
| Update | A timestamped Markdown entry inside an issue, written by the user. Not the same as a revision. |
| Activity | System-derived list of what changed, computed from revision metadata. Not the same as updates. |
| Draft | Unsaved editor content. Not committed data; creates no revision. |
| Region | An independently editable part of an issue file: one frontmatter field, the description, or one update. |
| Problem | A file the app cannot safely manage. Excluded from the board and listed in Workspace Problems. |
| Warning | A valid issue with something to fix. Stays on the board with a badge. |
| Transaction | A journaled group of file changes that is applied completely or not at all. |

---

## 3. Invariants

These are the guarantees the rest of the design exists to keep. Every invariant MUST be covered by at
least one automated test that names it (for example `INV-5` in the test title).

| ID | Invariant |
|---|---|
| INV-1 | No silent overwrite. The app never replaces content it has not seen. Every write is conditional on the state the change was based on. |
| INV-2 | No silent loss. Content the app does not understand (unknown frontmatter keys, text outside managed regions, unknown marker attributes, YAML comments) survives edits. |
| INV-3 | Reads do not write. Opening, viewing, filtering, and sorting never modify issue files. Issue files change only through a user action, crash recovery, or automatic archiving, and every such change is recorded. |
| INV-4 | Acknowledged means durable. Success is reported only after the operation is durably committed. |
| INV-5 | All or nothing. After a crash at any point, each interrupted operation ends up fully applied or fully absent. If neither can be reached safely, the workspace stays closed for editing and says why. |
| INV-6 | Head matches file. After every change committed by the app, the newest revision of an issue is byte-identical to its issue file. |
| INV-7 | History is append-only. Revisions are never changed or removed, except when the whole issue is permanently deleted. |
| INV-8 | IDs are never reused, including after archive, trash, or permanent deletion. |
| INV-9 | Nothing is deleted automatically. Only a confirmed permanent deletion removes issue data. The documented exceptions are pruning of configuration history and cleanup of drafts that were saved or discarded. |
| INV-10 | Stays inside the workspace. Managed file operations never touch a path outside the workspace root and never follow symbolic links. |
| INV-11 | Offline and contained. The app starts no outbound network request. The renderer has no Node.js or filesystem access. |
| INV-12 | Portable. Workspace files contain no absolute or machine-specific paths. A copied workspace opens on every supported OS. |
| INV-13 | Failures are visible. Malformed files, failed operations, and pending recovery are shown to the user, never skipped quietly. |
| INV-14 | Single writer. At most one napkid instance has a workspace open for editing. |

---

## 4. Architecture

### 4.1 Technology stack

| Layer | Choice | Notes |
|---|---|---|
| Desktop runtime | Electron, current stable major | 45.x as of 2026-11. Stay within the supported majors. |
| Language | TypeScript 7.x, strict | See 4.6. |
| Renderer | React 19 | |
| Build | electron-vite 6 (Vite) | |
| Package manager | pnpm 11, workspaces | |
| Frontend state | Zustand | |
| Styling | Tailwind CSS 4 | |
| UI components | shadcn/ui (copied into the repo) | |
| Icons | Lucide | |
| Runtime validation | Zod 4 | |
| Markdown editor | CodeMirror 6 | |
| Markdown rendering | react-markdown + remark-gfm | |
| YAML | `yaml` package, Document API | Provisional (P2). |
| Drag and drop | dnd-kit | Provisional (P1). |
| File watching | chokidar 5 or `fs.watch` | Provisional (P4). |
| Diff view | `@codemirror/merge` or `diff` | Provisional (P7). |
| Packaging | electron-builder | Provisional (P6). |
| Lint and format | Biome 2 | See 19.1. |
| Unit and integration tests | Vitest 5, fast-check | |
| Component tests | React Testing Library | |
| End-to-end tests | Playwright (`_electron`) | |
| Persistence | Markdown and YAML files | |
| Database | None | |

All production dependencies go through the review in section 17.

### 4.2 Processes

```mermaid
flowchart LR
  subgraph R ["Renderer (sandboxed, no Node)"]
    UI["React UI + Zustand"]
  end
  subgraph P ["Preload (contextBridge)"]
    API["window.napkid typed API"]
  end
  subgraph M ["Main process (Node)"]
    IPC["IPC handlers + validation"]
    CORE["packages/core WorkspaceSession"]
  end
  FS[("Workspace directory")]
  UI --> API
  API --> IPC
  IPC --> CORE
  CORE --> FS
  CORE -. events .-> IPC
  IPC -. events .-> UI
```

Main process: workspace open and close, all filesystem access, persistence, validation, history,
attachments, watching, locking, recovery, native dialogs, application lifecycle, IPC handling.

Preload: exposes a small, typed API to the renderer through `contextBridge`. It MUST NOT expose Node.js,
`ipcRenderer` itself, or any generic filesystem call.

Renderer: board, cards, issue views, editor, tabs, drafts, filters, sorting, dialogs, loading and error
states. It MUST NOT read or write workspace files.

### 4.3 Packages and dependency rules

```mermaid
flowchart TD
  main["apps/desktop (main)"] --> core["packages/core"]
  main --> contracts["packages/contracts"]
  preload["apps/desktop (preload)"] --> contracts
  renderer["apps/desktop (renderer)"] --> contracts
  core --> contracts
  migrator["apps/migrator"] --> core
  migrator --> contracts
```

| Package | Contains | Must not depend on |
|---|---|---|
| `packages/contracts` | DTOs, IPC channel definitions, Zod schemas, error codes | Electron, React, Node.js filesystem APIs, the migrator |
| `packages/core` | Domain logic, parsing, persistence, transactions, history, configuration, lifecycle | Electron, React, DOM, the migrator |
| `apps/desktop` | Electron main and preload, React UI, renderer state | The renderer must not import `packages/core`; no part of it imports the migrator |
| `apps/migrator` | The GitHub migrator, a command-line program ([github-migrator-spec.md](github-migrator-spec.md)) | Electron, React, the desktop app |

Forbidden imports: renderer -> core, core -> desktop, contracts -> desktop, contracts -> core, and
desktop, core, or contracts -> migrator.

The app, the core, and the contracts start no other program and open no connection (14.1). Outside
their tests they import no built-in module that does either. The migrator is the only code in the
repository that may ([ADR 0027](adr/0027-github-migrator-in-the-repository.md)).

These rules MUST be enforced automatically: by package manifests where possible (core and contracts do
not list Electron or React), and by a lint rule or architecture test for the renderer -> core case
and for the modules and functions that reach out of the process.

### 4.4 Core design rules

- The core exposes a `WorkspaceSession` created by opening a workspace. There is no module-level mutable
  state; the main process holds one session at a time.
- The core receives its side-effecting dependencies from outside: filesystem (10.1), clock, random ID
  source, logger. Tests replace them, so time and IDs are deterministic.
- All mutations and all reconciliation of external changes run through one operation queue per session,
  one at a time. Nothing else writes to the workspace.
- The core reports results as typed values and typed errors with stable codes (13.4). It emits typed
  events for changes.
- The core runs under plain Node.js in tests. In V1 it runs in the Electron main process. Because it has
  no Electron dependency it can move to a utility process later if profiling shows main-thread stalls.

### 4.5 Repository layout

```text
napkid/
  apps/
    desktop/
      src/
        main/            index, ipc/, lifecycle/
        preload/         index
        renderer/        app/, features/{board,issues,history,archive,trash,workspace}/,
                         components/, stores/, lib/
      e2e/               Playwright tests
      package.json
    migrator/            the GitHub migrator (github-migrator-spec.md)
  packages/
    core/
      src/               issues/, markdown/, workspace/, history/, attachments/,
                         lifecycle/, persistence/, errors/
      package.json
    contracts/
      src/               issues, workspace, history, ipc, errors
      package.json
  docs/                  see section 20
  .github/workflows/
  pnpm-workspace.yaml
  package.json
  tsconfig.base.json
```

This is a guideline. Directories are created when first needed, not up front. Code is organized by
feature; avoid layered boilerplate where a simpler structure does the job.

### 4.6 TypeScript configuration

Strict TypeScript everywhere. Baseline:

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noFallthroughCasesInSwitch": true,
    "noImplicitOverride": true,
    "noImplicitReturns": true,
    "useUnknownInCatchVariables": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true
  }
}
```

- No `any` and no type assertions without a short justification next to them.
- Each package and each Electron target (main, preload, renderer) is type-checked with the right
  environment types: the renderer project MUST NOT see Node.js types.
- `exactOptionalPropertyTypes` interacts with schema-inferred optional types. Decide the convention for
  optional fields once, early, and record it as an ADR.

### 4.7 Build and bundling rules

- No native Node.js addons in V1. Adding one needs an ADR, because it brings per-platform rebuilds and
  packaging risk.
- Main, preload, and renderer are fully bundled. The packaged app ships without `node_modules`, so
  packaging does not depend on the package manager's directory layout. Workspace packages are consumed
  as source.
- The preload script is a single bundled CommonJS file (a requirement of sandboxed preloads). It imports
  only from `electron`.
- pnpm blocks dependency install scripts by default. Electron's install script (and any other that is
  really needed) MUST be allowed explicitly in `pnpm-workspace.yaml`; nothing is allowed wholesale.
- Scripts in `package.json` MUST work on Windows, macOS, and Linux (no shell-specific syntax).
- A real packaged build MUST be produced and launched in Phase 0, not left to the end.

---

## 5. Workspace on disk

### 5.1 Layout

```text
workspace/
  000001.md                    active issue
  000002.md
  attachments/
    000001/
      diagram.png
  .napkid/
    config.yaml                workspace configuration (section 7)
    state.json                 internal state (5.4)
    lock                       exists while an instance has the workspace open (10.8)
    .gitignore                 ignores lock and recovery/
    history/
      000001/
        000001.md              revision snapshot
        000001.json            revision metadata
    config-history/
      000001.yaml
      000001.json
    archive/
      000042.md
      attachments/
        000042/
    trash/
      000051.md
      attachments/
        000051/
    recovery/
      drafts/
      transactions/            journals and staged content of interrupted operations (10.4)
      staging/                 single files on their way into place (10.3)
      set-aside/               content of operations the user gave up on (10.5)
```

Directories are created when first needed. Empty attachment directories are not required.

The board index contains active issues only. Archive and trash are physically separate and are read only
when their views are opened or an operation needs them. History always stays in `.napkid/history/`,
whatever the lifecycle state of the issue.

### 5.2 What the app recognizes in the root

- Issue candidate: a regular file directly in the root whose name matches `^[0-9]+\.md$`, with the
  extension in any letter case.
- Canonical name: the ID zero-padded to at least six digits (`000042.md`; `1234567.md` for larger IDs).
- A digit-named file that is not canonical (`42.md`, `0000042.md`, `000042.MD`) is a Problem. It is
  not renamed.
- `attachments/` and `.napkid/` are reserved.
- Everything else in the root (other files, other directories, dotfiles) is ignored: not indexed, not
  modified, not reported. A workspace can therefore live inside a notes folder or a git repository.
- A symbolic link at any managed path is a Problem and is never followed.

### 5.3 Issue identity

- Every issue has a unique positive integer ID. The title is not part of its identity.
- The ID appears in the filename and in the frontmatter; they MUST match.
- IDs are never reused (INV-8).
- The app MUST detect duplicate IDs, filename and frontmatter mismatches, invalid IDs, and name
  collisions, and MUST NOT overwrite an existing issue file when creating or moving one.

### 5.4 state.json

```json
{ "format": 1, "workspace_id": "4c1f0c9e-5a0b-4d39-9c53-2f0d8b7e61aa", "next_id": 154 }
```

- `next_id` is the next ID to allocate. It only grows.
- Allocation is part of the creation transaction: an ID is consumed exactly when creation commits. The
  names in the workspace are looked at again at that moment, as on open, so an ID that another program
  has put to use since is skipped.
- On open: `next_id = max(next_id, highest ID seen + 1)`, where "seen" covers file names in the root,
  archive, and trash, and directory names in history. This also accepts issues created by hand (6.7).
- If `state.json` is missing or unreadable it is rebuilt the same way and a warning is logged. Known
  limitation: if the file is lost, the ID of a permanently deleted issue could be handed out again.
- `workspace_id` identifies the workspace independent of its path.

### 5.5 Text encoding and line endings

- Files are UTF-8. A byte-order mark is accepted and kept. Invalid UTF-8 is a Problem.
- New files use LF. An existing file keeps its line-ending style when edited (a CRLF file stays CRLF).
- Files end with exactly one newline when written by the app. An existing file that ends differently
  keeps its ending unless the edit itself is at the end of the file.
- Mixed line endings are edited as they are: every existing line keeps its ending, and text the app
  adds uses the ending that most lines of the file have (LF when there is no majority). A carriage
  return that is not followed by a line feed is content, not a line ending.

### 5.6 Version control and sync folders

- Creating a workspace writes `.napkid/.gitignore` containing `lock` and `recovery/`, so a workspace can
  be committed without machine state. Whether history is committed is the user's choice.
- The whole directory, including `.napkid/`, is the workspace. Copying only the Markdown files loses
  history, archive, trash, and configuration.
- On Windows, user folders such as Documents are often redirected to a sync service, so a workspace
  placed there is a synced folder. The documentation recommends a plain local folder.
- Folders synced by a third-party tool work only with one writer at a time. Conflict copies created by
  such tools do not match the issue name pattern and are ignored. Behavior on network filesystems is
  not guaranteed.

### 5.7 Creating a workspace

The user picks a directory and a name. The app creates `.napkid/` with `config.yaml` (defaults from
section 7), `state.json`, and `.gitignore`. No sample issues.

- A directory that already contains `.napkid/` is opened, not re-created.
- A non-empty directory needs confirmation. If it already contains digit-named `.md` files the dialog
  says they will be treated as issue candidates.
- `config.yaml` is written last. A `.napkid/` without it is an unfinished creation, not a workspace:
  creating a workspace in that directory completes it and keeps a valid `state.json` it finds.

### 5.8 Opening a workspace

1. Validate the path: exists, is a directory, is not a symbolic link, is readable and writable, contains
   `.napkid/config.yaml`.
2. Read the configuration and check `schema_version`. Newer than supported: refuse, write nothing (7.9).
3. Acquire the workspace lock (10.8).
4. Recover unfinished transactions (10.5). If recovery cannot finish, do not open for editing; show the
   recovery screen.
5. Validate the configuration fully. Invalid: do not open; show the validation errors.
6. Load `state.json`, rebuilding it if needed.
7. Scan the root, build the in-memory index of active issues, collect Problems and Warnings.
8. Start watching (11.2).
9. Show the board. Then evaluate automatic archiving (8.9) and offer recoverable drafts (10.7).

Archive and trash contents are not parsed during opening.

### 5.9 Recent workspaces and switching

- The app keeps a list of recently opened workspaces (path, name, last opened) in application-local
  preferences, never inside a workspace.
- One workspace is open at a time. Switching does not need a restart.
- The window shows a recent workspace by its name, its folder, and the folder that one is in. The
  full path stays in the main process (14.4).
- Switching, closing, or quitting with unsaved drafts asks Save / Discard / Cancel (12.9). Emergency
  draft backups do not replace that question.

---

## 6. Issue file format

This section is the public contract for anything that reads or writes issue files, including other
tools and people editing by hand.

### 6.1 Example

```markdown
---
id: 42
title: "Implement export functionality"
status: in-progress
rank: "a0V"
priority: high
due_date: "2026-12-01"
tags:
  - backend
  - export
created_at: "2026-11-12T09:00:00Z"
updated_at: "2026-11-12T11:30:00Z"
---

## Description

<!-- napkid:description:start -->

Implement Markdown workspace export.

The export should include:

- Issues
- Attachments
- Workspace configuration

<!-- napkid:description:end -->

## Updates

<!-- napkid:updates:start -->

<!-- napkid:update:start id="3f2b6c1e-8a57-4c1d-9b1e-0d6f5a2c7e41" at="2026-11-12T10:00:00Z" -->

### 2026-11-12 10:00 UTC

Initial implementation started.

<!-- napkid:update:end -->

<!-- napkid:updates:end -->
```

### 6.2 Frontmatter fields

| Field | Type | Presence | Set by | Notes |
|---|---|---|---|---|
| `id` | integer >= 1 | required | app, at creation | Immutable. Equals the filename. |
| `title` | string | required | user | One line, 1 to 200 characters after trimming, counted in Unicode code points. |
| `status` | string | required | user | A status ID from the configuration. |
| `rank` | string | required (see 6.7) | app | Manual ordering key (8.4). |
| `created_at` | UTC timestamp | required (see 6.7) | app | Immutable. |
| `updated_at` | UTC timestamp | required (see 6.7) | app | Set on every committed change except rank-only changes. |
| `priority` | string | optional | user | A priority ID from the configuration. |
| `due_date` | `YYYY-MM-DD` string | optional | user | A calendar date with no timezone. |
| `tags` | list of strings | optional | user | See 7.6 for tag rules. |
| `completed_at` | UTC timestamp | lifecycle | app | Present while the issue is in a completed-category status. |
| `archived_at` | UTC timestamp | lifecycle | app | Present only while archived. |
| `unarchived_at` | UTC timestamp | lifecycle | app | Time of the most recent unarchive. |
| `trashed_at` | UTC timestamp | lifecycle | app | Present only while trashed. |
| `restored_at` | UTC timestamp | lifecycle | app | Time of the most recent restore from trash. |

### 6.3 Frontmatter rules

- The frontmatter is the first block of the file, delimited by `---` lines, parsed as YAML 1.2. It is
  a mapping written one key per line.
- Unknown keys are preserved through edits and are not shown in the UI. YAML comments and the existing
  key order and formatting are preserved for everything the edit does not touch. A comment inside a
  value that an edit replaces, or on an entry or list item that it removes, goes with it.
- Optional fields with no value are omitted, not written as `null`. An absent optional field and an
  explicit `null` are read the same way.
- The app writes strings that could be misread (titles, dates, timestamps, ranks) in double quotes.
- Timestamps are UTC, ISO 8601, second precision, with a `Z` suffix. They are shown in local time.
  On reading, a fraction of a second is accepted and ignored.
- Due dates are date-only and are never given an implicit timezone. "Overdue" compares against the
  local current date.
- `id` must be an integer no larger than the largest exactly representable integer, written in plain
  decimal digits (leading zeros are accepted). Other numeric forms (floats, strings, signs, other
  bases) are invalid.
- For the text fields (`title`, `status`, `priority`, `rank`, `due_date`, the timestamps, and each
  tag), an unquoted value that YAML types as a number or a boolean is read as the text that was
  written.

### 6.4 Body structure and markers

Managed regions are delimited by marker lines. A marker is a whole line, starting in the first column,
with optional trailing whitespace, outside any fenced code block:

```text
<!-- napkid:description:start -->
<!-- napkid:description:end -->
<!-- napkid:updates:start -->
<!-- napkid:updates:end -->
<!-- napkid:update:start id="ID" at="TIMESTAMP" [edited_at="TIMESTAMP"] [deleted_at="TIMESTAMP"] -->
<!-- napkid:update:end -->
```

- Spaces and tabs inside a marker may vary. Its names, its attribute syntax, and the first column may
  not: a line that resembles a marker but is not one is text.
- A valid body has exactly one description region followed by exactly one updates region. Update blocks
  appear only directly inside the updates region and do not nest. An update needs a non-empty `id`
  that is unique within the file and a valid `at`; its other timestamps must be valid if present.
- The blank lines directly inside a region, next to its markers, are layout and not content.
- Attribute values are double-quoted. Unknown attributes on an update marker are preserved.
- Markers are authoritative. The `## Description` and `## Updates` headings, and the `### <date> UTC`
  line the app writes at the top of each update, are presentation only. The parser does not depend on
  them. The generated update heading is recognized by its pattern and is not part of the update content.
- Users may use any Markdown, including any headings, inside a description or an update. Headings are
  never treated as section boundaries. The preview may shift nested heading levels visually without
  changing the stored text.
- Text outside the managed regions (before the description, between the regions, after the updates,
  between update blocks) is preserved exactly and is not shown in the UI.

### 6.5 Parsing rules

- Fenced code blocks are tracked across the whole body: a fence opens with three or more backticks or
  tildes (indented at most three spaces) and closes with a fence of the same character at least as long.
  Marker-like text inside a fence is content, not structure. As in CommonMark, nothing but whitespace
  follows a closing fence, and a backtick fence does not open on a line with another backtick later on.
- Missing, duplicated, misordered, or unbalanced markers make the file a Problem (6.8). The app does not
  guess and does not rewrite such a file.
- The parser never throws on arbitrary input; it returns either a parsed issue or a structured reason.

### 6.6 Writing rules

The app edits the existing text in place; it does not regenerate a file from its in-memory model.

- W1 No-op identity: parsing a file and writing it back without changes yields identical bytes.
- W2 Locality: changing one region changes only that region, plus `updated_at` and the lifecycle fields
  the operation defines. Nothing else in the file moves or is reformatted.
- W3 Self-check: before commit, the new text is parsed again and must produce exactly the intended
  result. If it does not, the operation fails with `INVALID_MARKDOWN` and nothing is written.
- W4 Content check: text saved into a description or an update must have balanced code fences and must
  not contain a marker line outside a fence. Otherwise the save is rejected with an explanation.

### 6.7 Hand-written issue files

Creating an issue by writing a file is supported, so that scripts and other tools can add issues.

- Minimum valid file: frontmatter with `id`, `title`, and `status`; a filename that matches the ID; an
  ID not used anywhere else in the workspace.
- Tolerated absences, filled in memory and written on the app's next change to that issue (INV-3):
  - `rank`: the issue sorts at the top of its column.
  - `created_at`, `updated_at`: the file modification time is used.
  - Markers: if the body has no napkid markers at all, the whole body is the description. On the first
    change by the app, the body is wrapped in the standard structure as it is.
- A body with some markers but an invalid structure is a Problem, not tolerated.
- `next_id` moves past any ID introduced this way.
- Update blocks written by other tools may use any ID that is unique within the file and contains no
  double quote.
- This is also the route for import tools. An importer is a separate program that writes issue files
  into a workspace; it can keep source identifiers in extra frontmatter keys, which survive edits
  (INV-2). The app needs no importer of its own and no network access for it (INV-11). The GitHub
  migrator is such a program ([github-migrator-spec.md](github-migrator-spec.md)). For a program
  that writes a whole new workspace, the core has one function that does it, `populateWorkspace`
  ([ADR 0029](adr/0029-a-workspace-written-in-one-go.md)).

### 6.8 Problems and warnings

| Class | Effect | Cases |
|---|---|---|
| Problem | Not on the board, read-only in the app, listed in Workspace Problems, never repaired automatically | Unreadable file or invalid UTF-8; missing or invalid frontmatter; missing or invalid `id`, `title`, or `status` value type; filename and ID mismatch; non-canonical filename; duplicate ID (every file holding it); invalid marker structure; symbolic link; status ID not in the configuration |
| Warning | On the board with a badge, fully editable | A field required by configuration is missing; unknown priority ID; invalid `due_date`; invalid `tags` value; missing, invalid, or duplicate `rank`; lifecycle fields inconsistent with the status; attachment reference to a missing file; a title that is longer than 200 characters or not one line; an invalid timestamp; a priority that is not text |

- A Problem caused only by an unknown status can be fixed in the app by choosing a status. All other
  Problems are fixed outside the app; the Problems view offers to open or reveal the file.
- For a Warning on a field, the stored value is kept untouched until the user changes that field.
- When a file is repaired externally it is revalidated and returns to its normal place automatically.
- A duplicate ID is judged by file names: two files in the root that stand for the same ID, or a file
  in the root whose ID also exists in the archive or in the trash.
- A field that is switched `off` (7.3) raises no Warning.

---

## 7. Workspace configuration

### 7.1 config.yaml

```yaml
schema_version: 1

workspace:
  name: "Project Alpha"

fields:
  priority:
    mode: optional
    visibility: card_and_details
  due_date:
    mode: optional
    visibility: details_only
  tags:
    mode: optional
    visibility: card_and_details

statuses:
  default: backlog
  options:
    - { id: backlog, name: Backlog, category: active, color: "#8893A4" }
    - { id: todo, name: Todo, category: active, color: "#64748B" }
    - { id: in-progress, name: In Progress, category: active, color: "#D6A13C" }
    - { id: in-review, name: In Review, category: active, color: "#8B78C8" }
    - { id: done, name: Done, category: completed, color: "#399C75" }

priorities:
  default: null
  options:
    - { id: low, name: Low, color: "#64748B" }
    - { id: medium, name: Medium, color: "#5086D8" }
    - { id: high, name: High, color: "#D6A13C" }
    - { id: urgent, name: Urgent, color: "#D35D5D" }

archiving:
  automatic:
    enabled: true
    after_days: 30

configuration_history:
  max_revisions: 30
```

`max_revisions: null` means unlimited. Unknown keys in `config.yaml` are preserved.

The app changes `config.yaml` the way it changes an issue file (6.6): the text that is there is
edited in place. Comments, unknown keys, the layout, the line endings, and a byte-order mark stay.
A comment on an option that is deleted goes with it. Before anything is written the result is read
again and must say exactly the configuration that was asked for, with every unknown key still
there. A file the app cannot change that way is not reformatted: the change is refused, and the
message says to change the file by hand.

### 7.2 Validation

A configuration is valid only if all of the following hold. Changes are validated before commit.

- `schema_version` is supported.
- Status and priority IDs match `^[a-z0-9][a-z0-9-]{0,31}$`, are unique within their list, and never
  change after creation. Names are 1 to 40 characters. Colors are `#RRGGBB`.
- There is at least one status and at least one status in the `active` category.
- `statuses.default` names an existing status in the `active` category.
- `priorities.default` is `null` or names an existing priority.
- Field modes are `off`, `optional`, or `required`; visibilities are `details_only` or
  `card_and_details`.
- `after_days` is an integer from 1 to 3650. `max_revisions` is a positive integer or `null`.

### 7.3 Field modes and visibility

Applies to `priority`, `due_date`, and `tags`.

| Mode | Behavior |
|---|---|
| `off` | Hidden everywhere. Stored values stay in the files, are not used for filtering or sorting, and reappear when the field is enabled again. The visibility setting is kept but ignored. |
| `optional` | Available; may be empty. |
| `required` | Available. New issues must have a valid value, and the value cannot be cleared. Existing issues without a value stay usable and carry a Warning. |

Fixed fields: title is always required and always on cards; status is always required and decides the
column; description is always available in the issue view and optional; system fields are shown where
relevant and are never edited directly. There is no card-only visibility.

### 7.4 Statuses

- Each status has an ID, a name, a color, and a category (`active` or `completed`).
- Status order is the column order and is freely configurable; completed statuses need not come last.
- Renaming, recoloring, and reordering change only the configuration.

### 7.5 Priorities

- Ordered from lowest to highest. Each has an ID, a name, and a color.
- `default: null` means new issues start without a priority. If the field is `required` and the default
  is `null`, the creation form requires an explicit choice.

### 7.6 Tags

- Tags are plain strings: trimmed, 1 to 50 characters, no commas or line breaks. Identity is the exact
  string (case-sensitive). Duplicates within one issue are removed; order is kept.
- Known tags are derived from active issues, plus archived issues when a tag operation needs them.
- V1 features: add, remove, autocomplete (case-insensitive matching, pointing out tags that differ only
  by case), filter, rename a tag everywhere, merge tags everywhere.
- Rename gives a tag a name that no active or archived issue carries; a name that is in use is
  refused, and the message says to merge. Merge puts any number of tags into one, which may be a
  new one. Neither is offered while the field is switched off.
- Tags are listed without regard to case, so that tags which differ only by case stand together.

### 7.7 Changing configuration

| Change | Issue files rewritten |
|---|---|
| Rename workspace, status, or priority; recolor; reorder | None |
| Add a status or priority; change a default | None |
| Change a field mode or visibility | None |
| Change archiving or history-limit settings | None |
| Delete an unused status or priority | None |
| Delete a status in use | Active and archived issues with that status move to a replacement the user must choose |
| Delete a priority in use | Active and archived issues get a replacement, or lose the priority, as the user chooses |
| Change a status category | Active and archived issues in that status: to `completed` sets `completed_at` to now if absent; to `active` removes it |
| Rename or merge a tag | Active and archived issues carrying the tag (not a configuration change; no configuration revision) |

Rules for changes that rewrite issues ("bulk changes"):

- Trash is never touched. Trashed issues are checked when they are restored (8.10).
- Preflight: find every affected file. If an affected file is a Problem, or an affected issue has an
  unsaved draft, stop and report before changing anything.
- The whole change (configuration, configuration snapshot, every issue file, every new revision) is one
  transaction (10.4): it applies completely or not at all. Progress is shown; other writes wait.
- Each rewritten issue gets a revision with source `migration`, and a new `updated_at`.
- In the transaction the issue files come first, then `config.yaml`, then its snapshot. Should the
  change ever be given up half-way (10.5), no issue carries a status that does not exist.
- An affected file is a Problem when napkid cannot manage it and it can be read far enough to see
  that the change concerns it, in the root or in the archive. A file that cannot be read that far
  is passed by.
- An issue has an unsaved draft while one of its texts is in Write mode, changed or not, and while
  an emergency draft of it is on disk (as in 8.9). The window names the former.
- Active issues that a deleted status moves go to the top of the column of the replacement, in the
  order they had. When no rank fits there, the column gets new ranks (8.4), and the issues that
  were in it are rewritten with it, without a new `updated_at`. Archived issues keep their rank.
- An issue that enters a completed status through a replacement gets the time of the change as
  `completed_at` (8.9). A status that only changes its category keeps a time that is there.
- A status or a priority counts as in use when an active or archived issue file carries it, also
  while the field is switched off.
- A change is made from the version of the configuration the user saw. When the file is another
  one by then, nothing is saved (INV-1).

Saving a configuration that is identical to the current one does nothing.

### 7.8 Configuration history

- Every committed configuration change stores a snapshot in `.napkid/config-history/` as `NNNNNN.yaml`
  with a `NNNNNN.json` holding timestamp, source, and content hash.
- Retention: the newest `max_revisions` snapshots (default 30). Older ones are removed when a new one is
  saved. This is one of the two documented exceptions in INV-9.
- The UI is a simple list of versions with preview and restore. No activity timeline.
- A snapshot can be restored only if it is compatible with current data: every status and priority used
  by active and archived issues must exist in it. Otherwise the restore is refused with a list of what
  is missing. Restoring a snapshot never undoes earlier bulk changes to issues.
- The metadata holds `meta_version`, `revision`, `timestamp`, `source` (`application` or `external`),
  and `content_hash`. Numbers only go up, also after old snapshots were removed.
- A workspace gets its first snapshot when it is created. Whenever the newest snapshot is not the
  file (a change by another program, or a workspace from before there was a history), the file is
  recorded as it is, with source `external`: when the workspace opens, when the change is adopted,
  and at the latest before the next change of the app.
- "Used" covers every status and priority that an active or archived issue file carries, the ones
  the current configuration does not have included. The trash does not count.
- Restoring writes the file as it was and is a version of its own. A status whose category differs
  in the restored version brings the change to its issues with it (7.7).
- A snapshot whose content is not what its metadata recorded, or whose metadata cannot be read, is
  shown as damaged and is not restored.

### 7.9 Schema version

- V1 writes `schema_version: 1`. Issue files carry no version of their own.
- A workspace with a newer `schema_version` is not opened. Nothing is written, nothing is downgraded,
  and the message says a newer napkid is needed.
- No older schema exists, so V1 contains no schema-migration engine. The first release that changes the
  on-disk format MUST specify its migration then, build it on the bulk-change transaction, and take a
  recovery copy of what it rewrites first.

### 7.10 External edits to config.yaml

- Valid new content is adopted and recorded as a configuration snapshot with source `external`. No
  issue files are changed; issues whose status no longer exists become Problems (6.8).
- Invalid new content is not adopted. The last valid configuration stays in effect, configuration
  editing in the app is blocked, and the Problems view explains what is wrong.
- A file that is missing, and one written by a newer napkid, are treated like invalid content.
  Everything but changing and restoring the configuration works as before.
- A form in Settings that has unsaved changes when another configuration comes into effect says
  so and cannot be saved; its changes belong to a configuration that is gone.

---

## 8. Issue operations

### 8.1 Change model and conflicts

The renderer never sends a whole file. Every mutation is an intent the core applies to the file as it
currently is on disk:

| Intent | Carries | Conflict when |
|---|---|---|
| Set a field (title, status, priority, due date, tags) | New value and the value the user saw | The current value differs from both |
| Save description | New text and the hash of the description the draft started from | The current description hash differs |
| Add update | New text | Never |
| Edit, delete, or restore an update | Update ID, new text if any, hash of the update the user saw | The current update differs, or it no longer exists |
| Move or reorder | Target status and the neighbor issue IDs | The issue's status or rank changed since the user saw it, or a neighbor is gone |
| Lifecycle change | Issue ID and the file version the user saw | The issue is no longer where the user saw it |

- A conflict fails with `ISSUE_CONFLICT`, carries the current state, and writes nothing (INV-1).
- Changes elsewhere in the file, made by another tool, are kept automatically because the intent is
  applied to the current text. Example: the description changed externally and the user sets the
  priority in the app; both survive.
- Region hash: SHA-256 of the region text with line endings normalized to LF. File version: SHA-256 of
  the file bytes; used in events and caches.
- An intent that changes nothing creates no revision and does not touch `updated_at`.

### 8.2 Creation

- Entry points: a global New Issue action (uses the default status) and an Add Issue action on each
  column (uses that column's status).
- Validated: title, status, and every field the configuration marks `required`.
- A new issue goes to the top of its column.
- One transaction: allocate the ID, write the issue file, write revision 1, update `state.json`. A
  failed creation leaves no file and consumes no ID.

### 8.3 Editing and saving

| What | When it is saved |
|---|---|
| Status, priority, due date, tags | Immediately after a valid choice |
| Title | On Enter or when focus leaves the field; Escape reverts |
| Description | Explicit Save |
| New or edited update | Explicit Save |

- Metadata is edited in the issue view. Cards are read-only except for dragging.
- Archived and trashed issues are read-only in the app. To edit one, unarchive or restore it first.
- A failed save keeps the user's input and shows the error; nothing is reported as saved before it is
  committed (INV-4). A title that was refused is not sent again merely because the focus leaves the
  field; Enter tries again.
- Cancel in Write mode asks before it discards changed text.

### 8.4 Ordering and ranks

- Manual order is stored in `rank`, a base-62 fractional index (`0-9`, `A-Z`, `a-z`).
- Order within a column: `rank` ascending by plain code-unit comparison, ties broken by `id` ascending.
  Locale-aware comparison MUST NOT be used.
- The core computes ranks; the renderer only names the neighbors. Moving an issue normally changes only
  that issue.
- If a rank cannot be generated between two neighbors (equal ranks, a neighbor without a rank) or would
  exceed 48 characters, the core rebalances that column in one transaction, keeping the visible order:
  every issue of the column whose rank changes is rewritten and gets a revision with a `rank_changed`
  event.
- A card dropped where it already is changes nothing.
- Moving to another status updates status, rank, `completed_at` (8.9), and `updated_at`. A reorder
  within a column changes only `rank` and does not touch `updated_at`.
- The board updates optimistically while the move is committed; on failure it snaps back and says why.

Temporary sorting (session only, never changes ranks):

| Sort | Default direction | Issues without a value |
|---|---|---|
| Priority | Highest first | Last |
| Due date | Earliest first | Last |
| Last updated | Newest first | - |

Each sort can be reversed. Ties fall back to manual order.

Dragging cards is disabled while a temporary sort, a filter, or quick find is active, because the drop
position would be ambiguous. The UI says so. Status can still be changed in the issue view.

### 8.5 Updates

- An update has a unique ID (a random UUID), a creation time, Markdown content, and optionally
  `edited_at` and `deleted_at`. Updates are stored oldest first; new ones are appended. They are shown
  oldest first unless the other order is preferred or chosen (12.5); that is about the screen alone.
- Editing keeps the ID and creation time, sets `edited_at`, and marks the heading `(edited)`.
- Deleting leaves a visible tombstone; the content stays recoverable from history:

```markdown
<!-- napkid:update:start id="3f2b6c1e-8a57-4c1d-9b1e-0d6f5a2c7e41" at="2026-11-12T10:00:00Z" deleted_at="2026-11-12T12:00:00Z" -->

### 2026-11-12 10:00 UTC (deleted)

*This update was deleted.*

<!-- napkid:update:end -->
```

- Restoring a deleted update takes its content from the newest revision in which it was not deleted and
  removes `deleted_at`. If no revision holds that content, the restore is refused.
- Each create, edit, delete, and restore produces a revision.
- Deleting does not purge content from history. The user documentation must say so plainly.
- An edit, a deletion, and a restore carry the hash of the update as the user saw it. If the update is
  gone from the file or its text is another one, the change is a conflict (8.1) and writes nothing.
- An update needs text: an empty one is refused. A deleted update keeps its `edited_at` and cannot be
  edited until it is restored. Deleting a deleted update, restoring one that is not deleted, and an
  edit to the same text change nothing and create no revision.

### 8.6 Attachments

- An attachment belongs to exactly one issue and lives in that issue's attachment directory:
  `attachments/<id>/` next to the issue file, wherever the issue currently is (root, archive, trash).
- Markdown references are relative to the issue file and use forward slashes, so they stay valid through
  every lifecycle move: `![Screenshot](attachments/000042/screenshot.png)`.
- Ways to add: file picker, dropping a file on the issue view, pasting from the clipboard.
- Import: validate the source, copy it into the attachment directory, then insert a reference at the
  cursor of the editor (an image reference for images, a link otherwise). The copy happens at once; the
  reference is part of the draft and is saved with it. The reference goes into the editor the user was
  last in. With no editor open, the description goes into Write mode and the reference ends it.
- The main process reads the source and writes it into the workspace with an exclusive, durable write
  (10.3). The issue file is not touched by an import or by a deletion.
- File names: the original name is kept where possible, after normalization to Unicode NFC, replacement
  of characters that are invalid on any supported OS, avoidance of reserved device names, and a length
  limit of 100 characters and 240 bytes in UTF-8. Collisions are detected case-insensitively, against
  everything in the directory, and resolved with a numeric suffix. An existing attachment is never
  overwritten. References are percent-encoded where needed.
- A pasted image is stored as `pasted-YYYYMMDD-HHMMSS.png`, with the time in UTC and the extension of
  its type (`png`, `jpg`, `gif`, `webp`). Other pasted data keeps its name.
- Files above 100 MB need a confirmation before import.
- The issue view lists the files in the attachment directory, marks the ones no longer referenced, and
  offers: insert reference, reveal in file manager, delete. Deleting an attachment file is confirmed and
  irreversible, because binary contents are not versioned.
- Removing a reference from the text never deletes the file.
- A reference names a file by its exact name, case included, so that a workspace behaves the same on
  every OS (INV-12). References count in the description and in updates that are not deleted, written
  inline or as a reference definition; code blocks do not count.
- Shown inline in the preview: PNG, JPEG, GIF, WebP, and SVG, each as an image and in no other
  way. An SVG can carry script, links, and references to other files; used as an image none of it
  has any effect, and the page can use the file as nothing else (14.4,
  [ADR 0025](adr/0025-svg-attachments-are-shown-as-images.md)). Every other file is a link that
  shows the file in the file manager. What a file is, is decided by the end of its name.
- The attachment directory is not watched. What another program adds or removes there is noticed when
  the issue is read and when the workspace is refreshed.
- A symbolic link or a file where an attachment directory belongs is never followed or replaced
  (INV-10): for the app the issue then has no attachments, and an import says what is in the way. Such
  a link is listed as a Problem (5.2) by its path; the issue beside it stays on the board and can be
  edited. A link inside the directory is not an attachment either.
- Revisions keep references, not binaries. Restoring a revision that references a missing file works
  and shows a Warning.
- Plain Markdown links to other issue files are not maintained and can break when issues move.
- Rendering uses a restricted internal protocol (14.4). Stored Markdown never contains app-specific URLs
  or absolute paths.

### 8.7 Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Active: create
  Active --> Archived: archive (manual or automatic)
  Archived --> Active: unarchive
  Active --> Trashed: move to trash
  Archived --> Trashed: move to trash
  Trashed --> Active: restore (validated)
  Trashed --> [*]: delete permanently (confirmed)
```

| Transition | File moves | Field effects | Rank |
|---|---|---|---|
| Archive | root -> `.napkid/archive/` | set `archived_at` | kept |
| Unarchive | archive -> root | remove `archived_at`, set `unarchived_at` | kept if valid and unique in its column, else top |
| Move to trash | root or archive -> `.napkid/trash/` | set `trashed_at` | kept |
| Restore | trash -> root | remove `trashed_at` and `archived_at`, set `restored_at` | kept if valid and unique in its column, else top |

- The attachment directory moves with the issue in the same transaction. History stays where it is.
- Status is preserved through every transition. While an issue is trashed its status has no meaning.
- Every transition creates a revision and sets `updated_at`.
- A transition on an issue with an unsaved draft first asks what to do with the draft.
- The new file is written before the old one is removed, so an issue is never without a file. A file
  that was edited outside the app is first recorded as it was found (9.3).
- A transition is refused, with nothing changed, when the place the issue file or its attachment
  directory would go to is taken, or when what stands where the attachment directory belongs is not
  a directory. Nothing is merged, replaced, or followed (INV-1, INV-10).
- Move to trash says where the issue is taken from: the board or the archive.

### 8.8 Archive

- Archive is organization, not deletion. Any valid active issue can be archived by hand, whatever its
  status.
- Unarchiving is one click with no dialog in the normal case. A valid archived issue that lacks a newly
  required field returns to the board with a Warning. Corruption or an ID collision is reported and
  nothing is overwritten or repaired automatically.
- An archived issue is judged like a trashed one when it comes back (8.10): a status or a priority
  that no longer exists is replaced by the user in the same dialog, and the issue stays archived
  until then. Configuration changes made in the app keep archived issues in step (7.7), so this
  happens only after `config.yaml` was edited outside the app.
- Archived issues are kept indefinitely and can be moved to trash.
- The Archive view lists archived issues (ID, title, status, archived date) and loads details on demand.
  A file there that cannot be read as the issue its name stands for is listed with the reason and
  offers no action (INV-13).

### 8.9 Completion and automatic archiving

`completed_at`:
- set when an issue enters a completed-category status from an active-category status;
- unchanged when it moves between completed statuses;
- removed when it moves to an active-category status.

Automatic archiving is on by default with a threshold of 30 days. An active issue is archived
automatically when all of these hold:

- its status is in the `completed` category and `completed_at` is present;
- it has no unsaved draft;
- `now - max(completed_at, unarchived_at, restored_at) >= after_days * 24 hours`.

Unarchiving or restoring a completed issue therefore restarts the waiting period without falsifying
when it was completed. Evaluation runs after a workspace opens and then hourly while it is open; nothing
runs while the app is closed. Each automatic archive is an ordinary archive operation whose revision has
source `automatic`. The UI shows a non-blocking notice with the count and a link to the Archive view.

- The window asks for the evaluation, because only it knows which issues are being edited. The main
  process decides what is due, with its own clock. An issue counts as having an unsaved draft while
  one of its texts is in Write mode, changed or not, and while an emergency draft of it is on disk.
- An issue that cannot be archived, for example because of what stands where its attachment
  directory belongs, is left on the board and tried again the next time; the others are archived.
- Nothing is evaluated while a committed change waits for a blocked file (10.4).

### 8.10 Trash

- Trash holds issues the user removed on purpose, from the board or from the archive.
- Trashed issues are not on the board, not indexed at startup, not changed by configuration changes,
  and never deleted automatically.
- The Trash view lists ID, title, and trashed date, and offers Restore, Delete permanently, and Empty
  Trash. It shows storage use (count, Markdown, history, attachments, total), computed when the view
  opens or is refreshed, never from the board.
- A file in the trash that cannot be read as the issue its name stands for is listed with the reason.
  It cannot be restored. It can be deleted permanently when its file name is the canonical one, which
  says whose attachments and history go with it.

Restore validates before moving anything. The issue stays in trash until restore can be committed.

| Finding | Result |
|---|---|
| Invalid structure, ID mismatch, an active issue with the same ID, unsafe attachment paths | Refused, with the reason |
| Status no longer exists | The user chooses a replacement status in the restore dialog |
| Priority no longer exists | The user chooses a replacement or clears it |
| A newly required field has no value | Restored, with a Warning (same rule as unarchive) |

- "The same ID" covers the archive too: an issue is in one place only. "Unsafe attachment paths"
  are: something that is not a directory where the trashed attachment directory belongs, and
  anything at all where it would go.
- A replacement is used only for a value that no longer exists. A status or priority that still
  exists is kept, whatever the request says. When both are gone the dialog asks for one after the
  other. A priority of a workspace whose priority field is switched off is neither judged nor touched.
- The revision of the restore records a replaced value as a `field_changed` event beside
  `restored_from_trash`. An issue that enters a completed status this way gets its completion time
  then (8.9).

### 8.11 Permanent deletion

- Only from trash, only after explicit confirmation that names what will be lost. Empty Trash deletes
  everything in trash after one clear confirmation.
- Removes the issue file, its attachment directory, its history directory, and its drafts, as one
  transaction. After a crash the deletion is completed, never half-done.
- The ID is not reused.
- The issue file is removed last. If the user gives up on a deletion that cannot be finished (10.5),
  the issue is still listed in the trash and can be deleted again.
- Empty Trash is one transaction for every trashed issue: all of it or none. It is refused as a
  whole when one issue cannot be deleted safely.
- Only what napkid put there is removed. A symbolic link in the trash, or in place of a directory
  that would be deleted, is never followed and never removed; the second refuses the deletion.
  A link inside an attachment directory goes with the directory, and what it points at stays.

---

## 9. History

### 9.1 Revisions

- Every committed change to an issue creates a revision: a full copy of the issue file plus metadata,
  stored as `.napkid/history/<id>/<revision>.md` and `<revision>.json` (six-digit zero padding).
- Revisions are immutable and kept indefinitely (INV-7). Storage growth is accepted in V1.
- The newest revision equals the issue file after every app-side commit (INV-6).

### 9.2 Metadata

```json
{
  "meta_version": 1,
  "revision": 3,
  "timestamp": "2026-11-12T12:00:00Z",
  "source": "application",
  "events": [
    { "type": "field_changed", "field": "priority", "from": "medium", "to": "high" }
  ],
  "content_hash": "sha256:9f2c..."
}
```

- `source`: `application`, `external`, `automatic`, or `migration`.
- `events` carry enough detail to describe the change without reading snapshots. Types:
  `issue_created`, `field_changed` (with `from` and `to`), `description_changed`, `update_added`,
  `update_edited`, `update_deleted`, `update_restored` (each with the update ID as `update_id`),
  `rank_changed`, `archived`, `unarchived`, `trashed`, `restored_from_trash`, `revision_restored` (with
  the source revision as `revision`), `external_change`. An event type the app does not know is shown
  by its name and never hidden. `field_changed` names `title`, `status`, `priority`, `due_date`, or
  `tags`, and `completed_at` for a status that changed its category (7.7).
- `content_hash` is the SHA-256 of the snapshot bytes. It is verified when a revision is read; a
  mismatch marks that revision as damaged in the UI without hiding it.
- Listing the revisions reads the metadata only. A revision whose metadata is missing or cannot be
  understood is listed as damaged.
- The metadata format is versioned and documented in `docs/workspace-format.md`.

### 9.3 External changes in history

Before the app applies any change to an issue, it compares the issue file with the newest revision. If
they differ, the file was changed outside the app: the current file is first recorded as a revision
with source `external`. External edits are therefore never lost from history, and INV-6 holds again
before the app writes. This check happens when the app is about to write, not on every read (INV-3).

An external revision carries the modification time of the file as its timestamp. For a file that has no
history yet (6.7), the first revision records it as found, with an `issue_created` event and source
`external`.

### 9.4 Activity view

Derived from revision metadata only, newest first, shown in local time. Example:

```text
12:00  Priority changed from Medium to High
11:30  Description updated
10:00  Issue created
```

Names are resolved through the current configuration; an ID that no longer exists is shown as it is.
Rank-only revisions are collapsed by default.

### 9.5 Versions view

Lists revisions newest first with timestamp, source, and summary; previews a snapshot; shows the
difference between two revisions; offers Restore.

- The preview shows the fields, the description, and the updates of the snapshot, read-only. A
  snapshot that cannot be read as an issue file is shown as the text it is. Attachments have no
  history, so a reference in a snapshot is shown with the file as it is now.
- The difference is between the texts of two snapshots, the whole issue file, from the older to the
  newer one: the newer text, with what the older one had instead above each change. A revision is
  compared with the one before it unless the user picks another.
- The history is read from disk when the user opens it, and again after each change to the issue.

### 9.6 Restoring a revision

1. Load the snapshot and verify its hash.
2. Validate it against the current configuration. A status or priority that no longer exists must be
   replaced by the user (priority may also be cleared).
3. Apply as a normal transaction and create a new revision with a `revision_restored` event.

- Restored: title, status, priority, due date, tags, description, updates.
- Never changed by a restore: `id`, `created_at`, the lifecycle location (an active issue stays active),
  and the lifecycle fields. `rank` is kept if the status is unchanged, otherwise the issue goes to the
  top of its column. `updated_at` is set to now.
- All later revisions stay. A restore adds history; it never removes any.
- If the restored text references attachments that no longer exist, a Warning is shown.
- The request carries the version of the issue file the user was looking at. If the file is another
  one now, the restore is a conflict (8.1) and writes nothing. The interface offers Restore only while
  no text of the issue is unsaved.
- A damaged revision (9.2) and a snapshot that cannot be read as an issue file are never restored.
- The updates region is taken from the snapshot as a whole, with the text between its update blocks.
  Text before the description, between the regions, and after the updates stays as it is (INV-2).
- A field that the configuration has switched off is left as it is. A restore that would change
  nothing writes nothing and creates no revision.

### 9.7 Retention

| Data | Kept | Configurable in V1 |
|---|---|---|
| History of active and archived issues | Forever | No |
| History of trashed issues | Until permanent deletion | No |
| Archived issues | Forever | No |
| Trashed issues | Until manually deleted | No |
| Configuration history | Newest 30 snapshots | Yes |
| Emergency drafts | Until saved, discarded, or resolved | No |
| Transaction journals | Until applied or resolved | No |

Archiving changes visibility and location. Trash changes the deletion lifecycle. Permanent deletion is
the only operation that removes an issue with its history and attachments.

---

## 10. Persistence and recovery

### 10.1 Filesystem abstraction

A small interface isolates Node.js filesystem calls, centralizes path safety, and makes failure behavior
testable. Illustrative shape:

```typescript
interface FileSystem {
  readFile(path: string): Promise<Uint8Array>
  stat(path: string): Promise<FileStat | null>
  list(path: string): Promise<DirEntry[]>
  makeDir(path: string): Promise<void>
  writeFileDurable(path: string, data: Uint8Array): Promise<void>
  createExclusive(path: string, data: Uint8Array): Promise<void>
  rename(from: string, to: string): Promise<void>
  remove(path: string): Promise<void>
}
```

- Paths are workspace-relative. The adapter resolves them and enforces INV-10 in one place: no
  traversal, no absolute paths, no symbolic links on the way.
- It stays small. It is not a copy of the Node.js `fs` API. As built, `writeFileDurable` is a function
  on top of `createExclusive` and `rename`, so that a crash between the two is a state the fault plan
  produces like any other. There is no `copyFile`: the source of an attachment is outside the
  workspace, where this interface has no paths, so the main process reads it and the bytes are
  written durably ([ADR 0018](adr/0018-attachments-protocol-and-import.md)).
- Production adapter: Node.js. Transient failures of rename and remove caused by other programs holding
  a file (common on Windows) are retried with backoff for about two seconds before they count as errors.
- Test adapter: supports a fault plan - fail or "crash" at the Nth operation, and simulate disk full,
  permission denied, busy files, and files that disappear.
- Mocks are not enough for the safety guarantees. Integration tests use real temporary directories and
  run on all three operating systems.

### 10.2 Session API

Domain code works with issues, not file paths. Illustrative shape (final names are up to the
implementation; history, lifecycle, attachments, and configuration follow the same pattern):

```typescript
interface WorkspaceSession {
  listActive(): IssueSummary[]
  getIssue(id: number): Promise<IssueDetail | null>
  createIssue(input: CreateIssueInput): Promise<IssueDetail>
  applyChange(id: number, change: IssueChange): Promise<IssueDetail>
  moveIssue(id: number, target: MoveTarget): Promise<IssueSummary>
  on(listener: (event: WorkspaceEvent) => void): () => void
  close(): Promise<void>
}
```

It stays domain-focused. It is not a generic ORM and does not need to support other storage engines.

### 10.3 Durable single-file write

1. Write the new content to a staging file under `.napkid/recovery/` (same filesystem, invisible to the
   board and to watchers).
2. Flush it to disk.
3. Rename it over the target (atomic replacement).
4. Flush the containing directory where the platform supports it.

Important files are never modified by overwriting them in place.

### 10.4 Transactions

Almost every operation touches several files (issue file plus revision files; moves; bulk changes), so
all mutations use one mechanism: a redo journal. One code path, one recovery routine.

```mermaid
stateDiagram-v2
  [*] --> Staging: write new contents to staging
  Staging --> [*]: abort or crash - staging discarded, nothing changed
  Staging --> Prepared: journal written and flushed (commit point)
  Prepared --> Applied: apply steps in order
  Prepared --> Prepared: crash - redo on next open
  Prepared --> NeedsAttention: a target changed unexpectedly
  Applied --> [*]: journal and staging removed, success reported
```

1. Stage: every new file content is written and flushed under
   `.napkid/recovery/transactions/<txid>/`.
2. Check: every target is compared with the state the operation expects (hash, or "does not exist").
   A mismatch aborts cleanly with a conflict; nothing in the workspace was touched.
3. Commit point: the journal `<txid>.json` is written durably. It lists the ordered steps, each with the
   expected state before and the state after:
   - `put`: move a staged file to a target path;
   - `move`: rename a file or directory;
   - `remove`: delete a file or directory.
4. Apply: steps run in order. Every step is idempotent: a step whose result is already in place is
   skipped.
5. Finish: journal and staging are removed, then success is reported (INV-4).

Properties:

- This is recoverability, not multi-file atomicity. The guarantee is that an interrupted transaction is
  detected and completed or cleanly absent (INV-5).
- Recovery never overwrites an unexpected state to finish a transaction (INV-1). If a target is neither
  in its expected "before" state nor already in its "after" state, the transaction stops as
  `NeedsAttention`.
- If a step is blocked after the commit point (for example another program holds a file), the
  transaction stays pending, the UI says which path is blocked and offers Retry, and later writes wait.
  The notice shows on every tab, and says that nothing is lost. A retry that gets past the file and
  stops at another one names that one. When the change is through, what was refused meanwhile is
  taken off the screen. Opening the workspace again finishes a waiting change as well (10.5).
- The journal's serialization is internal and not part of the workspace contract. Its design is
  recorded as an ADR in Phase 1 (P9).

### 10.5 Recovery on open

Before a workspace becomes editable:

- A staging directory without a journal is an operation that never committed: delete it.
- A journal is a committed operation: redo its remaining steps.
- A journal that is unreadable, or a step that hits an unexpected state: the workspace does not open for
  editing. A recovery screen shows the operation, the affected paths, and what is preserved where, and
  offers: retry; or keep the current files and set the transaction's staged content aside in
  `.napkid/recovery/set-aside/` for manual use.
- As built, the screen says what was being done, which path stopped it and why, every path the
  operation touches, and the folder that holds what it was going to write. Its advice follows the
  reason: a file that is in use, a file that is neither what it was nor what the operation makes of
  it, or a record of the operation that cannot be read. An operation that is set aside goes to
  `.napkid/recovery/set-aside/<operation ID>/`, and the app says so once more when the workspace
  has opened.
- While a retry or a setting aside is under way, the screen says so and takes no other request.
  When a retry comes back with the same operation, the screen says that it was tried and that the
  operation still cannot be completed (the owner's decision of 2026-12-03).

A partially applied workspace is never presented as valid.

### 10.6 Errors

- Out of space, permission denied, read-only media, busy files, missing paths, and invalid destinations
  are mapped to stable error codes (13.4) and reach the UI with a clear message.
- A failure before the commit point leaves the workspace unchanged.
- Nothing is reported as saved before it is committed.

### 10.7 Emergency draft recovery

Lightweight protection for unsaved description and update text. It is not autosave.

- About two seconds after typing stops, the draft is written to `.napkid/recovery/drafts/`
  (`000042-description.json`, `000042-update-<update id>.json`, `000042-update-new.json`). Best effort.
- An entry holds: issue ID, draft type, update ID if any, the hash of the region the draft started
  from, a timestamp, and the text. The file is described in `docs/workspace-format.md`. An update ID
  that is not safe as part of a file name, as a hand-written one can be, is replaced there by a hash
  of it.
- Saving or discarding removes the entry, and so does typing back to the saved text. A crash leaves
  it. An entry whose text is exactly what the issue file already says holds nothing to recover and is
  removed when the drafts are listed. For an update that was being written, that is the case when an
  update with exactly its text exists.
- On open, recoverable drafts are announced per issue with Recover and Discard. Recovering loads the
  text into the editor; the committed file changes only when the user saves. Discard asks first.
- The draft of an issue that cannot be edited, because its file is gone or is a Problem, is listed with
  its text to read and copy, and can be discarded.
- If the region changed since the draft started, the draft and the current text are shown together and
  the user must reconcile before saving (11.5).
- The last few seconds of typing can be lost in a crash. Drafts never create revisions.

### 10.8 Workspace lock

- The app is single-instance (Electron single-instance lock). In addition, each open workspace is
  guarded by `.napkid/lock`, created with an exclusive-create call. It holds an instance ID, host name,
  process ID, app version, and acquisition time. The holder refreshes it every 10 seconds.
- A lock file alone does not prove ownership. On open, an existing lock is judged like this:

| Lock says | Refreshed recently | Result |
|---|---|---|
| Same host, process not running | - | Stale: taken over automatically, logged |
| Same host, process running | Yes | Held: refuse with `WORKSPACE_LOCKED` |
| Other host | Yes (within 60 seconds) | Held: refuse, offer Retry |
| Other host | No | Ask the user to confirm a takeover, explaining the risk |
| Same host, process running | No | Ask the user to confirm a takeover: the process ID was most likely given to another program |
| Lock file unreadable | - | Ask the user to confirm a takeover |
| Same host, this very process, an instance that it has let go of | - | Its own: taken back automatically, logged |

- Before each commit point the holder checks that the lock still carries its instance ID. If not, it
  stops writing and closes the workspace with `WORKSPACE_LOCK_LOST`.
- A lock that is missing because the whole workspace folder is missing was taken by nobody: the
  workspace is closed with `WORKSPACE_NOT_FOUND` then, and the message says that the folder is gone
  (11.3).
- The lock is released on close and on quit.
- A running app remembers the instance IDs of the locks it has let go of. A lock is its own when
  it names this host, this process, and one of those IDs. That row is looked at first. It is what
  a folder comes back with that went away while it was open (11.3): the lock could not be removed
  then, it names a process that is running, and it was refreshed a moment ago, so every other row
  would refuse it or ask. Nobody else can hold such a lock: only this process ever knew the ID,
  and the instance that had it is closed. A lock of an instance that is still at work is not among
  them, and a process that was started anew remembers nothing and is judged by the other rows.
- External editors do not take the lock. Their changes are handled by conflict detection (section 11).
- Simultaneous editing from several machines is not supported. The lock design is confirmed by a spike
  (P5).

---

## 11. External changes

### 11.1 What is supported

While a workspace is open or closed, other tools may edit, create (6.7), or delete issue files in the
root, and edit `config.yaml`. The app detects this and never overwrites it silently. Changes inside
archive, trash, history, and recovery by other tools are not supported and are only validated when
those files are next used.

### 11.2 Watching

- Watched: the workspace root, non-recursively, for issue candidates; and `.napkid/config.yaml`.
  History, recovery, archive, and trash are not watched and never cause board refreshes.
- Watcher notifications are hints. They are debounced and trigger a reconciliation. They are never
  trusted to be complete.

### 11.3 Reconciliation

A full reconciliation compares the root with the index (size and modification time first, then content
hash; a modification time within two seconds of the last look is not trusted) and runs:

- when a workspace opens;
- when the window regains focus;
- after a watcher error;
- on explicit Refresh.

Reconciliation goes through the operation queue (4.4), so it never interleaves with a write.

- A watcher can end by itself: its folder went away, or the system took the watcher back. The app
  then looks once. The watcher is started again by the next look that the user causes, the focus or
  Refresh, and not by the look that its own end caused, so that a folder which cannot be watched is
  not looked at without end. A folder that cannot be watched at all is said in the log, and the
  workspace opens and works without it.
- A workspace folder that is gone, renamed away or on a drive that was removed, is not an empty
  workspace. The look that finds it gone closes the workspace with `WORKSPACE_NOT_FOUND` and a
  message that says so; nothing is written where the folder was, and the entry stays in the recent
  list. A folder that is there and cannot be looked at is a failure of that look and closes nothing.
- When a workspace stops, the window shows the reason and nothing beside it: failures of calls that
  were on their way at that moment would only repeat it.

### 11.4 The app's own writes

The index keeps the hash of each file as last committed by the app. A notification for a file whose
content hash equals that value is ignored.

### 11.5 Handling a change

| Situation | Result |
|---|---|
| File changed, no draft for that issue | Reload, update the index, notify open views. The external edit stands. |
| File changed, draft exists for a region that did not change | Keep the draft. Other regions refresh around it. |
| File changed in the region being drafted | Mark the draft conflicted. Both versions are kept. Saving is blocked until the user chooses: reload current text (draft stays available to copy), compare versions, or cancel. Compare versions shows the current text beside the user's; from there the user may save their own version. Cancel is the Cancel of Write mode. |
| File deleted | Remove from the index. Open views show that the file is gone; a draft is kept as an emergency draft. |
| New valid file | Add to the index (6.7). |
| File becomes invalid | Move to Problems. Open views become read-only and say why; a draft is kept as an emergency draft. |
| File becomes valid again | Leave Problems and return to the board. Open views become editable again. |

V1 does no automatic three-way text merge.

### 11.6 Workspace Problems

- Problems never disappear silently (INV-13). When any exist, the board shows a banner ("3 workspace
  files need attention - View problems"). The banner can be dismissed for the session; a persistent
  indicator stays until the problems are resolved.
- Each entry shows: workspace-relative path, category, a plain explanation, relevant details (for
  example the line of a YAML error), and actions: Retry, Open in default editor, Reveal in file
  manager, and Choose status for the unknown-status case.
- A file has one entry, with everything that is wrong with it. Opening and revealing are done by
  the main process, which takes only a path that the list of Problems holds and looks at what is
  there at that moment; the page learns no path of the machine. Open in default editor is not
  offered for a symbolic link, and is refused for anything that is not a regular file: another
  program would follow a link to wherever it leads (INV-10). When the system has no program for the
  file, the entry says so.

---

## 12. User interface

### 12.1 Shell

- One window. Closing it quits the app on every platform.
- A tab bar at the top. The Board tab is permanent and cannot be closed. Other tabs are closable and
  session-only: issue tabs, and one tab each for Archive, Trash, Settings, and Problems.
- The title bar shows the workspace name.
- With a workspace open, the header of the window shows its name and, at its right, what belongs to
  the workspace as a whole: Problems while there are any, Archive, Trash, Settings, Refresh, and Close
  workspace. They are there on every tab. On a narrow window Archive, Trash, and Settings are shown
  by their pictures alone and keep their names for assistive technology. (Changed on 2026-12-03,
  ADR 0034: they were in the toolbar of the board.)
- With no workspace open, a welcome screen offers Create workspace, Open workspace, and the recent list.

### 12.2 Board

- Horizontal columns in configured status order. The board scrolls horizontally; each column scrolls
  vertically on its own. Column widths are fixed or bounded.
- A column shows: status name, status color, count of visible issues, cards, an Add Issue action, and
  an empty state.
- Columns can be collapsed. Collapse state is session-only.
- A toolbar holds what acts on the board: New Issue, quick find, filters, and sort. It shows with the
  Board tab and on no other tab. Refresh and the way to Archive, Trash, Settings, Problems, and to
  another workspace are in the header (12.1).

### 12.3 Cards

- Show: issue ID, title, the fields configured as `card_and_details` (when they have a value), status
  and priority indicators, a Warning badge when applicable, and an overdue marker when the due date has
  passed and the issue is not in a completed-category status.
- Compact and readable. No editing on cards.

| Interaction | Result |
|---|---|
| Click, or Enter on a focused card | Open the issue in the side panel |
| Middle click, Ctrl/Cmd+click, or the card's expand action | Open or focus the issue's tab |
| Context menu | Open in the side panel, open in a tab, Archive, Move to trash. The last two act as in the issue view (12.5, 12.9) and open no view. When one of them is refused, the reason is shown in the view of the issue: in its tab when it has one, otherwise in the side panel, which opens for it (INV-13). |
| Drag | Move or reorder, when allowed (8.4) |

Keyboard dragging provided by the drag-and-drop library SHOULD be enabled. Space picks a card up and
puts it down; Enter is left for opening.

### 12.4 Side panel and issue tabs

- The side panel sits at the right of the board, is resizable and closable, and shows one issue.
  Selecting another issue replaces its content.
- An issue tab shows the same issue view with more room: main content plus a metadata sidebar on wide
  windows.
- Both offer the same functions.
- There is exactly one draft per issue and region. The panel and the tab of the same issue show the same
  draft. Opening an issue that already has a tab focuses that tab. Drafts survive switching tabs.
- Tabs with unsaved content show an indicator. So does the Board tab while the issue in the side panel
  has unsaved content.
- Selecting another issue for the side panel asks nothing and loses nothing: if the issue that was
  there has unsaved content and no tab, it gets a tab, opened in the background.
- A tab is also closed by a middle click on it. A tab whose issue is no longer on the board stays, with
  a notice in place of the issue.
- A tab and its close button are one box, which takes one color when it is selected or under the
  pointer. The close button of a tab that is not selected shows while the pointer or the focus is on
  the tab. It keeps its place while it does not show, so a tab keeps its width.

### 12.5 Issue view

- Header: ID, title (editable), and a menu with Archive, Move to trash, Reveal in file manager,
  Copy file path. The last two are done by the main process: the page never learns the path (14.4).
- The title reads as text, on as many lines as it needs, and is a field all the same: under the
  pointer it is marked as one, and a click or the keyboard changes it. Enter saves it. A title is one
  line (6.3), so a line break that is pasted into it becomes a space.
- Metadata: status, priority, due date, tags (per configuration), each named beside its control, then
  the created and updated times and the lifecycle times. The tags of the issue are shown in the box
  in which a tag is added.
- In a tab on a wide window the metadata is a column at the right, set off from the main column by a
  line. The parts of the main column (description, updates, attachments, history) are set off from
  each other by a line as well, in the side panel too.
- Description: Preview and Write modes. Preview is the default when opening. Write mode has Save and
  Cancel. While text is being edited, Preview shows the unsaved text, and Save and Cancel stay in
  reach. A view that opens on an issue with a draft opens in Write mode.
- Warnings of the issue (6.8) are listed with the fields.
- Updates: each with Edit and Delete; an editor for a new update; tombstones with Restore. Each
  update that is being edited has a draft of its own, with the conflict handling of 11.5. Unsaved
  text for an update that another program removed from the file stays on screen until the user
  discards it.
- The order of the updates on screen is oldest first or newest first. An issue opens in the order
  that is preferred, which is an application preference set in Settings (12.8, 12.13) and oldest
  first until it is changed. An issue with two updates or more offers the other order. That choice is
  for the one issue and lasts while the issue is open in the side panel or in a tab; it is stored
  nowhere, and the issue opens as preferred the next time. The editor for a new update is where a new
  update lands: after the list when it is oldest first, before it when it is newest first. The file
  keeps the updates oldest first whatever the screen shows (8.5). (Added on 2026-12-03, ADR 0034.)
- Attachments list (8.6). Files dropped on the issue view or pasted into it are attached.
- History: Activity and Versions (section 9), closed until the user opens it.
- Archived and trashed issues show a read-only view with Unarchive or Restore: the fields, the
  lifecycle times, the description, the updates in the preferred order, the names of the attachments,
  and the number of revisions. Attached images are shown as on the board. The same view takes the place of an issue
  in a panel or a tab when that issue is archived or trashed, by the user or automatically.
- Archive and Move to trash are offered while the issue file can be changed. Move to trash asks
  nothing: the trash is the way back.

### 12.6 Editor and preview

- CodeMirror 6 with Markdown highlighting, undo and redo, standard keyboard and clipboard behavior.
- A small formatting toolbar is optional and not a prerequisite.
- Preview renders GitHub-flavored Markdown under the safety rules of section 14.4.

### 12.7 Quick find, filters, sorting

- Quick find: a text box that narrows the board to issues whose title contains the text
  (case-insensitive) or whose ID matches (`42` or `#42`). It searches the in-memory index only; it is
  not full-text search.
- Filters: priority and tags. Values within one filter are combined with OR; the filters are combined
  with AND. An empty selection means no restriction. Special values: no priority, no tags. A filter for
  a field that is `off` is hidden.
- Sorting: see 8.4.
- All three are session-only and are never written to the workspace.

### 12.8 Archive, Trash, Settings, Problems

- Archive (8.8) and Trash (8.10) are lists with their actions; details load on demand. A list is
  read from disk when its tab is shown and on Refresh, and nothing of it is kept while the tab is
  not on screen. The newest entry is first.
- Each of the two lists has a find box that works as quick find does on the board (12.7): it narrows
  the list to the entries whose title contains the text (case-insensitive) or whose ID matches (`42`
  or `#42`), and says how many of how many it shows. A file that cannot be read has no title and is
  found by its name. It looks through the list that was read and asks nothing of the disk; it is not
  full-text search. The text is kept while the tab is open, and the issue that is shown beside the
  list stays while its row is not among what was found. Empty Trash empties the trash, whatever is
  looked for. (Added on 2026-12-03, on the owner's decision.)
- Settings has two parts. Workspace: name, statuses, priorities, field modes and visibility, tags
  (rename, merge), archiving, configuration history (list, preview, restore). Application: theme,
  order of updates (12.5).
- The workspace part is a form with one Save: one save is one version of the configuration (7.8)
  and, where it rewrites issues, one transaction (7.7). A save that rewrites issue files says how
  many at most and asks first; while it writes, its progress is shown and nothing else can be
  started. Tags and the versions of the configuration act at once, each after a question.
- Deleting a status or a priority that issues carry asks what they get instead. The default
  status, and a status that takes the issues of a deleted one, cannot be deleted in the same
  change. The ID of a new option is made from its name and is never edited.
- With a workspace open the theme is here and in the View menu; without one it is in the header.
- Problems: see 11.6.

### 12.9 Unsaved content

Whenever an action would discard unsaved content - closing a tab, switching or closing the workspace,
quitting, archiving or trashing the issue - the app asks: Save, Discard, Cancel. A successful save
clears the unsaved state. Cancel leaves everything as it was.

- Closing the side panel asks like closing a tab. Both ask also when the other view of the same issue
  stays open.
- An action that concerns several issues asks once, for all of them: Save all, Discard all, Cancel.
- A save that fails calls the action off: nothing is closed, and the issue is shown with the reason.
- Cancel is the answer that Escape gives, and the button that has the focus.
- Changes to the settings that are not saved are asked about the same way: when the Settings tab,
  the workspace, or the window is closed. They are kept while another tab shows.

### 12.10 Keyboard shortcuts

| Shortcut (Ctrl on Windows and Linux, Cmd on macOS) | Action |
|---|---|
| Ctrl/Cmd+S, Ctrl/Cmd+Enter | Save the content being edited |
| Ctrl/Cmd+N | New issue |
| Ctrl/Cmd+W | Close the current tab (not the Board) |
| Ctrl/Cmd+F | Focus quick find |
| Escape | Leave the field; with no field focused, close the side panel if nothing in it is unsaved. In the title field Escape puts the saved title back. |

### 12.11 Themes

- Three settings: Light, Dark, and System (default). System follows the operating system and switches
  live when the OS setting changes.
- The choice is an application preference (12.13), not workspace data. It is changed in Settings and in
  the View menu and takes effect at once, without reload.
- The correct theme is applied before the first paint; there is no flash of the other theme at startup.
- Native surfaces (dialogs, menus, scrollbars, window chrome where the platform allows) follow the
  chosen theme.
- All colors come from theme tokens (CSS variables). Components contain no hard-coded colors. The
  editor, the Markdown preview, code blocks, and the diff view follow the theme.
- Status and priority colors are user-chosen and theme-independent, so they are used as accents (dots,
  bars, borders) next to text on neutral surfaces. Where one is used as a background, the foreground is
  computed for contrast.
- Text and controls meet a contrast ratio of at least 4.5:1 in both themes.

### 12.12 Text direction and accessibility baseline

- User content (titles, descriptions, updates, tags) is rendered with automatic text direction, so
  left-to-right and right-to-left text both display correctly.
- All controls are reachable by keyboard with a visible focus indicator. Dialogs trap and restore
  focus. Color is never the only carrier of information. Interactive elements have accessible names.

### 12.13 Application menu, preferences, logging

- Menu: File (New Workspace, Open Workspace, Open Recent, Close Workspace, Quit), Edit (standard roles),
  View (Theme, Refresh; developer tools in development builds only), Help (About with version, open the
  log folder, open the releases page through the external-link flow of 14.6).
- Application preferences live in the OS user-data directory, are validated on load, and are written
  durably: recent workspaces, window size and position, theme, side panel width, order of updates.
  They are not workspace data and have no history.
- The main process writes a local, size-limited log file in the user-data directory. Logs are never
  uploaded. They contain paths and error details, not issue content.
- As built:
  - The log is `logs/napkid.log` in the user-data directory. A file that has reached one megabyte is
    put aside as `napkid.1.log`, in place of the one put aside before it, so there are two files at
    most. An entry is on disk when it has been made, is cut after 16,000 characters, and starts
    with its time and level. What ends the main process is logged before it ends. A log that cannot
    be written never stops the app.
  - About is under Help on Windows and Linux, and in the application menu on macOS, where the
    system has it. The log folder and the releases page are items of the menu, handled by the main
    process; the page of the app has no call for either. The address of the releases page is known
    to the main process only.
  - The window opens where it was closed and as large, maximized if it was, as far as that fits the
    screens there are: a window that would be out of reach is placed by the system, and its size is
    held between the smallest the app allows and its screen. The place is written half a second
    after the window stopped moving, and when it closes.
  - The width of the side panel is a preference the window reads at its start and writes half a
    second after the user stopped changing it. A value in the preferences file that makes no sense
    is dropped by itself; the others stay.
  - The order of updates is written when it is changed in Settings. It is in the file only while it
    is not oldest first, and a file without it, or with a value that is neither of the two, means
    oldest first.
  - A page that failed while it was drawn has an entry of its own in the log (12.15).

### 12.14 Frontend state

- Zustand, two stores to start with. No Redux, no query-caching library.
- UI store: active tab, open tabs, side panel state, selection, quick find, filters, sort, collapsed
  columns, the order of updates chosen for an open issue, what is looked for in Archive and Trash.
- Issue store: active issue summaries, loaded issue details, drafts, unsaved flags, pending operations,
  conflict states, loaded versions.
- The core is authoritative for committed data. The stores are a projection plus drafts. Nothing is
  written to disk from a store; store state is not persisted wholesale.
- Selectors are granular: one issue changing must not re-render the whole board.

### 12.15 A page that fails while it is drawn

Added on 2026-12-03, on the owner's decision.

- An error that is thrown while the page is drawn would leave the window blank. It is caught around
  the whole page, and the window then says that it could not be shown and that no file of the
  workspace is affected, shows what was thrown, and offers two ways on (INV-13).
- **Load the window again** loads the page anew. The workspace stays open in the main process
  meanwhile; the page shows it as it is on disk, and offers recovered drafts as after a crash (10.7).
- **Close the workspace** closes the open workspace and then loads the page anew, for a window that
  fails again at once.
- The screen needs nothing of the app that could itself have failed. It covers failures while the
  page is drawn only; a failed operation is reported where it was asked for, as everywhere (10.6).
- Where it failed is written to the log (12.13). The page tells the main process the name of the kind
  of error, the lines of its stack that say where it was thrown, and the components around it, and
  the main process takes nothing else: a name as code writes one, and lines that start with `at`,
  forty of each kind at most and three hundred characters each. The message of the error is not
  written. A message can quote what it failed on, which may be the text of an issue, and the log
  holds no issue content. A draw that failed in several places at once is one entry, with the first
  of them. The screen says that the log has it once the main process has said so, and where the log
  is found; a report that fails changes nothing on the screen. (Changed on 2026-12-03, on the
  owner's decision: until then nothing of it was written to the log.)

---

## 13. IPC contract

### 13.1 Principles

- The renderer gets only named, typed capabilities. No generic filesystem or shell access.
- Request and response types and their Zod schemas live in `packages/contracts`.
- The main process validates every request at runtime, checks that it comes from the app's own frame,
  and re-checks workspace state, issue identity, versions, and paths. Renderer-side validation is a
  convenience, never a safeguard.
- Handlers return a result envelope instead of throwing, because thrown errors lose their structure
  across IPC:

```typescript
type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string; details?: unknown } }
```

### 13.2 Operation groups

Illustrative; the final API is small, typed, and organized by feature.

| Group | Operations |
|---|---|
| app | getInfo, getPreferences, setPreference (the theme, the width of the side panel, the order of updates), openExternalLink, setCloseGuard, answerCloseRequest, reportPageFailure (12.15) |
| workspace | create, open, close, listRecent, getConfig, getConfigUsage, updateConfig, refresh, getProblems, openProblem, revealProblem (11.6), retryPending (10.4) |
| issues | listActive, get, create, applyChange (fields, description, and updates), move, reveal, copyPath |
| lifecycle | archive, unarchive, trash, restoreFromTrash, deletePermanently, emptyTrash, listArchived, listTrashed, get (an archived or trashed issue in full), getTrashUsage, archiveCompleted (8.9) |
| history | listRevisions, getRevision, restoreRevision |
| configHistory | list, get, restore |
| tags | list, rename, merge |
| attachments | list, choose (the file dialog), import (dropped and pasted files), delete, reveal |
| recovery | listDrafts, saveDraft, discardDraft, getPendingRecovery, resolveRecovery |

### 13.3 Events

The main process notifies the renderer about: issue added, changed, or removed from the active index;
the attachments of an issue changed; the archive or the trash changed; problems changed;
configuration changed; how far a change that rewrites issue files has come; recovery state changed;
theme changed. Automatic archiving has no event: the
window asks for it and the answer says what was archived (8.9). Events name the affected resource and carry its current version. The renderer treats them as
prompts to update, not as the authoritative data. Two more events ask the window to do something that
may need a question about unsaved content first: the user wants to close the window, and the menu asks
for a recent workspace.

### 13.4 Error codes

```text
VALIDATION_ERROR          ISSUE_NOT_FOUND           ISSUE_CONFLICT
ISSUE_READ_ONLY           INVALID_MARKDOWN          INVALID_PATH
CONFIG_INVALID            CONFIG_CONFLICT           WORKSPACE_NOT_FOUND
WORKSPACE_LOCKED
WORKSPACE_LOCK_LOST       WORKSPACE_UNSUPPORTED_VERSION
WORKSPACE_RECOVERY_REQUIRED                         OPERATION_PENDING
PERMISSION_DENIED         DISK_FULL                 FILE_BUSY
TRANSACTION_FAILED        INTERNAL_ERROR
```

Each error has a stable code and a message that is safe to show.

---

## 14. Security and offline operation

### 14.1 Offline

Everything works without a network. V1 contains no telemetry, error-report upload, update check,
updater, remote configuration, remote fonts or scripts, remote Markdown assets, or remote API calls.

This is a rule about the app and about what it is built from: `apps/desktop`, `packages/core`, and
`packages/contracts` open no connection and start no other program. The architecture test refuses
the built-in modules for either in their source, and the linter refuses the functions that open a
connection (4.3). The GitHub migrator is a separate program, never part of the app, and the only
code in the repository that uses the network
([ADR 0027](adr/0027-github-migrator-in-the-repository.md)).

### 14.2 Renderer hardening

- `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, web security on, no `webview`
  tag, no remote module.
- All permission requests are denied. New windows are denied. Navigation away from the app is blocked.
- A restrictive Content Security Policy: no remote scripts, styles, images, media, or connections. Any
  relaxation needed by the development server applies to development builds only.
- Electron fuses are set for release builds: no run-as-Node, no Node options from the environment, no
  inspector arguments, load the app only from its archive.

### 14.3 Network blocking

- All requests from the app's session are cancelled unless they target the app's own content or the
  attachment protocol (plus the local development server in development builds).
- Background networking features of the runtime are switched off by command-line switches where
  available.
- This is application-level blocking, not an operating-system sandbox. A hard guarantee that the
  process cannot open a connection would need OS-level restrictions and is outside V1. The requirement
  is: no network features, and application-originated requests blocked through the available controls.

### 14.4 Markdown and attachments

- Workspace files and Markdown are untrusted input. Raw HTML in Markdown is not rendered or executed:
  it is shown as the text it is.
- Remote images and media are not fetched; the preview shows the alternative text and the URL as text.
  No element that could fetch them is created.
- Attachments are served by a restricted internal protocol. The main process maps each request to the
  attachment directory of one issue, rejects anything outside it and any symbolic link, and sends a
  correct content type with sniffing disabled. Only images are shown inline. Other attachment types are
  links that reveal the file in the file manager.
- As built, the protocol is the app's own scheme with a host of its own:
  `napkid://attachments/<workspace ID>/<issue ID>/<file name>`. It answers `GET` for a file that the
  attachment list of that issue shows, in the open workspace, of a type that is shown inline (8.6).
  Everything else is not found. The content policy of the page allows images from the app and from
  this host only. Such an address is made when the preview is drawn and is never stored.
- Every answer of the protocol carries a policy of its own that allows the file nothing and puts it
  in a sandbox. An attachment is shown through an image element only, and nothing of a file is ever
  copied into the page. That, and the policy of the page, which allows no frame, no object, and no
  connection, is why an SVG can be shown: as an image it runs nothing and loads nothing, and the
  page can have it as nothing else ([ADR 0025](adr/0025-svg-attachments-are-shown-as-images.md)).
- The renderer never receives absolute paths and has no `file://` access to the workspace.
- Dropped files reach the main process as paths obtained through Electron's API for that purpose in the
  preload script; pasted data is sent as bytes.

### 14.5 Spellcheck

Spellcheck is off in V1. On Windows and Linux the built-in spellchecker needs dictionary files that the
runtime would download from a remote server, which contradicts INV-11.

### 14.6 External links

A link in Markdown is opened only after: validating the URL, checking that the scheme is `https`,
showing a confirmation with the full URL, and handing it to the operating system's default browser.
Other schemes are not opened; the user can copy them. The app window never navigates to an external
page.

- All of this happens in the main process; the page only reports the click. The confirmation is a
  message of the system with Open Link, Copy Link, and Cancel, and it shows the URL as the browser
  will read it.
- An `https` URL that carries a user name or a password is not opened either.
- A link in the preview has no address of its own that the page could follow.

### 14.7 Filesystem paths

Managed operations stay inside the workspace, reject traversal and absolute paths, reject symbolic
links at managed paths, and validate resolved destinations (INV-10).

---

## 15. Performance

The app should feel immediate during ordinary work. Targets, measured on a typical developer laptop
with an SSD against a generated reference workspace (2,000 active issues, 10,000 archived, about 4 KB
each):

| Measure | Target |
|---|---|
| Open workspace to board visible, 200 active issues | <= 0.5 s |
| Open workspace to board visible, reference workspace | <= 2 s |
| Card move or field edit, commit acknowledged | <= 150 ms (the UI updates optimistically at once) |
| Typing in the editor | Never waits for IPC or disk |

- The board renders from an in-memory index of summaries. Full details, descriptions, and history are
  loaded on demand. Archive and trash are not indexed at startup.
- Watcher updates are incremental where safe, with full reconciliation as the fallback.
- Sorting and filtering are done in memory. No query engine, no index cache, no virtualization, unless
  measurements against these targets justify one.
- A performance smoke test generates the reference workspace and reports these numbers. It informs
  decisions; it does not gate pull requests. Targets are adjusted by ADR if measurements disagree.

---

## 16. Cross-platform behavior, packaging, distribution

### 16.1 Platforms and paths

- Supported and tested: Windows, macOS, Linux. Every automated test level runs on all three (18.2).
- Priorities: Windows is the main platform of use; macOS is the development platform and is also used;
  Linux is supported with the lowest priority for polish.
- Development happens on macOS, so Windows behavior cannot be checked on the development machine. A
  failing Windows job in CI blocks like any other failure, and each phase ends with the owner trying the
  Windows build by hand.
- Windows machines are often centrally managed. The app therefore installs per user without
  administrator rights and is also offered as a portable archive. Managed machines may still refuse
  unsigned executables; only code signing addresses that, and the documentation says so.
- Internally, paths go through platform-aware path functions. Stored references are relative with
  forward slashes. No absolute paths in workspace files (INV-12).
- Case: name collisions are detected case-insensitively everywhere, so a workspace behaves the same on
  case-sensitive and case-insensitive filesystems.
- Names created by the app avoid characters and device names that are invalid on any supported OS and
  are normalized to Unicode NFC.
- Locking and durability on network filesystems are not guaranteed.

### 16.2 Packaging

| Platform | Artifacts | Notes |
|---|---|---|
| Windows | Per-user installer (no administrator rights) and a portable ZIP | Unsigned builds trigger a SmartScreen warning and may be blocked on managed machines. |
| macOS | DMG (and ZIP), Apple silicon and Intel | Signing and notarization are desirable but not required for the first personal-use release. Verify in the packaging spike whether Apple silicon builds need at least an ad-hoc signature to launch, and document the Gatekeeper steps. |
| Linux | Debian package (primary), AppImage (secondary) | On distributions that restrict unprivileged user namespaces, an AppImage cannot start with the Chromium sandbox enabled. The sandbox is not to be disabled; document the limitation. |

At least one real packaged-app smoke test per platform is required before an artifact is called
supported.

### 16.3 Distribution and updates

- Repository: `github.com/faboshka/napkid`. Application ID: `io.github.faboshka.napkid`.
- Release artifacts include the license notices of all bundled third-party code, generated from the
  dependency inventory (section 17).
- Builds are published on GitHub Releases. Users update by downloading and installing a newer build.
  There is no in-app updater and no update check.
- Older app versions refuse workspaces with a newer schema (7.9).
- Each release documents: new functionality, fixes, known issues, schema changes, migration needs, and
  installation limitations (including unsigned-build warnings).

---

## 17. Dependency policy

- Use a library when it solves a real, general problem better than a small internal implementation:
  Markdown editing and rendering, drag and drop, accessible dialogs and menus, YAML, runtime validation.
- Write application code for: filters, sorting, tab management, lifecycle rules, history metadata, small
  helpers. Do not add a dependency for a trivial utility; prefer platform and language built-ins.
- One of each kind: one UI component approach, one state library, one Markdown editor, one packaging
  system.
- Licenses: MIT, Apache-2.0, BSD, ISC are fine. Anything else, including public-domain dedications,
  needs an explicit note in `docs/dev/dependencies.md`. Transitive dependencies are inspected.
- Every production dependency is listed in `docs/dev/dependencies.md` with its purpose and license,
  and is checked for maintenance and known vulnerabilities before adoption.
- Versions are pinned exactly and the lockfile is committed. Production dependencies are not upgraded
  automatically without the tests passing.
- Automated: vulnerability audit, license inventory, lockfile validation (19.3). The inventory also
  produces the third-party notices shipped with release artifacts.

---

## 18. Testing strategy

### 18.1 Priorities

1. Data integrity. 2. Crash recovery. 3. Markdown and YAML preservation. 4. External-edit conflicts.
5. Lifecycle correctness. 6. Cross-platform filesystem behavior. 7. UI behavior.

The dangerous parts are tested first and hardest: persistence, recovery, bulk changes, history,
conflicts. Cosmetic UI details come last.

### 18.2 Levels

| Level | Scope | Tools | Runs |
|---|---|---|---|
| Unit | Pure logic in core and contracts: parsing, writing, validation, ranks, eligibility rules, schemas | Vitest, fast-check | Every PR, on Windows, macOS, Linux |
| Integration | Core against real temporary directories: creation, saves, transactions, moves, recovery, lock, reconciliation | Vitest | Every PR, on Windows, macOS, Linux |
| Fault injection | Core against the fault-plan filesystem adapter | Vitest | Every PR, on Windows, macOS, Linux |
| Component | Renderer features with a fake IPC API: board, tabs, panel, drafts, filters, dialogs, shortcuts, themes | Vitest, React Testing Library | Every PR, on Windows, macOS, Linux |
| End-to-end | The real app against temporary workspaces | Playwright (`_electron`) | Every PR, on Windows, macOS, Linux |
| Packaged smoke | Installed or unpacked release build: start, open workspace, create issue, quit | Playwright or a script | On demand and before each release, on Windows, macOS, Linux |

### 18.3 Techniques

- Fixture corpus: a set of issue files in many styles (hand-edited YAML, comments, unknown keys,
  multiline strings, CRLF, byte-order mark, nested fences, marker-like text in code, missing optional
  parts, every Problem and Warning case). W1 to W4 (6.6) are asserted over the whole corpus.
- Property-based tests: rank generation and ordering under arbitrary move sequences; arbitrary text in
  descriptions and updates round-trips or is rejected by W4; ID formatting; parser never throws.
- Crash-point enumeration: for each kind of transaction, run it once to count filesystem operations,
  then re-run it "crashing" at every operation in turn, recover, and assert the invariants: the result
  is the complete old state or the complete new state, INV-6 holds, nothing is lost, no stray files
  remain.
- Deterministic tests: injected clock and ID source; no real sleeps; no dependence on watcher timing in
  unit tests; each test uses its own temporary directory.
- Architecture tests: the dependency rules of 4.3 fail the build when broken.
- Every fixed defect gets a regression test.

### 18.4 Coverage

- `packages/core` and `packages/contracts`: at least 90% of lines and branches, enforced in CI from
  Phase 1.
- Renderer: measured from the start; at least 70% of lines enforced from Phase 3.
- Coverage is a floor that reveals untested code. It is not evidence of quality; the scenarios and
  invariant tests are.

### 18.5 Required scenarios

Each scenario is automated at the named level before V1 ships.

| ID | Scenario | Expected | Level |
|---|---|---|---|
| A | Issue open; description edited externally; priority changed in the app | Both changes survive | Integration, E2E |
| B | Description draft in the app; same description edited externally; Save | Conflict detected; both versions available; nothing overwritten | Integration, E2E |
| C | Issue with attachment is archived, inspected outside the app, unarchived | Relative reference valid throughout; status kept; back on the board; history intact | Integration |
| D | Issue trashed; its status deleted from configuration; restore | Trash untouched by the change; restore detects the missing status; user picks a replacement; restored only then | Integration, E2E |
| E | Completed issue becomes eligible, is archived, then unarchived | Stays on the board; waiting period restarts; `completed_at` unchanged | Unit, integration |
| F | Crash while archiving an issue with attachments; reopen | Incomplete work detected; issue and attachments not lost; editable only after recovery | Fault injection |
| G | Draft typed; backup written; app killed; reopen | Draft offered; Recover or Discard; committed file untouched | Integration, E2E |
| H | Open a workspace with a newer schema version | Not opened; no file changed; clear message | Integration, E2E |
| I | Symbolic link inside the workspace pointing outside; managed operation through it | Rejected; nothing outside is touched | Integration |
| J | Remote image URL in an issue; open preview | No request is made; text stays readable | E2E |
| K | Trash an issue; delete permanently; create another | File, history, attachments gone; ID not reused; new ID is higher | Integration |
| L | Workspace created on one OS, copied, opened on another | Issues, attachments, configuration, history all work; nothing to repair | Integration: every OS makes one and the same workspace, byte for byte against a list kept in the fixtures, and opens it; plus one manual check per release |
| M | Crash at every step of a description save | Old or new state, never mixed; INV-6 holds | Fault injection |
| N | A minimal hand-written issue file appears in the root | On the board; first in-app change completes the file; otherwise W2 | Integration |
| O | App killed; workspace reopened on the same machine | Stale lock taken over; workspace opens | Integration |
| P | Parse and write back every fixture without changes | Identical bytes | Unit |
| Q | Save a description containing a marker line outside a fence, then inside a fence | First rejected with file unchanged; second accepted and round-trips | Unit |
| R | Status of an active issue set externally to an unknown ID | Leaves the board; listed in Problems; Choose status fixes it | Integration, E2E |
| S | Switch to Dark, restart; switch to System and change the OS setting | Starts dark with no flash; follows the OS live | Component, E2E |

### 18.6 Security tests

- The renderer cannot reach Node.js or Electron internals.
- IPC rejects invalid input and requests that do not come from the app frame.
- Traversal paths and symbolic links are rejected.
- Remote images, scripts, styles, and connections are blocked; raw HTML in Markdown does not execute.
- External links require confirmation and only `https` opens.
- During an end-to-end session, the request log contains no request to a non-local destination.
- No source file of the app, the core, or the contracts imports a module that starts a program or
  opens a connection (14.1).

---

## 19. Tooling and CI

### 19.1 Formatting and linting

One tool, Biome, does both (provisional, P11). Reason: a single configuration, and no dependence on the
TypeScript compiler API, which type-aware ESLint rules need and which the current TypeScript line does
not expose yet.

- Formatting: line width 120, LF line endings, spaces only (2 per level), no semicolons except where the
  language requires them. Everything else is the formatter default.
- Linting: recommended rules, plus type-aware rules for unhandled promises, plus the import restriction
  of 4.3 and the functions that 14.1 rules out. Warnings fail CI.
- Not formatted or linted: lockfiles, build output, packaging output, coverage and test reports, any
  generated file, and what the packaging tool is given beside the code (`apps/desktop/build`: the
  artwork of the icon and the pictures made from it). Generated UI component files are formatted but
  linted leniently.
- `.editorconfig` states the same basics for editors. `.gitattributes` forces LF in the working tree on
  every OS and marks binary types.

### 19.2 Scripts

| Script | Does |
|---|---|
| `pnpm dev` | Run the app in development mode |
| `pnpm build` | Build main, preload, renderer |
| `pnpm typecheck` | Type-check every package and target |
| `pnpm lint` | Lint |
| `pnpm format` / `pnpm format:check` | Format / verify formatting |
| `pnpm test` | Unit, integration, fault-injection, and component tests |
| `pnpm test:e2e` | End-to-end tests |
| `pnpm check` | format:check + lint + docs checks (20.3) + typecheck + test: the local gate before any change is called done |
| `pnpm check:links` | Follow every link between the documents, with lychee (20.3). Not a step of `pnpm check`, which needs nothing beyond the package manager |
| `pnpm package` | Build distributable artifacts for the current OS |

### 19.3 Workflows

Checks arrive with the phase that makes them meaningful.

| Check | Workflow / job | Trigger | Runs on | From phase | Blocks merge |
|---|---|---|---|---|---|
| Install with frozen lockfile | all | - | all | 0 | Yes |
| Format check and lint | `ci` / static | PR, push to main | Linux | 0 | Yes |
| Type-check | `ci` / static | PR, push to main | Linux | 0 | Yes |
| Dependency rules, docs checks (ASCII; from 2026-12-08 also the paths that files name) | `ci` / static | PR, push to main | Linux | 0 | Yes |
| Links between the documents | `ci` / static | PR, push to main | Linux | After 7 (2026-12-08) | Yes |
| Secret scan | `ci` / static | PR, push to main | Linux | 0 | Yes |
| Unit, component, integration, fault-injection tests | `ci` / test | PR, push to main | Windows, macOS, Linux | 0, growing each phase | Yes |
| Coverage thresholds | `ci` / test | PR, push to main | Linux | 1 (core), 3 (renderer) | Yes |
| End-to-end tests | `ci` / e2e | PR, push to main | Windows, macOS, Linux | 0 (one smoke test), 2 (scenarios) | Yes |
| Package, packaged smoke test, and the complete set of release files | `ci` / package, which calls `package` | PR, push to main; also manual, and version tags through `release` | Windows, macOS, Linux | 0 (manual), 7 (in `ci`) | Yes |
| Vulnerability audit, license inventory | `audit` | Weekly, manual | Linux | 0 | No (reports) |
| Performance smoke | `perf` | Manual | Linux | 7 | No (reports) |
| Draft release with artifacts | `release` | Version tag | Windows, macOS, Linux | 7 | - |

Rules: workflows run with read-only repository permissions unless a job needs more; a newer run on the
same pull request cancels the older one; actions are pinned; no secrets are needed for pull-request
checks; the `release` workflow creates a draft that a person publishes, and everything before the
draft is the `package` workflow, which `ci` runs for every pull request. The jobs of the `ci` workflow
that block a merge are collected by one job, `required`, which lists them and passes only if all of
them passed. It is the only check that the branch rule on GitHub names (`docs/dev/ci.md`).

Cost: on a private repository, Windows and macOS runner minutes are charged against the included quota
at a multiple of Linux minutes, macOS by far the highest. Static checks therefore run on Linux only. If
minutes run short, the first lever is to run the macOS jobs only on pushes to main, because macOS is
also the development machine and its tests run locally. Windows jobs are never the ones to cut. The
choice is recorded in `docs/dev/ci.md`. Packaging for every pull request, on all three systems, is the
owner's choice of 2026-11-24 against that cost; the second lever is to take it out of `ci` again.

---

## 20. Documentation

### 20.1 README

The README stays short, and is written so that it does not need editing with every change. It
contains only:

- the icon, the name, and a one-line description;
- one line about the origin of the name. Its wording is supplied by the owner outside this document. It
  appears exactly once, in the README, and nowhere else in the repository: not in docs, code, comments,
  package metadata, tests, or CI;
- a status line;
- one picture of the app, in a light and a dark version, of which GitHub shows the one that fits the
  theme of the reader;
- a few lines on what napkid is, each of which stays true from release to release, and one on the
  migrator;
- where the builds are, with a link to the page on installing;
- links into `docs/`;
- the few commands to install, run, and check;
- the license.

No roadmap, architecture description, or version numbers, and no list of features that follows the
app change by change. The two pictures are in `.github/images/` and not under `docs/`, where every
file is checked as text (20.3). They are taken anew, by `pnpm pictures`, when the board or the view
of an issue looks different ([development.md](../dev/development.md#the-pictures-of-the-readme)). Until
2026-12-07 the README had neither a picture nor such lines
([ADR 0035](adr/0035-a-readme-that-shows-the-app.md)).

### 20.2 docs/

The documents are sorted by who reads them: users, developers, and the project itself.

```text
docs/
  README.md             index
  workspace-format.md   on-disk format reference for people and tools
  user/                 user documentation (Phase 7)
  releases/             the notes of each release, one file for each version (16.3)
  dev/                  for work on the code
    architecture.md     how the code is organized, with diagrams
    development.md      setup, scripts, conventions
    testing.md          levels, how to run, fixtures, fault injection
    ci.md               workflows and what gates what
    dependencies.md     production dependencies: purpose and license
  _internal/            the papers of the project
    README.md           what the folder holds, and where its documents were before
    spec.md             this document
    github-migrator-spec.md   the specification of the GitHub migrator
    progress.md         phase checklist, current state, next steps, open questions
    adr/                decision records, index, template
    notes/              dated notes: problems met, investigations, spike results
```

Files are created when they have content. Each fact lives in one place; other documents link to it.
`dev/` says what exists and how to work on it, and links to the section of a specification that
sets a rule. `_internal/` holds what the work is steered by and the record of it. Until 2026-12-08
all of these lay directly under `docs/` ([ADR 0036](adr/0036-documents-sorted-by-reader.md)).

`SECURITY.md`, which says how to report a security problem and what counts as one, lies in the
root of the repository and not here. GitHub shows the security policy on the front page of the
repository too, and reads its links there from the root, so only in the root do they lead to the
same place from both (ADR 0036).

### 20.3 Rules

- ASCII characters only, unless a character is unavoidable. A CI check enforces this for
  `README.md`, `SECURITY.md`, and `docs/`. An emoji in the README is written by its name between
  colons, which GitHub shows as the picture, so the file stays ASCII.
- Diagrams are mermaid. No images of diagrams, no drawings made of characters beyond simple directory
  listings.
- Documentation describes the current state. History belongs to ADRs and notes.
- A link from one document to another leads to a file that is there, and a link to a heading leads
  to a heading that is there. `pnpm check:links` follows them with lychee, and the `static` job of
  `ci` runs it. Links to the network are not followed.
- A path under `docs/` that a file of the repository names in plain text, as a comment does that
  points to a note, is there too. A step of `pnpm check:docs` checks this in code, workflows,
  configuration, `CLAUDE.md`, and the documents. ADRs, notes, and the progress file are left out:
  they name a file by the path it had when they were written
  ([ADR 0037](adr/0037-links-and-named-paths-are-checked.md)).
- The notes of a release (16.3) have one line for each paragraph and each item of a list, and are
  not wrapped as the other documents are. GitHub shows the text of a release with every line break
  of the file, where it joins the lines of a file of the repository. A step of `pnpm check:docs`
  fails on a line that goes on with the one before it
  ([ADR 0038](adr/0038-notes-of-a-release-one-line-for-each-paragraph.md)).
- The owner is named under `docs/_internal/` only. A page for users or for developers that needs a
  role says "the maintainer", and who decided what, and when, is told by the records. `CLAUDE.md`
  and the skills under `.claude/` are instructions to the assistant, and no documents in this
  sense.

### 20.4 Decision records

- One file per decision in `docs/_internal/adr/`, named `NNNN-short-title.md`: context, decision,
  alternatives considered, consequences, status.
- Required for: every provisional decision of section 22, every deviation from this spec, every new
  production dependency of weight, every change to the on-disk format, and architectural boundaries.
- An ADR is not edited after acceptance except for its status; a later ADR supersedes it. When a
  document moves, the links that lead to it are corrected in the ADRs as everywhere else; a path
  that an ADR names in its text stays as it was written.

### 20.5 Notes

`docs/_internal/notes/` holds dated, informal records of problems encountered, dead ends, and spike
results: enough for someone later to avoid repeating the investigation.

### 20.6 Comments in code

- Comment why, not what. Self-explanatory code gets no comment.
- No commented-out code, decorative banners, change logs in comments, or comments that restate a type or
  a name.
- Decisions, plans, and problems are documented in ADRs and notes, not in comments. A comment may link
  to them.
- A `TODO` names a note or an issue.

### 20.7 User documentation (Phase 7)

Short pages covering: installation on each OS including unsigned-build warnings; creating, opening,
switching, and moving workspaces; editing, updates, attachments, external editors and hand-written
issues; done versus archive versus trash, automatic archiving, restoring, permanent deletion; history,
versions, configuration history, and the fact that deleting text does not purge it from history; drafts,
Problems, recovery after interruption, conflicts; themes; updating the app manually; and backups:

1. Close the app.
2. Copy the entire workspace directory.
3. Keep the copy somewhere safe.

History and journals are not backups against drive failure or deletion of the workspace.

---

## 21. Development phases

Vertical slices. Each phase ends in a working, tested state, with `pnpm check` and CI green and
`docs/_internal/progress.md` current. Later phases must not weaken guarantees established earlier.

The GitHub migrator has phases of its own, M0 to M5
([github-migrator-spec.md](github-migrator-spec.md#32-development-phases)), under the same rules.

### Phase 0 - Foundation

Deliverables: pnpm workspace with the three packages; Electron app with React renderer; strict
TypeScript; one typed IPC round trip through the restricted preload API; Zustand, Tailwind, shadcn/ui
set up; theme tokens with Light, Dark, and System switching; the security baseline of 14.2 and 14.3;
formatter, linter, scripts, repository hygiene files; CI static, test, and end-to-end smoke jobs;
dependency-rule enforcement; README, docs skeleton, ADR template, first ADRs; packaging proof of concept
(P6, P11).

Acceptance: the app runs in development; a packaged build launches on all three OS; an end-to-end smoke
test proves that the renderer cannot reach Node.js and that IPC works only through the preload API;
theme choice applies without flash and persists; `pnpm check` passes; CI passes on a pull request,
with the test and end-to-end jobs green on Windows, macOS, and Linux.

### Phase 1 - Storage core (no UI)

Deliverables: filesystem abstraction with production and fault-plan adapters; issue parser and writer
(section 6); configuration loading and validation; workspace create and open (5.7, 5.8); `state.json`
and ID allocation; transactions and recovery (10.3 to 10.5); workspace lock (10.8); session API for
create, read, list, and field and description changes with conflict detection (8.1); revisions including
capture of external changes (9.1 to 9.3); Problem and Warning classification; fixture corpus. Spikes:
P2, P3, P5, P9.

Acceptance: create and reopen a workspace; create and change issues; W1 to W4 hold over the corpus and
under property tests; unknown YAML survives; invalid and duplicate files are classified; crash-point
enumeration passes for creation and change; lock cases pass; scenarios H, I, M, O, P, Q pass;
integration tests run on three OS; coverage gate active.

### Phase 2 - Board

Deliverables: IPC for workspace and issues; welcome screen with create, open, recent; board, columns,
cards; issue creation; moving and reordering with ranks and rebalancing; quick find, filters, sorting;
active index, watching, reconciliation (section 11); a minimal Problems view and banner; the first
scenario-level end-to-end tests. Spikes: P1, P4, P10.

Acceptance: issues can be created, moved, reordered; order survives reopening; filters and sorting
change no file; external edits, creations, and deletions show up; an invalid file is listed in Problems
rather than vanishing; archive and trash are not indexed; scenarios N and R pass; end-to-end job in CI.

### Phase 3 - Editing and navigation

Deliverables: side panel; issue tabs; shared drafts; description editor with Write and Preview; preview
safety rules (14.4, 14.6); metadata editing; conflict handling in the UI (11.5); unsaved-content
prompts; shortcuts; emergency drafts (10.7).

Acceptance: scenarios A, B, G, J pass; the same draft appears in panel and tab; no duplicate tabs;
prompts behave as specified; saving a description creates a revision; unsafe Markdown cannot execute or
load remote resources.

### Phase 4 - Updates, attachments, history

Deliverables: updates with edit, delete, restore; attachments with all three import paths, the list,
deletion, and the internal protocol; Activity; Versions with diff; revision restore. Spikes: P7, P8.

Acceptance: updates stay oldest first; edits and deletions are visible in the Markdown; deleted content
is recoverable; attachment references are relative and portable; restoring a revision adds a revision;
missing attachments produce a Warning.

### Phase 5 - Archive and trash

Deliverables: lifecycle transactions including attachment directories; Archive view; manual and
automatic archiving; unarchive; Trash view with storage use; restore validation; permanent deletion;
Empty Trash.

Acceptance: scenarios C, E, F, K pass; scenario D passes at core level; crash-point enumeration passes
for every lifecycle transaction; nothing is ever deleted automatically.

### Phase 6 - Configuration

Deliverables: Settings (workspace and application parts); statuses, priorities, field modes and
visibility; bulk changes across active and archived issues (7.7); tag rename and merge; configuration
history; handling of external configuration edits (7.10).

Acceptance: renaming a status rewrites no issue; deleting a status in use goes through a bulk change;
trash is untouched; scenario D passes end to end; switching a field off loses no values; only compatible
configuration snapshots restore; crash-point enumeration passes for a bulk change.

### Phase 7 - Hardening and release

Deliverables: complete Problems and recovery screens; reconciliation robustness; security and offline
tests (18.6); Electron fuses; performance smoke test; cross-platform end-to-end and packaged smoke
tests; user documentation; release workflow; V1 artifacts.

Acceptance: all scenarios A to S pass; packaged builds pass smoke tests on three OS; no outbound
requests; manual installation from published artifacts works; documentation complete; section 24 holds.

---

## 22. Provisional decisions

Each is settled by a short spike in the named phase and recorded as an ADR.

| ID | Topic | Recommended default | The spike verifies | Phase |
|---|---|---|---|---|
| P1 | Drag and drop | dnd-kit; pick between its long-stable packages and its newer React package by maturity at that time | Cross-column moves, reordering, auto-scroll, keyboard dragging, no interference with file drops on the issue view | 2 |
| P2 | YAML | `yaml` package, Document API | Unknown keys, comments, multiline strings, hand-edited formatting; W1 and W2 | 1 |
| P3 | Durable writes | A small in-house adapter (10.3) | Real behavior on three OS, including busy files on Windows | 1 |
| P4 | Watching | chokidar (pure JavaScript) on the root only, or `fs.watch` with debouncing | Editors that save by rename, missed events, idle CPU | 2 |
| P5 | Workspace lock | The protocol of 10.8, in-house or a vetted small library | Stale detection, takeover, lost lock | 1 |
| P6 | Packaging | electron-vite + electron-builder, everything bundled | Build and launch on three OS from the pnpm workspace; fuses; signing notes of 16.2 | 0 |
| P7 | Diff view | `@codemirror/merge`, since CodeMirror is already present | Read-only diff quality; theme support | 4 |
| P8 | Attachment preview | Custom protocol handled in the main process | Path confinement, content types, CSP | 4 |
| P9 | Journal format | Redo journal of 10.4 | Crash-point enumeration over every transaction kind | 1 |
| P10 | Rank generation | A small in-house fractional index, or a vetted library after a license check | Property tests of 18.3 | 2 |
| P11 | Lint and format | Biome (accepted by the owner) | Type-aware rules catch unhandled promises in core; revisit typed ESLint once it supports the TypeScript line in use | 0 |

---

## 23. V2 candidates

Full-text search; saved filters; richer sorting; custom field types; inline card editing; WIP limits;
tag colors, descriptions, and administration; issue cross-references and dependencies; interactive task
lists; more view layouts; attachment versioning and cleanup tools; configurable history retention,
compaction, and purge; a read-only mode; schema migrations; richer diagnostics; git-aware features;
multiple windows; export; smarter draft recovery; a secondary index; spellcheck with bundled
dictionaries; localization; extended keyboard navigation and accessibility; code signing and
notarization; an ID for a new status or priority that the user can edit before it is first saved
(12.8); offering to bring back an issue file that was deleted outside the app from its last revision
(11.5); a window that is closed while a save is still being written waits for that save and does not
ask about the text as unsaved (12.9); one pass over the archive, or an index of it, for what Settings
counts there (12.8).

Nothing from this list is built in V1 "to prepare" for it.

---

## 24. Definition of done

V1 is complete when:

1. Portable local workspaces can be created, opened, switched, and copied between supported OS.
2. Issues are readable Markdown files with YAML metadata, in the format of section 6.
3. The board supports configured statuses, manual order, quick find, filters, and temporary sorting.
4. Issues are edited in the side panel and in tabs, with one shared draft per region.
5. Emergency draft recovery works.
6. Updates are chronological with visible edit and delete markers.
7. Attachments use portable relative references and can be listed and deleted.
8. Every committed change is recorded in history; earlier revisions can be inspected and restored.
9. Fields, statuses, priorities, and tags are configurable; changes account for archived issues.
10. Manual and automatic archiving work; unarchiving is one click.
11. Trash is separate, restore is validated, permanent deletion needs explicit intent, and nothing is
    deleted automatically.
12. Invalid files are reported as Problems; external changes and conflicts are handled without silent
    loss.
13. Interrupted operations are recovered or explicitly block editing.
14. The app works offline, starts no outbound request, and confines links, paths, and Markdown as
    specified.
15. Light, Dark, and System themes work.
16. Every invariant of section 3 has a named test; scenarios A to S pass; coverage gates hold.
17. Builds for Windows, macOS, and Linux pass packaged smoke tests; manual installation is documented.
18. README, docs, ADRs, and user documentation follow section 20.
19. The codebase carries no unnecessary framework or dependency complexity.

---

## Appendix A. Review notes: changes from the draft

This appendix records what the review of the 1.0 draft changed and why. Delete it once accepted.

### A.1 Structure

- 51 sections became 24. Statements repeated in several places (trash exclusion, non-goals, principles)
  now appear once.
- The guarantees scattered through the draft are collected as numbered invariants (section 3) so tests
  can name them.
- Naming: the application is napkid; the internal directory is `.napkid`; markers use the `napkid:`
  prefix.

### A.2 Defects and contradictions fixed

1. Phase order. The configuration phase required archived and trashed storage that only arrived one
   phase later. Archive and trash now come first (Phase 5), configuration after (Phase 6).
2. Workspace Problems arrived in the last phase, but invalid files are excluded from the board from the
   first board phase. A minimal Problems view moved to Phase 2.
3. Preview safety was an acceptance criterion of the phase after the one that introduces the preview. It
   moved to Phase 3.
4. The Activity example showed old and new values that the revision metadata did not store. Metadata now
   carries events with `from` and `to` (9.2).
5. Update headings stored a time without a zone while timestamps must be stored in UTC. Headings now say
   UTC, and the marker attribute is authoritative (6.4).
6. "Content version" was used throughout but never defined. Section 8.1 defines file versions, region
   hashes, and exactly what conflicts with what.
7. Restoring a long-completed issue from trash would have been archived again at once. `restored_at`
   joins the eligibility rule (8.9).
8. "Clears or invalidates" for `completed_at` is now one rule: it is removed (8.9).
9. A missing required field blocked a restore from trash but only warned on unarchive. Both now warn
   (8.10). This is a behavior change, confirmed by the owner.
10. Rank-only changes no longer touch `updated_at` and are collapsed in Activity, so reordering does not
    distort "last updated" or flood the history view.
11. The draft asked for a schema-migration engine although only one schema exists, against its own rule
    on speculative abstractions. V1 keeps the version gate only (7.9).
12. The draft asked for an OS-backed workspace lock, which Node.js does not offer without a native
    addon. Section 10.8 defines a concrete protocol instead.
13. The draft required refusing "writable" opening in several places, implying a read-only mode that was
    never specified. V1 has none: a workspace opens for editing or not at all.

### A.3 Gaps filled

- Persistence: a concrete transaction design (redo journal), recovery screen, pending operations, a
  single operation queue, injected clock and ID source.
- External edits made while the app is closed or open are captured as revisions before the app writes
  (9.3).
- Root directory rules: which files are issue candidates, that everything else is ignored, non-canonical
  names (5.2).
- Hand-written issue files as a supported way to create issues (6.7).
- Problem versus Warning classes, including unknown status and priority values (6.8).
- Writing rules W1 to W4, marker grammar, code-fence handling, and rejection of marker text in saved
  content (6.4 to 6.6).
- Encoding and line endings (5.5); contents and rebuilding of `state.json` (5.4).
- Configuration: ID rules, the full validation list, which changes rewrite issues, the effect of a
  category change, external edits, and when a snapshot can be restored (section 7).
- Tag rules (7.6). Attachment file-name rules, size confirmation, and handling of non-image files (8.6).
- UI shell: where Archive, Trash, Settings, and Problems live; welcome screen; menu; quit behavior;
  shortcuts; themes; text direction; accessibility baseline; preferences; logging (section 12).
- IPC result envelope and sender check (13.1).
- Security: fuses, permission denial, spellcheck, background networking, dropped-file paths (section 14).
- Performance targets and a reference workspace (section 15).
- Packaging caveats for macOS signing and Linux AppImage sandboxing (16.2).
- Testing: crash-point enumeration, fixture corpus, coverage gates, levels per scenario, new scenarios
  M to S (section 18).
- New sections for tooling and CI (19) and documentation (20).

### A.4 Small additions to scope

Each is cheap and closes a usability hole. Remove any you do not want.

- Light, Dark, and System themes (12.11), at the owner's request.
- Quick find by title or ID (12.7): without it a large board has no way to locate an issue.
- Attachment list with delete (8.6): the draft had no way to remove an attachment file.
- `.napkid/.gitignore` (5.6).
- Overdue marker on cards (12.3); Reveal in file manager and Copy path (12.5).
- A local log file (12.13).

### A.5 Reductions in scope

- No read-only workspace mode; no schema-migration engine (A.2 items 11 and 13).
- An incompatible configuration snapshot is refused with an explanation instead of triggering a
  migration (7.8).
- Spellcheck is off (14.5).
- Restoring a revision does not restore its historical rank (9.6).

### A.6 Stack adjustments as of 2026-11

- TypeScript's current line is the native compiler. Type-aware ESLint rules do not run on it yet, so
  linting and formatting use Biome (19.1, P11).
- pnpm now blocks install scripts unless allowed; Electron's must be allowed explicitly (4.7).
- Packaging tools still struggle with pnpm's directory layout, so everything is bundled and the packaged
  app ships without `node_modules` (4.7).
- dnd-kit exists as long-stable packages and a newer React package still before 1.0; the spike picks
  one (P1).
- The file watcher candidate is pure JavaScript, which keeps the no-native-addon rule (4.7, P4).

### A.7 Owner decisions after the review

- Repository `faboshka/napkid`; development on macOS; main use on Windows, then macOS (16.1).
- All automated test levels run on Windows, macOS, and Linux (18.2, 19.3).
- Biome for linting and formatting (P11).
- A missing required field warns on restore from trash instead of blocking (8.10).
- Light, Dark, and System themes are part of V1 (12.11).
- An earlier, unfinished implementation on another stack exists. It may be consulted as a read-only
  reference during development. It has no authority: this document decides behavior and format. Its
  workspaces do not need to open in napkid, so there is no importer for them.
- Importing GitHub issues and projects is wanted, as a separate tool outside the app (6.7). It was a
  V2 candidate until 2026-11-30; since then it is specified in
  [github-migrator-spec.md](github-migrator-spec.md) and built in `apps/migrator`
  ([ADR 0027](adr/0027-github-migrator-in-the-repository.md)).

---

## Appendix B. Open questions for the owner

1. License: MIT is proposed; confirm. Repository visibility: private or public.
2. Behavior changes still to confirm: A.2 item 13, and the items of A.4 and A.5 not yet discussed.
3. Is an Apple developer account available for signing, or are unsigned macOS builds acceptable for V1?
   The same question for a Windows signing certificate, given managed Windows machines (16.1).
4. Are the reference workspace size and the targets of section 15 right for the intended use?
5. Formatting details not stated by the owner: 2-space indentation and the formatter's default quote
   style are assumed.
