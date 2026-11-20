# Progress

The state of the work, phase by phase. Updated whenever work stops. The phases and their acceptance
criteria are defined in [spec section 21](spec.md#21-development-phases).

## Phase checklist

| Phase | Topic | State |
|---|---|---|
| 0 | Foundation | Built and verified on macOS; merged. |
| 1 | Storage core (no UI) | Built and verified on macOS. Windows and Linux unverified until the workflows have run. |
| 2 | Board | Not started |
| 3 | Editing and navigation | Not started |
| 4 | Updates, attachments, history | Not started |
| 5 | Archive and trash | Not started |
| 6 | Configuration | Not started |
| 7 | Hardening and release | Not started |

## Phase 0 - Foundation

### Milestones

| # | Milestone | State |
|---|---|---|
| 0.1 | Spec in `docs/spec.md`; owner inputs collected; reference project reviewed | Done |
| 0.2 | Repository hygiene files; root manifest; pnpm workspace; base TypeScript configuration | Done |
| 0.3 | `packages/contracts`: result envelope, error codes, channels and schemas of the app group | Done |
| 0.4 | `packages/core`: issue ID and file name rules (spec 5.2), with property tests | Done |
| 0.5 | `apps/desktop`: main, preload, renderer; security baseline (spec 14.2, 14.3); typed IPC round trip | Done |
| 0.6 | Themes: Light, Dark, System; stored in application preferences; set before the window exists | Done |
| 0.7 | Tooling: Biome, scripts, dependency-rule enforcement, docs ASCII check | Done |
| 0.8 | Tests: unit, component, end-to-end smoke | Done |
| 0.9 | CI workflows: `ci`, `package`, `audit` | Written; not run yet |
| 0.10 | Packaging proof of concept | Done on macOS; Windows and Linux configured, not launched |
| 0.11 | Documentation: README, CLAUDE.md, docs, ADR template and five ADRs, notes | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| The app runs in development | Verified on macOS: development server, hot-reload policy, IPC, no page errors. |
| A packaged build launches on all three OS | macOS (Apple silicon): verified with `pnpm smoke:packaged`. Windows, Linux, and the Intel macOS build: not verified. |
| An end-to-end smoke test proves the renderer cannot reach Node.js and IPC works only through the preload API | Verified on macOS (6 tests). Windows and Linux: not verified. |
| The theme choice applies without flash and persists | Persistence, the scheme being set before the window exists, and the matching window background are tested. That nothing visibly flashes is a judgment by eye and has not been made. |
| `pnpm check` passes | Yes: format, lint, docs check, 10 type-check projects, 131 tests. |
| CI passes on a pull request, with test and end-to-end jobs green on three OS | Not seen from the development machine. Phase 0 was merged through a pull request; whether every job was green is for the owner to confirm. |

### Spikes settled

| ID | Outcome |
|---|---|
| P6 | [ADR 0002](adr/0002-packaging-and-bundling.md), [packaging note](notes/2026-11-12-packaging-spike.md). Accepted for macOS; Windows and Linux pending. |
| P11 | [ADR 0001](adr/0001-lint-and-format-with-biome.md). Accepted. |
| Optional-field convention (spec 4.6) | [ADR 0003](adr/0003-optional-fields.md). Accepted. |

### To confirm after the first push

In the `ci` workflow:

1. All three jobs start and the pinned actions resolve. The action versions are newer majors than
   the ones commonly documented; their inputs were read from the pinned commits, not seen running.
2. `static`: the gitleaks download passes its checksum check and the scan finds nothing.
3. `test` and `e2e` are green on `windows-2025`, `macos-15`, and `ubuntu-24.04`.
4. `e2e` on Linux: the sandbox step and `xvfb-run` work, and the app starts with its sandbox on.
5. On a second run, the pnpm store and the Electron download are restored from the cache.

Then start the `package` workflow by hand and check:

6. All three systems build, `pnpm smoke:packaged` passes on each, and the artifacts are attached to
   the run: DMG and ZIP (two architectures), NSIS installer and ZIP, Debian package and AppImage.

### To try by hand on Windows

1. `pnpm install`, `pnpm check`, `pnpm test:e2e`, `pnpm dev` in a plain terminal (PowerShell or cmd).
2. From the `package` workflow artifacts: run the installer as a normal user. It must not ask for
   administrator rights. Note what SmartScreen says. Start the app, switch the theme, quit, start it
   again: the theme must still be the chosen one, with no flash of the other theme.
3. Unpack the ZIP anywhere and start `napkid.exe` from it: the same checks.
4. With the theme set to System, change the Windows color mode while the app is open: it must follow.
5. The View menu: Theme changes the theme; there is no Help menu and no developer tools.

## Phase 1 - Storage core

Everything in this phase lives in `packages/core`, with shared rules and shapes in
`packages/contracts`. No IPC and no UI: those start in Phase 2.

### Milestones

| # | Milestone | State |
|---|---|---|
| 1.1 | Spec sections 3, 5 to 11, 13.4, 18 re-read; plan written | Done |
| 1.2 | Filesystem abstraction (10.1): path rules for INV-10, Node.js adapter, in-memory adapter, fault-plan adapter, one contract test suite run against both; durable single-file write (10.3); spike P3 | Done on macOS; Windows and Linux not run |
| 1.3 | Issue format (section 6): encodings, fences, markers, frontmatter through the `yaml` Document API (spike P2), in-place edits, W1 to W4, fixture corpus of 126 files, property tests | Done |
| 1.4 | Configuration (section 7): schema, loading, validation, default file | Done |
| 1.5 | Transactions and recovery (10.4, 10.5): redo journal (spike P9), staging, checks, apply, recovery on open, setting a stuck transaction aside | Done |
| 1.6 | Workspace: create (5.7), open (5.8), `state.json` and ID allocation (5.4), workspace lock (10.8, spike P5), scan with Problem and Warning classification (6.8) | Done |
| 1.7 | Session: operation queue, list, read, create, field and description changes with conflict detection (8.1), revisions and capture of external changes (9.1 to 9.3), rank generation for "top of column" | Done |
| 1.8 | Crash-point enumeration for creation and change; scenarios H, I, M, O, P, Q; named tests for the invariants this phase touches; integration tests on real directories; coverage gate for core and contracts | Done on macOS; Windows and Linux not run |
| 1.9 | Docs: `workspace-format.md`, architecture, testing, ADRs 0006 to 0011, findings note; the preferences store uses the core's durable write | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| Create and reopen a workspace | Verified in memory and on a real directory (macOS). |
| Create and change issues | Verified: title, status, priority, due date, tags, description. |
| W1 to W4 hold over the corpus and under property tests | Verified: every readable fixture, sixteen kinds of edit each, plus property tests for descriptions, titles, and tags. |
| Unknown YAML survives | Verified: unknown keys, comments, key order, quoting, anchors, indentation, CRLF, byte-order mark. |
| Invalid and duplicate files are classified | Verified: every Problem and Warning code of this phase has at least one fixture or scan test. |
| Crash-point enumeration passes for creation and change | Verified in memory for five kinds of operation with three crash variants per filesystem call, and for creation on a real directory. |
| Lock cases pass | Verified: the table of spec 10.8 with the two added rows, takeover, lost lock, a real ended process. |
| Scenarios H, I, M, O, P, Q pass | Verified on macOS. Scenarios A, B, and N also pass at core level. |
| Integration tests run on three OS | Written to run in the `test` job on all three. Run on macOS only so far. |
| Coverage gate active | Yes: 90% of lines and of branches for core and contracts, checked by `pnpm test:coverage`. Measured: core 98% lines and 94% branches, contracts 100%. |

### Invariants with a named test after this phase

INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-10, INV-11, INV-12, INV-13, INV-14. INV-9
(nothing is deleted automatically) has nothing to test yet: no operation deletes issue data before
Phase 5.

### Spikes settled

| ID | Outcome |
|---|---|
| P2 | [ADR 0006](adr/0006-frontmatter-edits-by-source-range.md). Accepted. |
| P3 | [ADR 0007](adr/0007-durable-writes.md). Accepted for macOS; Windows and Linux pending. |
| P5 | [ADR 0009](adr/0009-workspace-lock.md). Accepted. |
| P9 | [ADR 0008](adr/0008-redo-journal.md). Accepted. |
| P10, first part | [ADR 0011](adr/0011-rank-generation.md). Proposed; creating an issue needed a rank before Phase 2. |

Findings of the spikes: [notes/2026-11-20-phase-1-findings.md](notes/2026-11-20-phase-1-findings.md).

### To confirm after the next push

In the `ci` workflow:

1. `test` is green on `windows-2025`, `macos-15`, and `ubuntu-24.04`. The core's integration tests
   create real directories, links, and processes there for the first time.
2. On Windows, the two tests named "busy files on Windows" ran and passed. They start PowerShell to
   hold a file open; they have never run anywhere.
3. On Windows, the fixture files arrived with their bytes intact: the test "holds the exact bytes it
   was written with" passes. It fails if the checkout converted line endings.
4. On Windows, the test of a linked issue file either ran or skipped itself; the junction test ran.
5. On Linux, the step "Tests with the coverage thresholds" ran and passed.
6. `static`: the secret scan and the docs ASCII check pass with the new files.

Still open from Phase 0, because run results cannot be seen from the development machine: that all
jobs of the Phase 0 pull request were green, and the `package` workflow (item 6 of the Phase 0 list).

### To try by hand on Windows

Phase 1 has no user interface, so there is nothing new to click. What helps:

1. `pnpm install` and `pnpm check` in a plain terminal. Note any failing test by name.
2. Start the app once and switch the theme: the preferences file is now written through the core.
   Switch it twice quickly, quit, start again: the last choice must be in place.
3. If a virus scanner or a sync tool is active on the machine, run `pnpm test` twice and note whether
   any test fails only sometimes: that would point at a file being held by another program.

## Not built yet

Nothing is stubbed: what exists is complete for what it claims to do.

Storage core:

- Rebalancing a column (spec 8.4) arrives with moving and reordering in Phase 2. Until then, when no
  rank fits in front of the first issue of a column, a new issue shares that rank and both show a
  Warning; and issues without a rank sort above a new issue until they are changed
  ([ADR 0011](adr/0011-rank-generation.md)).
- Nothing watches the workspace root (Phase 2). A file changed by another program is noticed when
  that issue is next read or changed, or at the next opening; the Problems of other files are
  refreshed only at opening.
- A Problem caused by an unknown status cannot be fixed from the session yet ("Choose status",
  Phase 2).
- Moving and reordering, updates, attachments, lifecycle, configuration changes, drafts: Phases 2
  to 6. The journal already has the `move` and `remove` steps they need, tested at its own level.
- The filesystem interface has no `copyFile` yet (attachments, Phase 4).
- Revisions are written and the newest one is read; listing, verifying, and restoring them is Phase 4.
- The session is not connected to IPC. The only part of the core the app uses is the durable write.

App shell, unchanged since Phase 0:

- The application menu has only Quit, the Edit roles, and View > Theme. Workspace commands, Refresh,
  and Help (About, log folder, releases page) arrive with the features behind them (spec 12.13).
- The theme switcher sits in the header of the shell. It moves to Settings when Settings exists
  (Phase 6).
- The welcome screen is a placeholder: name, tagline, version. Create, open, and the recent list are
  Phase 2.
- No log file yet (spec 12.13). Internal errors of the main process go to its standard error stream.
- Window size and position are not remembered (spec 12.13).
- No single-instance lock for the app (spec 10.8); the workspace lock exists.
- Renderer coverage is measured but has no threshold before Phase 3.
- No application icon; builds carry the default Electron icon.
- Third-party license notices for the bundled packages are not generated yet (Phase 7).

## Open questions

For the owner. None blocks Phase 2.

1. Three reading rules were decided without an answer and wait for confirmation
   ([ADR 0010](adr/0010-reading-hand-written-files.md), points 1 to 3): timestamps with a fraction of
   a second are valid; an unquoted title or tag that YAML types as a number or boolean is read as
   text; `tags: feature` stays a Warning. The other rules of that record fill gaps of the spec and are
   written into it; say so if one of them is not what you want.
2. From the [reference project review](notes/2026-11-12-reference-project-review.md#not-covered-by-the-spec-questions-for-the-owner):
   Q1 (a second record of used IDs) and Q13 (the extension of revision snapshots) were answered by
   following the spec as written; both are cheap to change now and expensive after the first real
   workspace. Q10, Q15, and Q16 belong to Phases 4, 6, and 2. Q17 to Q23 concern the interface.
3. The Debian package needs a maintainer contact. `electron-builder.yml` carries a placeholder
   address built from the GitHub user name. What should it be?
4. The interface uses the system font stack; no font is bundled (review question Q24).
5. `tslib` (0BSD) is a transitive production dependency and is noted in `dependencies.md` as
   acceptable. Confirm.
6. `skipLibCheck` is on, for the reason in `development.md`. Confirm.
7. Markdown is not formatted by a tool ([ADR 0001](adr/0001-lint-and-format-with-biome.md)). Confirm.
8. From spec Appendix B: repository visibility (it decides whether runner minutes cost anything);
   signing certificates for macOS and Windows; the performance targets of section 15; the behavior
   changes of A.2 item 13, A.4, and A.5 that were not discussed yet.

## Next: Phase 2 - Board

- IPC for workspace and issues: the session behind typed calls and events, absolute paths kept in the
  main process.
- Welcome screen with create, open, and recent workspaces; the application-level single-instance lock.
- Board, columns, cards, issue creation; moving and reordering with ranks, and rebalancing (spike P10,
  drag and drop spike P1).
- Watching the root and reconciliation (section 11, spike P4); a minimal Problems view with "Choose
  status"; quick find, filters, temporary sorting.
- The first scenario-level end-to-end tests (N and R).
