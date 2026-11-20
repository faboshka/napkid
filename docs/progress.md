# Progress

The state of the work, phase by phase. Updated whenever work stops. The phases and their acceptance
criteria are defined in [spec section 21](spec.md#21-development-phases).

## Phase checklist

| Phase | Topic | State |
|---|---|---|
| 0 | Foundation | Built and verified on macOS; merged. |
| 1 | Storage core (no UI) | Done. Merged; every job green on Windows, macOS, and Linux. |
| 2 | Board | Done. Merged; every job green on Windows, macOS, and Linux. |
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
| CI passes on a pull request, with test and end-to-end jobs green on three OS | Yes: every job of the Phase 0 pull request was green, as the owner confirmed. |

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
| 1.2 | Filesystem abstraction (10.1): path rules for INV-10, Node.js adapter, in-memory adapter, fault-plan adapter, one contract test suite run against both; durable single-file write (10.3); spike P3 | Done |
| 1.3 | Issue format (section 6): encodings, fences, markers, frontmatter through the `yaml` Document API (spike P2), in-place edits, W1 to W4, fixture corpus of 126 files, property tests | Done |
| 1.4 | Configuration (section 7): schema, loading, validation, default file | Done |
| 1.5 | Transactions and recovery (10.4, 10.5): redo journal (spike P9), staging, checks, apply, recovery on open, setting a stuck transaction aside | Done |
| 1.6 | Workspace: create (5.7), open (5.8), `state.json` and ID allocation (5.4), workspace lock (10.8, spike P5), scan with Problem and Warning classification (6.8) | Done |
| 1.7 | Session: operation queue, list, read, create, field and description changes with conflict detection (8.1), revisions and capture of external changes (9.1 to 9.3), rank generation for "top of column" | Done |
| 1.8 | Crash-point enumeration for creation and change; scenarios H, I, M, O, P, Q; named tests for the invariants this phase touches; integration tests on real directories; coverage gate for core and contracts | Done |
| 1.9 | Docs: `workspace-format.md`, architecture, testing, ADRs 0006 to 0011, findings note; the preferences store uses the core's durable write | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| Create and reopen a workspace | Verified in memory and on real directories on Windows, macOS, and Linux. |
| Create and change issues | Verified: title, status, priority, due date, tags, description. |
| W1 to W4 hold over the corpus and under property tests | Verified: every readable fixture, sixteen kinds of edit each, plus property tests for descriptions, titles, and tags. |
| Unknown YAML survives | Verified: unknown keys, comments, key order, quoting, anchors, indentation, CRLF, byte-order mark. |
| Invalid and duplicate files are classified | Verified: every Problem and Warning code of this phase has at least one fixture or scan test. |
| Crash-point enumeration passes for creation and change | Verified in memory for five kinds of operation with three crash variants per filesystem call, and for creation on a real directory. |
| Lock cases pass | Verified: the table of spec 10.8 with the two added rows, takeover, lost lock, a real ended process. |
| Scenarios H, I, M, O, P, Q pass | Verified on Windows, macOS, and Linux. Scenarios A, B, and N also pass at core level. |
| Integration tests run on three OS | Yes. They ran in the `test` job on Windows, macOS, and Linux and passed on all three. |
| Coverage gate active | Yes: 90% of lines and of branches for core and contracts, checked by `pnpm test:coverage`. Measured: core 98% lines and 94% branches, contracts 100%. |

### Invariants with a named test after this phase

INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-10, INV-11, INV-12, INV-13, INV-14. INV-9
(nothing is deleted automatically) has nothing to test yet: no operation deletes issue data before
Phase 5.

### Spikes settled

| ID | Outcome |
|---|---|
| P2 | [ADR 0006](adr/0006-frontmatter-edits-by-source-range.md). Accepted. |
| P3 | [ADR 0007](adr/0007-durable-writes.md). Accepted. |
| P5 | [ADR 0009](adr/0009-workspace-lock.md). Accepted. |
| P9 | [ADR 0008](adr/0008-redo-journal.md). Accepted. |
| P10, first part | [ADR 0011](adr/0011-rank-generation.md). Proposed; creating an issue needed a rank before Phase 2. |

Findings of the spikes: [notes/2026-11-20-phase-1-findings.md](notes/2026-11-20-phase-1-findings.md).

### CI

The run on `main` after the merge was green in every job: `static`, `test` and `e2e` on Windows,
macOS, and Linux, with the coverage thresholds on Linux and the two Windows-only tests on Windows.
Two failures on the way there, both on Windows and both fixed, are described in
[the findings note](notes/2026-11-20-phase-1-findings.md): a file in place of a folder was reported
differently there, and one end-to-end test did not allow for a slow first start.

Still open from Phase 0: the `package` workflow, started by hand (item 6 of the Phase 0 list). Run
results cannot be read from the development machine, so the owner reports them.

### To try by hand on Windows

Phase 1 has no user interface, so there is nothing new to click. What helps:

1. `pnpm install` and `pnpm check` in a plain terminal. Note any failing test by name.
2. Start the app once and switch the theme: the preferences file is now written through the core.
   Switch it twice quickly, quit, start again: the last choice must be in place.
3. If a virus scanner or a sync tool is active on the machine, run `pnpm test` twice and note whether
   any test fails only sometimes: that would point at a file being held by another program.

## Phase 2 - Board

### Milestones

| # | Milestone | State |
|---|---|---|
| 2.1 | Spec sections 5.7 to 5.9, 8.1, 8.2, 8.4, 11, 12.1 to 12.3, 12.7, 12.13, 12.14, 13 re-read; plan written | Done |
| 2.2 | Core: moving and reordering by neighbors (8.4), rebalancing a column in one transaction, the same placement for new issues and status changes (spike P10) | Done |
| 2.3 | Core: reconciliation of the root with the index (11.3 to 11.5), the app's own writes ignored (11.4), "Choose status" for a file whose only fault is an unknown status | Done |
| 2.4 | Core: watching the root, debounced, as a hint for reconciliation (11.2, spike P4) | Done on macOS; Windows and Linux not run |
| 2.5 | Contracts, main, preload: IPC for workspace and issues with events (13.2, 13.3); folder dialogs; recent workspaces in the preferences (5.9); the app-level single-instance lock; refresh when the window regains focus; File menu and View > Refresh | Done |
| 2.6 | Renderer: UI store and workspace store (12.14); welcome screen with create, open, recent (12.1); tab bar, board with columns, cards, and issue creation (12.2, 12.3, 8.2) | Done |
| 2.7 | Renderer: drag and drop with keyboard dragging (spike P1); quick find, filters, temporary sorting, collapsed columns (12.7, 8.4) | Done |
| 2.8 | Renderer: Problems banner and a minimal Problems view with Retry and Choose status (11.6) | Done |
| 2.9 | Tests: core, main, and component tests; end-to-end tests for creating, moving, reordering, reopening, external changes, and scenarios N and R | Done on macOS; Windows and Linux not run |
| 2.10 | Docs, ADRs 0011 to 0014, findings note | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| Issues can be created, moved, reordered | Verified end to end on macOS: creation from the toolbar and from a column, a drag with the pointer across columns, a drag with the keyboard within a column. |
| Order survives reopening | Verified end to end: after closing and reopening the workspace, and after restarting the app. |
| Filters and sorting change no file | Verified end to end: every file of the workspace is compared before and after. |
| External edits, creations, and deletions show up | Verified end to end and on a real directory in the core's integration tests, including a save by rename. |
| An invalid file is listed in Problems rather than vanishing | Verified end to end and in component tests. |
| Archive and trash are not indexed | Verified: files placed there do not reach the board; their IDs are still not handed out again. |
| Scenarios N and R pass | Verified at integration level in the core and end to end. |
| End-to-end job in CI | Yes: the job exists since Phase 0, now runs these tests, and was green on Windows, macOS, and Linux. |

### Spikes settled

| ID | Outcome |
|---|---|
| P1 | [ADR 0012](adr/0012-drag-and-drop.md). Accepted. |
| P4 | [ADR 0013](adr/0013-watching-and-reconciliation.md). Accepted. |
| P10 | [ADR 0011](adr/0011-rank-generation.md). Accepted, with rebalancing. |

Also decided: dialogs and list controls use the platform's own elements
([ADR 0014](adr/0014-platform-dialogs-and-controls.md)). Findings:
[notes/2026-11-20-phase-2-findings.md](notes/2026-11-20-phase-2-findings.md).

### CI

Every job was green, as the owner confirmed: `static`, and `test` and `e2e` on Windows, macOS, and
Linux. New in these runs were the watching test on a real directory, `board.spec.ts` with its pointer
and keyboard drags and its changes to files while the app runs, and the coverage step over the
Phase 2 code. One failure on the way there, the secret scan over a value in a test, is described in
[the findings note](notes/2026-11-20-phase-2-findings.md).

### To try by hand on Windows

1. Create a workspace in a plain local folder. Create a few issues, from the toolbar and from a column.
2. Drag a card to another column with the mouse. Reorder within a column. Then with the keyboard: Tab
   to a card, Space, arrow keys, Space. Close the workspace, open it from the recent list: the order
   must be the same.
3. With the board open, edit an issue file in an editor and save: the card must follow within a
   second. Create a file by hand (`id`, `title`, `status` are enough). Delete one.
4. Set a `status` in a file to something that does not exist: the card leaves the board, the banner
   appears, and Choose status in the Problems tab brings it back.
5. Quit the app with a workspace open and start it again: the welcome screen lists it. Then end the
   app from the Task Manager while a workspace is open and start it again: it must open without a
   question about the lock.
6. Start the app a second time while it runs: the first window comes to the front.
7. File menu: New Workspace, Open Workspace, Open Recent, Close Workspace. View > Refresh.
8. If you can, put a workspace into a folder that a sync tool watches and note anything odd.

## Outside the phases

| Change | State |
|---|---|
| One required check for the `ci` workflow ([ci.md](ci.md#the-required-check)) | Written. Its script was run locally against sample results: it passes only when every needed job passed. Not run on GitHub yet. |

To confirm and to do on GitHub:

1. On the pull request that brings it, the check `required` appears after `static`, `test`, and `e2e`
   and is green.
2. Then, in the branch rule for `main`, require the status check `required` and take the single jobs
   off the list.

## Not built yet

Nothing is stubbed: what exists is complete for what it claims to do.

Board and workspaces:

- A click on a card does nothing: the side panel, issue tabs, and the issue view are Phase 3. Until
  then an issue's fields other than its status are set when it is created or in its file.
- The Problems view has Retry and Choose status. Open in editor and Reveal in file manager, and the
  complete recovery screen with the affected paths, are Phase 7. The dialog for an interrupted change
  offers Try again and setting the change aside.
- `config.yaml` is not watched; a change to it by another program is picked up when the workspace is
  next opened (Phase 6).
- Switching or closing a workspace asks nothing, because there are no drafts yet (Phase 3).
- Window size and position are not remembered, and there is no log file (spec 12.13).
- Auto-scroll during a drag in a long column and a board with several hundred cards were not
  measured (Phase 7).

Storage core:

- Updates, attachments, lifecycle, configuration changes, drafts: Phases 3 to 6. The journal already
  has the `move` and `remove` steps they need, tested at its own level.
- The filesystem interface has no `copyFile` yet (attachments, Phase 4).
- Revisions are written and the newest one is read; listing, verifying, and restoring them is Phase 4.

App shell:

- The theme switcher sits in the header. It moves to Settings when Settings exists (Phase 6).
- Help menu (About, log folder, releases page): with the features behind it (spec 12.13).
- Renderer coverage is measured but has no threshold before Phase 3.
- No application icon; builds carry the default Electron icon.
- Third-party license notices for the bundled packages are not generated yet (Phase 7).

## Open questions

For the owner. None blocks Phase 3.

1. The editor of Phase 3 injects styles, as the Radix dialogs would have
   ([ADR 0014](adr/0014-platform-dialogs-and-controls.md)), and may need the content policy to allow
   inline styles. The owner knows; it is asked with the evidence before the policy is changed.
2. From the [reference project review](notes/2026-11-12-reference-project-review.md#not-covered-by-the-spec-questions-for-the-owner):
   Q10 and Q15 belong to Phases 4 and 6.

Settled by the owner after Phase 2:

- The recent list names a workspace by its name, its folder, and the folder above it. No full path.
- The dialog for a new issue stays as it is: every field that is switched on, and the description
  box. No separate title-only input.

Set aside by the owner for now. Each stays as it is until the phase that needs an answer:

- The maintainer contact of the Debian package: `electron-builder.yml` carries a placeholder address
  built from the GitHub user name. Needed before a Linux package is published (Phase 7).
- The interface font: the system font stack, no font bundled (review question Q24).
- `tslib` (0BSD) as a transitive production dependency, `skipLibCheck`, and Markdown that no tool
  formats: as described in `dependencies.md`, `development.md`, and
  [ADR 0001](adr/0001-lint-and-format-with-biome.md).
- Spec Appendix B: repository visibility, signing certificates for macOS and Windows, the performance
  targets of section 15, and the behavior changes of A.2 item 13, A.4, and A.5. Signing and the
  targets matter in Phase 7.

## Next: Phase 3 - Editing and navigation

- Side panel and issue tabs with one shared draft per issue and region; no duplicate tabs.
- Description editor with Write and Preview (CodeMirror 6, react-markdown with remark-gfm), under the
  preview safety rules of spec 14.4 and 14.6. The content policy question of ADR 0014 comes up here.
- Metadata editing in the issue view; conflict handling in the interface (spec 11.5).
- Unsaved-content prompts, the shortcuts of spec 12.10, and emergency drafts (spec 10.7).
- Scenarios A, B, G, J; the 70% coverage floor for the renderer.

Decided by the owner for this phase (review questions Q17 to Q19); each goes into the spec with the
code that implements it:

- Ctrl/Cmd+click on a card and a context menu on it open the issue in a tab, next to the middle click
  of spec 12.3.
- Ctrl/Cmd+Enter saves the text being edited, next to Ctrl/Cmd+S (spec 12.10).
- Closing a tab with unsaved text asks Save, Discard, or Cancel also when the side panel shows the
  same issue (spec 12.9 as written).
