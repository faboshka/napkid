# Progress

The state of the work, phase by phase. Updated whenever work stops. The phases and their acceptance
criteria are defined in [spec section 21](spec.md#21-development-phases). The GitHub migrator has
phases of its own, M0 to M5, defined in
[section 32 of its specification](github-migrator-spec.md#32-development-phases).

## Phase checklist

| Phase | Topic | State |
|---|---|---|
| 0 | Foundation | Built and verified on macOS; merged. |
| 1 | Storage core (no UI) | Done. Merged; every job green on Windows, macOS, and Linux. |
| 2 | Board | Done. Merged; every job green on Windows, macOS, and Linux. |
| 3 | Editing and navigation | Done. Merged; every job green on Windows, macOS, and Linux. |
| 4 | Updates, attachments, history | Done. Merged; every job green on Windows, macOS, and Linux. |
| 5 | Archive and trash | Done. Merged; every job green on Windows, macOS, and Linux. |
| 6 | Configuration | Done. Merged; every job green on Windows, macOS, and Linux. |
| 7 | Hardening and release | Done. Merged, and released: the owner published napkid 1.0.0 on 2026-12-08 ([the release](#the-release-of-100-on-2026-12-08)). Every job of `ci` is green on Windows, macOS, and Linux, the packaging with its smoke test on all three included, as the owner confirmed on 2026-11-26. Installed and gone through by hand on Windows, by the owner's word of 2026-12-06; nothing was said of Linux: see [Phase 7](#phase-7---hardening-and-release). |

## Migrator checklist

| Phase | Topic | State |
|---|---|---|
| M0 | Rules and documents | Written and checked on macOS on 2026-11-30, and merged that day. No single run was read; the branch rule lets a pull request in only when the check `required` passed, as the owner said on 2026-12-03: see [M0](#m0---rules-and-documents). |
| M1 | Extraction and the spike | Done. Merged on 2026-12-01; the owner reported CI green. On 2026-12-01 the owner ran the spike four times against two real projects, which corrected one query of the migrator and the spike itself: see [M1](#against-github-on-2026-12-01). Three things were not seen against GitHub, for want of a project that has them: an upload of a private repository, the project of a user, a pull request among the items. |
| M2 | Baseline migrator | Built and verified on macOS on 2026-12-01: a project becomes a workspace that opens, in the tests and against a stand-in for `gh`. The owner migrated a real project the same day: 974 items became a workspace that validated, and that the owner opened in the app and found right. Merged on 2026-12-01; the owner reported CI green: see [M2](#m2---baseline-migrator). |
| M3 | Attachments | Built and verified on macOS on 2026-12-01: the three modes, with downloads tested against a network that exists only in the tests. On the same day the owner migrated the roadmap with downloads: 159 of 163 uploads were fetched, the workspace passed validation, and the pictures of the issue the owner opened in the app show. Merged on 2026-12-01; the owner reported CI green: see [M3](#m3---attachments). Does not hold the release. |
| M4 | Historical activity (optional) | Built and verified on macOS on 2026-12-01, on the owner's word to go on with the next phase, in the shape that [Appendix B of the specification](github-migrator-spec.md#appendix-b-open-questions-for-the-owner) recommends: the changes of status are read, and one of them can give the time of completion. On the same day the owner ran a dry run against the roadmap: GitHub answered for every issue, with 1683 changes of status. Merged on 2026-12-01. No single run was read; the branch rule lets a pull request in only when the check `required` passed, as the owner said on 2026-12-03: see [M4](#m4---historical-activity). One line of output was added after the merge and goes with the pull request of M5 ([Outside the phases](#outside-the-phases)). Does not hold the release. |
| M5 | Hardening and distribution | Built and verified on macOS on 2026-12-03: the migrator is one file of the napkid release, with a smoke test of that file, a hardened run, and its documentation. Merged on 2026-12-03; the owner reported CI green, after one failure that led to a fix in the app: see [M5](#m5---hardening-and-distribution). Nothing of it was tried by hand on Windows. With it every phase of the migrator is built. Its file is one of those of napkid 1.0.0, released on 2026-12-08 ([the release](#the-release-of-100-on-2026-12-08)). |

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
| 0.9 | CI workflows: `ci`, `package`, `audit` | Written. `ci` has run for every pull request since, and `package` is one of its jobs since Phase 7. Whether `audit` has run was not recorded |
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

Still open from Phase 0 when this phase ended: the `package` workflow, started by hand (item 6 of
the Phase 0 list). Since Phase 7 it runs as a job of `ci` for every pull request, and it has been
green on the three systems since 2026-11-26. Run results cannot be read from the development
machine, so the owner reports them.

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

## Phase 3 - Editing and navigation

From spec sections 8.1, 8.3, 10.7, 11.5, 12.3 to 12.6, 12.9, 12.10, 14.4, 14.6, and 21.

### Milestones

| No. | Milestone | State |
|---|---|---|
| 3.1 | Spike: the editor and the preview under the content policy | Done: the editor lives in a shadow tree and the policy is unchanged ([ADR 0015](adr/0015-editor-in-a-shadow-tree.md)) |
| 3.2 | Core: emergency drafts in `.napkid/recovery/drafts/` with list, save, discard; scenario G at integration level (A and B exist since Phase 1) | Done |
| 3.3 | Contracts and IPC: the recovery group, external links (spec 14.6), reveal and copy path, the close guard of the window | Done |
| 3.4 | Renderer state: issue store (details, drafts, conflicts); tabs and side panel in the UI store; the navigation layer | Done |
| 3.5 | Side panel and issue tabs; card gestures | Done |
| 3.6 | Issue view: header and metadata editing (spec 8.3) | Done |
| 3.7 | Description: Preview under the safety rules, Write mode with CodeMirror, Save and Cancel | Done |
| 3.8 | External changes in open views (spec 11.5): conflict, reload, compare; file gone; file invalid | Done |
| 3.9 | Unsaved-content prompts (spec 12.9) and shortcuts (spec 12.10) | Done |
| 3.10 | Emergency drafts in the interface: backup, announcement on open, Recover and Discard | Done |
| 3.11 | Component tests, the 70% floor for the renderer, end-to-end scenarios A, B, G, J | Done |
| 3.12 | Docs, ADRs 0015 to 0017, findings note | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| Scenarios A, B, G, J pass | Verified end to end on macOS, and at the levels below: A and B in the core since Phase 1 and now in the stores and components; G in the core in memory and on a real directory; J in the preview's component tests. |
| The same draft appears in panel and tab | Verified end to end and in component tests: text typed in one view is in the other, in both directions. |
| No duplicate tabs | Verified end to end for every gesture that opens a tab, and in the tests of the UI store. |
| Prompts behave as specified | Verified end to end for closing a tab and closing the window (Save, Discard, Cancel, Escape), and in component tests for the panel, the workspace, and opening another workspace from the toolbar and the menu. |
| Saving a description creates a revision | Verified end to end: one revision more after a save, two after a save over an external edit (the external edit is recorded first). |
| Unsafe Markdown cannot execute or load remote resources | Verified end to end: no request leaves the app, no script runs, no image, script, or frame element exists in the preview. Verified in component tests for raw HTML of several kinds and for links of every scheme. |
| Renderer coverage of at least 70% of lines, enforced | Yes: the floor is in `vitest.config.ts`. Measured: 98% of lines. |

### Decisions

- [ADR 0015](adr/0015-editor-in-a-shadow-tree.md): the editor in a shadow tree. This settles the
  question that ADR 0014 left open: the content policy is not relaxed.
- [ADR 0016](adr/0016-external-links-are-confirmed-in-the-main-process.md): links are checked and
  confirmed in the main process.
- [ADR 0017](adr/0017-drafts-and-unsaved-text.md): where a draft lives and when the app asks.
- Findings: [notes/2026-11-20-phase-3-findings.md](notes/2026-11-20-phase-3-findings.md).

### CI

The first run of the pull request: `static` and `test` green on Windows, macOS, and Linux, with the
coverage floors on Linux. `e2e` failed on all three systems, in one test each and for three
different reasons, all in the tests and none in the app: a key press that no keyboard sends (Linux),
a restart right after a kill (Windows), and a limit of five seconds for the first write of a run
(macOS). They are described in [the findings note](notes/2026-11-20-phase-3-findings.md) and fixed.
After the fixes every job was green on all three systems, `required` included, as the owner
confirmed.

### To try by hand on Windows

1. Click a card: the side panel opens. Drag its left edge. Open another card: the panel changes.
2. Open a tab with the expand button of the panel, with the small button on a card, with Ctrl+click,
   with the middle button, and from the context menu of a card. There must be one tab per issue.
   Close tabs with their X, with the middle button, and with Ctrl+W. Ctrl+W on the Board does nothing.
3. Change title (Enter, and Escape to revert), status, priority, due date, and tags. Each must be in
   the file at once.
4. Description: Write, type, undo with Ctrl+Z, redo with Ctrl+Y, save with Ctrl+S and with
   Ctrl+Enter. Paste text from another program. Type a few lines of right-to-left text if you can.
5. Type in the description without saving, then: open a tab for the same issue (the text is there),
   close the tab (it asks), close the window (it asks; Cancel keeps it open), open another card (the
   first one gets a tab with a dot).
6. With unsaved text in the editor, change the description in another editor and save there: the
   notice appears and Save is disabled. Try Compare versions and Reload current text.
7. Type in a description, wait three seconds, end napkid from the Task Manager, start it again and
   open the workspace: the draft is offered. Recover it. If napkid does not appear at the first
   start right after it was ended, start it once more, and tell me that it happened.
8. Put a link into a description and click it: the system asks first, and Open Link opens the
   browser. Try an `http` link: it is not opened.
9. More actions in the issue view: Reveal in file manager opens Explorer with the file selected;
   Copy file path puts a path with backslashes on the clipboard.

## Phase 4 - Updates, attachments, history

From spec sections 6.4, 8.1, 8.5, 8.6, 9, 10.7, 12.5, 14.4, and 21.

### Milestones

| No. | Milestone | State |
|---|---|---|
| 4.1 | Core: updates. Add, edit, delete, restore as changes of an issue (spec 8.5), with the conflict rule of spec 8.1 and one revision each | Done |
| 4.2 | Core: history. List revisions from their metadata, read one with its hash verified, restore one (spec 9.2, 9.6) | Done |
| 4.3 | Core: attachments. File name rules, import without overwriting, list with "referenced", delete, the Warning for a missing file (spec 8.6, 6.8) | Done |
| 4.4 | Core: emergency drafts for updates (spec 10.7) | Done |
| 4.5 | Spike P8: the attachment protocol under the content policy. Contracts, IPC, and main process for attachments and history | Done ([ADR 0018](adr/0018-attachments-protocol-and-import.md)) |
| 4.6 | Interface: updates in the issue view, with drafts, conflicts, and tombstones | Done |
| 4.7 | Interface: attachments. File dialog, drop, paste, the list, images and links in the preview | Done |
| 4.8 | Spike P7: the difference view. Interface: Activity, Versions, preview, difference, Restore | Done ([ADR 0019](adr/0019-difference-view.md)) |
| 4.9 | Component and end-to-end tests; crash-point enumeration for the new changes; deliberate defects | Done on macOS; Windows and Linux not run |
| 4.10 | Docs, ADRs 0018 to 0020, findings note | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| Updates stay oldest first | Verified end to end on macOS, on screen and in the file, and in the core's tests. A new update is added at the end of the updates region. |
| Edits and deletions are visible in the Markdown | Verified end to end: the file is read after each step for `edited_at` and `(edited)`, and for `deleted_at`, `(deleted)`, and the tombstone text, with the ID and the time of the update unchanged. |
| Deleted content is recoverable | Verified end to end: after the deletion the text is in no place but one snapshot of the history, and Restore brings it back from there. In the core, a crash at every step of that restore leaves the old or the new state. |
| Attachment references are relative and portable | Verified end to end: the file holds `attachments/000001/...` with forward slashes and percent-encoding, no path of the workspace or of the source, and no address of the app. On a real directory: names are made safe for every system, and a name that differs only in case does not replace a file. Not verified: a workspace carried from one operating system to another (scenario L). |
| Restoring a revision adds a revision | Verified end to end: six revisions after five, every earlier file of the history unchanged byte for byte, and the new one records `revision_restored` with the revision it came from. |
| Missing attachments produce a Warning | Verified end to end: after the file is deleted in the app, for a hand-written issue when the workspace is opened, and gone again after the file is put back and the workspace refreshed. In the core also after a restore that brings a reference back. |

### Spikes settled

| ID | Outcome |
|---|---|
| P7 | [ADR 0019](adr/0019-difference-view.md). Accepted. |
| P8 | [ADR 0018](adr/0018-attachments-protocol-and-import.md). Accepted. |

Findings: [notes/2026-11-20-phase-4-findings.md](notes/2026-11-20-phase-4-findings.md).

### What was run, on macOS, on 2026-11-20

| Check | Result |
|---|---|
| `pnpm check` | Passed: format, lint, docs check, 10 type-check projects, 2138 tests. The 2 tests that need the Windows sharing rules skip themselves here. |
| `pnpm test:coverage` | Passed its floors. Measured, in lines: contracts 100%; the directories of the core between 96% and 100%; the issue view 98%, the stores 97%. |
| `pnpm test:e2e` | 35 tests, 10 of them new. Seven complete runs, six passed. The one failure was a check in this phase's history test that depended on two saves falling into different seconds. It was corrected; the three new files then passed five times in a row, and the four complete runs after that passed. |
| `pnpm package`, `pnpm smoke:packaged` | Passed for the Apple silicon build. The Intel build is made and was not started. |
| gitleaks over the history and over a copy of the working tree | Nothing found. |
| `pnpm deps:audit` | No known vulnerabilities. |
| Deliberate defects | 41 put into the new code, one at a time; a test failed for each. |

### Decisions beyond the spikes

[ADR 0020](adr/0020-updates-and-restoring-a-revision.md): what the spec left open for updates and
for restoring a revision. It was built without an answer from the owner, who confirmed it on
2026-11-21. The single points are under [Open questions](#open-questions).

### CI

Every job was green on Windows, macOS, and Linux, `required` included, as the owner confirmed.
That covers the attachment tests on a real directory on Windows, the coverage floors on Linux, and
the three new end-to-end files on all three systems.

### To try by hand on Windows

1. Updates: add two, edit one, delete one, restore it. Look at the file in an editor after each
   step. Type an update, wait three seconds, end napkid from the Task Manager, start it again: the
   update is offered under "Recovered drafts".
2. Attach a file with Add files. Then drag a file from Explorer onto the issue. Then copy an image
   file in Explorer and paste it into the description, and take a screenshot (Win+Shift+S) and paste
   that: the first keeps its name, the second is named `pasted-...png`. Each time a reference appears
   where the cursor is.
3. Attach two files with the same name from different folders, and one whose name differs only in
   case: none replaces another.
4. Save, and look at the image in the preview. Click a link to a file that is not an image: Explorer
   opens with the file selected. The same from the button in the list.
5. Delete an attachment that the text still refers to: the preview says the file is missing, and the
   card and the issue view show a Warning. Put a file with that name back by hand and press Refresh:
   both are gone.
6. If you have a file above 100 MB: attach it, answer Skip, then attach it again and answer Attach.
   Note how long it takes and whether the window stays responsive.
7. History: open it, read the Activity, switch to Versions, pick a revision, look at Preview and
   Difference, in the light and in the dark theme. Restore an old revision: the issue changes, and
   the list has one revision more.
8. Change the text of a snapshot in `.napkid\history\000001\` by hand and pick that revision: it is
   marked as damaged and cannot be restored.

## Phase 5 - Archive and trash

From spec sections 5.1, 6.2, 8.7 to 8.11, 9.2, 9.7, 10.4, 12.5, 12.8, 12.9, 13.2, and 21.

### Milestones

| No. | Milestone | State |
|---|---|---|
| 5.1 | Core: the lifecycle fields as edits of an issue file; the events `archived`, `unarchived`, `trashed`, `restored_from_trash` | Done |
| 5.2 | Core: archive and move to trash, from the board and from the archive, with the attachment folder | Done |
| 5.3 | Core: unarchive and restore from trash, validated first (spec 8.8, 8.10): replacements for a status or priority that is gone, the rank rule, refusals with the reason | Done |
| 5.4 | Core: the lists of archived and trashed issues, an issue of either on demand, storage use of the trash | Done |
| 5.5 | Core: permanent deletion and Empty Trash, each one transaction (spec 8.11) | Done |
| 5.6 | Core: automatic archiving (spec 8.9): the rule as a pure function, and the run that archives what is due | Done |
| 5.7 | Core: crash-point enumeration for every lifecycle transaction; scenarios C, D, E, F, K; tests on a real directory | Done on macOS; one test there runs on Windows only |
| 5.8 | Contracts, IPC, main process, preload: the `lifecycle` group and its event | Done |
| 5.9 | Interface: Archive and Move to trash in the issue view, with the question about unsaved text; the read-only view of an archived or trashed issue | Done |
| 5.10 | Interface: the Archive tab and the Trash tab with storage use, the restore dialog, the confirmations, the notice after automatic archiving | Done |
| 5.11 | Component and end-to-end tests; deliberate defects | Done on macOS; Windows and Linux not run |
| 5.12 | Docs, ADRs 0021 and 0022, findings note | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| Scenario C passes | Verified in memory and on a real directory on macOS: the issue is read from `.napkid/archive/` with plain file calls, its reference leads to the attached file byte for byte, and after unarchiving the status is kept, the issue is on the board, and every earlier revision is unchanged. Also end to end, with the image shown from the archive. |
| Scenario E passes | Verified as unit tests of the rule and in the core with a clock: archived to the second after 30 days, on the board again after unarchiving, not archived for another 30 days, `completed_at` unchanged throughout. |
| Scenario F passes | Verified by fault injection: a crash at every filesystem call of archiving an issue with two attachments leaves everything on the board or everything in the archive. A crash right after the commit point is finished when the workspace is next opened. When it cannot be finished, the workspace does not open for editing, and the issue and both attachments are still there. |
| Scenario K passes | Verified in memory and on a real directory on macOS: file, attachment folder, history, and drafts are gone, nothing else is, and the next two issues get new IDs, also after reopening. End to end as well. |
| Scenario D passes at core level | Verified in the core: the status of a trashed issue is taken out of `config.yaml` while the workspace is closed; the trash is byte for byte what it was; restore answers with the missing status and moves nothing; with a replacement the issue is restored. End to end is Phase 6. |
| Crash-point enumeration passes for every lifecycle transaction | Yes, in memory: archive, archive over an external edit, unarchive, unarchive into a column that is re-ranked, trash from the board and from the archive, restore, permanent deletion, Empty Trash, automatic archive. Old or new state byte for byte, each issue in one place, no debris, INV-6 and INV-8. Not repeated on a real directory. |
| Nothing is ever deleted automatically | Verified: after an automatic archive every file that was there is there with its content, the moved ones in the archive, and the trash is untouched (INV-9, in the core and end to end). Only Delete permanently and Empty Trash remove issue data, each after a confirmation, and neither removes a link or what a link points at. |

### Decisions

- [ADR 0021](adr/0021-lifecycle-transactions.md): the steps of a transition and of a deletion, and
  their order. Accepted.
- [ADR 0022](adr/0022-archive-and-trash-open-points.md): what the spec left open. It was built
  without an answer from the owner, who confirmed it on 2026-11-21. The single points are under
  [Open questions](#open-questions).
- Findings: [notes/2026-11-21-phase-5-findings.md](notes/2026-11-21-phase-5-findings.md).

### What was run, on macOS, on 2026-11-21

| Check | Result |
|---|---|
| `pnpm check` | Passed: format, lint, docs check, 10 type-check projects, 2270 tests. The 3 tests that need the Windows sharing rules skip themselves here. |
| `pnpm test:coverage` | Passed its floors. Measured, in lines: contracts 100%; the directories of the core between 96% and 100%; the new views 96%, the stores 97%. |
| `pnpm test:e2e` | 39 tests, 4 of them new. Five complete runs passed, the last two on the final code, and the new file passed five times in a row on it. One run before that failed in the new test of automatic archiving, which compared with a text that held the time of a second later; it was corrected. |
| `pnpm package`, `pnpm smoke:packaged` | Passed for the Apple silicon build. The Intel build is made and was not started. |
| gitleaks over the history and over a copy of the working tree | Nothing found. |
| `pnpm deps:audit` | No known vulnerabilities. |
| Deliberate defects | 71 put into the new code, one at a time. 70 were caught at once; the test that missed the last one was sharpened, and all 71 are caught now. |

No dependency was added.

### CI

Every job was green on Windows, macOS, and Linux, `required` included, as the owner confirmed.
That covers the lifecycle tests on a real directory on Windows, with the test that runs only
there, the coverage floors on Linux, and `lifecycle.spec.ts` on all three systems.

### To try by hand on Windows

1. Archive an issue with an attached image from the menu of its view. The card goes, and the panel
   shows the issue as archived, with the image. In Explorer: the file is in `.napkid\archive\` and
   its folder in `.napkid\archive\attachments\`.
2. Open the Archive tab from the toolbar, click the title, read the issue, press Unarchive. The
   issue is on the board where it was, and its attachments are back in `attachments\`.
3. Open an attached file of an issue in another program and keep it open, then archive the issue.
   A banner should say that the change is recorded and waits, and for which file. Close the other
   program and press Try again in the banner. Tell me what the message looks like.
4. Type in a description without saving and choose Archive: it asks first. Try Cancel, then Save.
5. Move three issues to the trash. In the Trash tab: read the storage use, restore one, delete one
   for good (read what the question names), and empty the trash. Look into `.napkid\trash\` and
   `.napkid\history\` afterwards.
6. Create an issue after that: its ID is higher than every ID before, the deleted ones included.
7. Automatic archiving: close the workspace, change `completed_at` of a completed issue in its file
   to a date two months ago, and open the workspace again. A notice says one issue was archived;
   View archive shows it. Nothing else may have moved.
8. In `.napkid\config.yaml`, with the workspace closed, remove the status of an archived issue. Open
   the workspace and unarchive it: napkid asks for a status first.

## Phase 6 - Configuration

From spec sections 5.1, 5.5, 6.8, 7, 8.9, 9.2, 10.4, 11.1 to 11.3, 12.8, 12.9, 12.11, 13.2 to 13.4,
18.5 (scenario D), and 21.

### Milestones

| No. | Milestone | State |
|---|---|---|
| 6.1 | Core: `config.yaml` is changed in place, by source ranges, so that comments, unknown keys, and layout stay (INV-2, review question Q15) | Done |
| 6.2 | Core: configuration history (spec 7.8): snapshots with their metadata, retention, the first snapshot when a workspace is created | Done |
| 6.3 | Core: saving a configuration (spec 7.7): validated, conditional on the version it was based on, one transaction with its snapshot; a save that changes nothing does nothing | Done |
| 6.4 | Core: bulk changes: how often each status and priority is used by active and archived issues, deleting one in use with a replacement, changing the category of a status; the preflight; progress | Done |
| 6.5 | Core: tags: the known tags, rename, merge (spec 7.6) | Done |
| 6.6 | Core: configuration history: list, preview, and restore of a compatible snapshot | Done |
| 6.7 | Core: changes to `config.yaml` by other programs (spec 7.10, 11.2): watched, adopted when valid, refused when not, with editing blocked and a Problem | Done |
| 6.8 | Core: crash-point enumeration for a bulk change; tests on a real directory | Done on macOS |
| 6.9 | Contracts, IPC, main process, preload: the configuration, `configHistory`, and `tags` operations, and their events | Done |
| 6.10 | Interface: the Settings tab, workspace part: name, statuses, priorities, fields, archiving, history limit | Done |
| 6.11 | Interface: replacements for a deleted status or priority, progress of a bulk change, tags, configuration history; the application part with the theme | Done |
| 6.12 | Component and end-to-end tests, scenario D end to end; deliberate defects | Done on macOS; Windows and Linux not run |
| 6.13 | Docs, ADRs 0023 and 0024, findings note | Done |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| Renaming a status rewrites no issue | Verified in the core and end to end: every file but `config.yaml` and its snapshot is byte for byte what it was, and in `config.yaml` one value changed, with a comment and an unknown key of another program still in place. The same holds for recoloring, reordering, adding, a default, a field mode, the archiving settings, and deleting what nothing carries. |
| Deleting a status in use goes through a bulk change | Verified in the core, on a real directory, and end to end: without a replacement it is refused and nothing changes; with one, the active and the archived issues carry the new status, each with a revision of source `migration`, in the one transaction that changes `config.yaml`. The same for a priority, for a status that changes its category, and for tags. |
| Trash is untouched | Verified for every bulk change: the trash is byte for byte what it was, in the core, in every state of the crash sweeps, on a real directory, and end to end. |
| Scenario D passes end to end | Yes: an issue is trashed, its status is deleted in Settings with nothing asked and nothing rewritten, the trashed file is unchanged, Restore says the status is gone and moves nothing, and with another status the issue is back on the board. |
| Switching a field off loses no values | Verified in the core and end to end: the issue file is unchanged while the field is off, a change to the issue meanwhile leaves the values in place, the card and the issue view do not show them, and they show again when the field is switched on. |
| Only compatible configuration snapshots restore | Verified in the core: a version that lacks a status or a priority that an active or archived issue carries is refused with the list of what is missing, and nothing changes; what only a trashed issue carries is no obstacle. A damaged version and one that is no usable configuration are refused too. |
| Crash-point enumeration passes for a bulk change | Yes, in memory: deleting a status and a priority in use across the board and the archive, a change of category, a change that removes an old snapshot, restoring a version, renaming a tag, and the snapshot an opening records. Old or new state byte for byte, the trash the same in both, no debris, INV-6 and INV-8. Not repeated on a real directory. |

### Decisions

- [ADR 0023](adr/0023-configuration-changes.md): how the configuration is changed, the order of the
  transaction, the history of versions, changes by other programs. Accepted.
- [ADR 0024](adr/0024-configuration-open-points.md): what the spec left open. It was built without
  an answer from the owner, who confirmed it on 2026-11-21. The single points are under
  [Open questions](#open-questions).
- Findings: [notes/2026-11-21-phase-6-findings.md](notes/2026-11-21-phase-6-findings.md).

### What was run, on macOS, on 2026-11-21

| Check | Result |
|---|---|
| `pnpm check` | Passed: format, lint, docs check, 10 type-check projects, 2464 tests. The 3 tests that need the Windows sharing rules skip themselves here. One run before the last failed in one test, which waits for the system's watcher: a change made a millisecond after opening was not reported by the system. The test now makes its first change until it is noticed, and passed forty times in a row ([findings](notes/2026-11-21-phase-6-findings.md#a-change-right-after-opening-can-go-unreported)). |
| `pnpm test:coverage` | Passed its floors. Measured, in lines: all files 92.6%; contracts 100%; the directories of the core between 96% and 100%; the Settings view 96.7%, the stores 97.7%. |
| `pnpm test:e2e` | 47 tests, 8 of them new. Two complete runs passed on the final code, and the new file passed five times in a row on it. Its first run had one failure, in the test: it expected the Cancel button of a dialog to have the focus, where the dialog puts the focus on its first control. |
| `pnpm package`, `pnpm smoke:packaged` | Passed for the Apple silicon build. The Intel build is made and was not started. |
| gitleaks over the history and over a copy of the working tree | Nothing found. |
| `pnpm deps:audit` | No known vulnerabilities. |
| Deliberate defects | 115 put into the new code, one at a time. 111 were caught at once. Three were caught after a test was added or sharpened for each; the fourth changed nothing, because the code it was in did nothing, and that code was removed. All 114 that are left are caught. |

No dependency was added.

### CI

Every job was green in the end and the pull request is merged, as the owner confirmed on
2026-11-22. On the way the `e2e` job on Windows failed once, in the cleanup after a test, for a
reason in the test fixtures: see [Outside the phases](#outside-the-phases).

### To confirm after the push

1. `static`: the secret scan passes over the new tests.
2. `test` on Windows: the tests of the configuration on a real directory. One of them changes a
   `config.yaml` with CRLF line endings; one waits for the system's watcher to report changes to
   `.napkid\config.yaml` written in place and by rename; one puts a junction in place of the history
   folder of the configuration and expects nothing to be written through it.
3. `test` on Linux: the coverage floors, and the same watcher test.
4. `e2e` on Windows and Linux: `settings.spec.ts`. It writes `config.yaml` while the app is open and
   waits for the app to notice, and it compares files below `.napkid/` byte for byte.
5. `required` is green.

### To try by hand on Windows

1. Open Settings from the toolbar. Rename the workspace and a status, press Save settings. The title
   of the window, the header, and the column follow. In Notepad, `.napkid\config.yaml` differs in
   those two values only.
2. With napkid open, add a comment line to `config.yaml` in Notepad and save. Settings shows a new
   version, "Changed by another program", within a moment. Change something in Settings and save:
   the comment is still in the file, and the line endings are what Notepad left.
3. Have issues in one status on the board, in the archive, and in the trash. Delete that status in
   Settings: it asks what the issues get and counts the board and the archive, not the trash. Save:
   it says how many files it rewrites. Afterwards look at the three files; the one in the trash is
   unchanged.
4. In Notepad, change `default: backlog` to a status that does not exist, and save. The toolbar shows
   Problems, the Problems tab names `.napkid/config.yaml`, and Settings says why it cannot be
   changed. Put the line right again: Settings opens up without a restart.
5. Rename a tag in Settings, and merge two. Look at an issue file on the board and one in the
   archive.
6. Restore version 1 in Settings. `config.yaml` is what it was when the workspace was created.
7. Change something in Settings and close the window without saving: it asks. Cancel, then close the
   Settings tab: it asks again.
8. Keep an issue file open in a program that locks it (Word does), then delete the status of that
   issue in Settings and save. A banner should say that the change is recorded and waits for the
   file. Press Try again while Word still has the file: it says that it is still blocked. Close
   Word, press Try again: the banner goes, and the status is gone from the board and from Settings.

## Phase 7 - Hardening and release

From spec sections 6.8, 10.5, 10.6, 11, 12.8, 12.13, 14, 15, 16, 17, 18, 19.3, 20.7, 21, and 24.
Planned on 2026-11-24.

### Milestones

| No. | Milestone | State |
|---|---|---|
| 7.1 | Problems view (spec 11.6, 6.8): Open in the default editor and Reveal in the file manager for an entry, done by the main process; the details of an entry | Done on macOS: one entry for a file with Retry, Open in editor, and Reveal in file manager; a link is never handed to another program; 12 deliberate defects, all caught |
| 7.2 | Recovery screen (spec 10.5): the operation, every path it touches, the one that stopped it and why, where its content is kept; Try again; setting it aside | Done on macOS: the screen shows the change, what stopped it, its files, and where its content is kept, and says where it went after it was set aside; 17 deliberate defects, all caught |
| 7.3 | Reconciliation (spec 11.2, 11.3): a watcher that broke is set up again; a workspace folder that is gone is said to be gone; a test for each of the four triggers | Done on macOS: a watcher that ended is started again on the next focus or Refresh; a folder that is gone closes the workspace with its own message, also when the lock is what finds it gone; the window shows one message when a workspace stops; 18 deliberate defects, 16 caught at once and 2 after a test was added for each |
| 7.4 | App shell (spec 12.13): a log file with a size limit; the Help menu with About, the log folder, and the releases page; window size and position and the width of the side panel are remembered | Done on macOS: the log in `logs/` of the profile, two files of a megabyte at most; Help with About, the log folder, and the releases page behind the question a link gets; the window and the side panel open as they were left; 37 deliberate defects, all caught, six of them by the end-to-end tests alone |
| 7.5 | Security and offline tests (spec 18.6): what exists is set against the six points and the gaps are filled; the requests of every end-to-end test are checked, not of one | Done on macOS: every end-to-end test now fails when its app sent a request to anywhere else, shown with a request that was let through on purpose; two new tests for what the page is refused: scripts, styles, frames, sockets, evaluated code, permissions, embedded pages, developer tools |
| 7.6 | SVG attachments shown inline, on the condition the owner set: only if it is shown that no script runs. A spike with tests comes first; an ADR records the result either way | Done on macOS: shown inline, as an image and in no other way ([ADR 0025](adr/0025-svg-attachments-are-shown-as-images.md)). A drawing with script in every place it can carry it is drawn and nothing runs, loads, or leads anywhere; opened as a page of its own, as a control, the script does run |
| 7.7 | Scenarios (spec 18.5): H end to end; P by its name; L with workspaces made on each system and opened on the others, in CI | Done on macOS: H has its end-to-end test; P was named already; for L every system makes one workspace with a fixed clock and fixed IDs, finds it to be the bytes that a list in the fixtures holds, and opens and uses it as another machine. The hand-over of real folders between the systems of CI was tried locally and left out: it needs jobs that pass files to each other, and proves nothing that equal bytes do not |
| 7.8 | Performance smoke test (spec 15): the reference workspace is generated, the four measures are reported, a `perf` workflow runs it by hand; what earlier phases left as "not measured" is measured | Done on macOS: `pnpm perf` makes the two workspaces of the spec and reports; the `perf` workflow is written and has not run. On an Apple M1 Max: 200 issues open in 0.13 s (target 0.5 s), the reference workspace in 0.9 s (target 2 s), a field edit and a card move are on disk in 0.09 s at the median (target 0.15 s). Without a target: one pass over 10,000 archived files takes 3.3 s, so the Archive tab takes 4.4 s and the counts in Settings, which read the archive twice, 7.3 s |
| 7.9 | Packaged smoke test (spec 18.2): start, create a workspace, create an issue, quit; the fuses are checked on the built app | Done on macOS: the packaged build starts, makes a workspace and an issue through its own page, shows the card, closes the workspace, and quits; the script then finds the issue file and no lock, reads the five fuses out of the binary, and finds the notices. The build is started with the three things a release build must ignore, set in earnest. Windows and Linux: by the `package` job of `ci`, green on both as the owner confirmed on 2026-11-26 |
| 7.10 | Third-party notices (spec 16.3, 17): generated from the dependency inventory and shipped in every artifact | Done: `pnpm notices` writes the license of each of the 215 bundled packages from the inventory, refuses a license without a note, and runs before every packaging; the notices and the app's own license are in every build |
| 7.11 | Application icon: the owner supplies two candidates, a plain generated one is made, the three are compared, and the choice goes into the build | Done on macOS with the owner's choice of 2026-11-24, the sleeping figure, as drawn: `apps/desktop/build/icon.svg` is the source, `pnpm icons` renders the pictures, macOS gets the one with a margin. A variant for small sizes was shown to the owner and stays out of the build. The files are in plain Git, as the owner settled |
| 7.12 | Release (spec 19.3, 16.3): a `release` workflow for a version tag that builds on three systems, runs the packaged smoke test, and makes a draft release with the artifacts, their checksums, and notes; `package` also runs for tags | Written. `release` itself has never run, because it needs a tag; the `package` workflow that it calls has been green on the three systems since 2026-11-26. `release` for a tag `v<version>` checks that the tag is the version of the app and that the version has its notes, calls `package` on three systems, checks that every file of spec 16.2 is there, and makes a draft release with the artifacts, the notices, and their checksums. Everything but the draft is the `package` workflow, which `ci` now runs for every pull request and every push to `main`, as a job that `required` needs. The check of the files was tried on made-up files; nothing else of the workflows can be tried here |
| 7.13 | User documentation (spec 20.7): `docs/user/` | Done: ten short pages in [`docs/user/`](../user/README.md), every topic of spec 20.7, with the names of the controls as the app has them. The way to bring back an issue file that was deleted outside the app, which the owner asked to have documented, has a test of the core behind it. The steps for unsigned builds are written from what the systems are known to do: no build has been downloaded and installed yet. The notes of the first release are in [`docs/releases/1.0.0.md`](../releases/1.0.0.md), under the version that is proposed |
| 7.14 | Section 24 gone through point by point; architecture, testing, CI, and development docs; ADRs; findings note | Done: [below](#definition-of-done-spec-section-24); [ADR 0026](adr/0026-hardening-and-release-open-points.md) for what the spec left open; [findings](notes/2026-11-24-phase-7-findings.md) |

### Acceptance criteria

| Criterion (spec section 21) | State |
|---|---|
| All scenarios A to S pass | Yes. Each has a test that names it, at the level the spec asks for, and the jobs are green on Windows, macOS, and Linux, as the owner confirmed on 2026-11-26 |
| Packaged builds pass smoke tests on three OS | Yes, in CI: the `package` job builds on each system, the build makes a workspace and an issue and quits, its fuses are read from the binary, and on macOS the signature of every build is verified. Green on all three, as the owner confirmed on 2026-11-26 |
| No outbound requests | Yes. Each of the 59 end-to-end tests fails if its app sent a request to anywhere else, and none did, on any of the three systems; the points of spec 18.6 have their tests ([testing.md](../dev/testing.md#security-and-offline-tests)) |
| Manual installation from published artifacts works | Open: nothing has been published. From a build of CI for `main`, downloaded with a browser, the installation on macOS 27 with Apple silicon works as the user page describes it, as the owner found on 2026-11-26. Windows and Linux: not tried |
| Documentation complete | Written: user documentation, the notes of the release, and the developer documents. The pages on installation and the notes are to be read again with the first draft release in hand |
| Section 24 holds | By the tests, yes ([below](#definition-of-done-spec-section-24)). What is left is by hand: installing on Windows and Linux, a folder carried between two systems, and the release itself |

### Decided by the owner when the phase was planned, on 2026-11-24

- An issue file that is deleted outside the app is not offered back (review question Q16). Not in
  V1; the user documentation says how to copy the last revision back by hand.
- An SVG attachment is to be shown inline if it is certain that no script runs when it is shown
  (milestone 7.6).
- The ID of a new status or priority stays generated from its name in V1. An ID that can be edited
  is for a later version (spec section 23).
- The icon: the owner supplies two candidates and wants them compared with each other and with a
  generated one (milestone 7.11).

### Definition of done (spec section 24)

| No. | Point | State |
|---|---|---|
| 1 | Portable local workspaces can be created, opened, switched, and copied between supported OS | Holds: created, opened, and switched end to end; copied in the test of scenario L, which makes the same bytes on Windows, macOS, and Linux and opens a copy as another machine. Still the owner's, once for each release: one folder carried by hand between two systems |
| 2 | Issues are readable Markdown files with YAML metadata, in the format of section 6 | Holds: the fixture corpus, W1 to W4, and [workspace-format.md](../workspace-format.md) |
| 3 | The board supports configured statuses, manual order, quick find, filters, and temporary sorting | Holds: `board.spec.ts`, the tests of the board model |
| 4 | Issues are edited in the side panel and in tabs, with one shared draft per region | Holds: `issue.spec.ts`, the component tests of the issue view |
| 5 | Emergency draft recovery works | Holds: scenario G, in the core and end to end with an app that is ended abruptly |
| 6 | Updates are chronological with visible edit and delete markers | Holds: `updates.spec.ts` |
| 7 | Attachments use portable relative references and can be listed and deleted | Holds: `attachments.spec.ts`, scenario C; a reference with a name beyond ASCII is in the workspace of scenario L |
| 8 | Every committed change is recorded in history; earlier revisions can be inspected and restored | Holds: INV-6 and INV-7 by name, `history.spec.ts` |
| 9 | Fields, statuses, priorities, and tags are configurable; changes account for archived issues | Holds: `settings.spec.ts`, the tests of the configuration in the core |
| 10 | Manual and automatic archiving work; unarchiving is one click | Holds: scenario E, `lifecycle.spec.ts` |
| 11 | Trash is separate, restore is validated, permanent deletion needs explicit intent, and nothing is deleted automatically | Holds: scenarios D and K, INV-9 by name |
| 12 | Invalid files are reported as Problems; external changes and conflicts are handled without silent loss | Holds: INV-1, INV-3, and INV-13 by name, scenarios A, B, N, and R |
| 13 | Interrupted operations are recovered or explicitly block editing | Holds: the crash-point enumeration (scenarios F and M), INV-5 end to end with the recovery screen |
| 14 | The app works offline, starts no outbound request, and confines links, paths, and Markdown as specified | Holds on all three systems: every end-to-end test fails if its app sent a request elsewhere; the six points of spec 18.6 are set against their tests in [testing.md](../dev/testing.md#security-and-offline-tests) |
| 15 | Light, Dark, and System themes work | Holds: scenario S |
| 16 | Every invariant of section 3 has a named test; scenarios A to S pass; coverage gates hold | Holds on all three systems: INV-1 to INV-13 and scenarios A to S are each in the title of a test, the scenarios at the level spec 18.5 names; the coverage floors pass |
| 17 | Builds for Windows, macOS, and Linux pass packaged smoke tests; manual installation is documented | Holds: the packaged smoke test passes on all three systems in CI. Installation is documented in [user/installation.md](../user/installation.md); it was tried on macOS with a build that was downloaded, and not yet on Windows or Linux |
| 18 | README, docs, ADRs, and user documentation follow section 20 | Holds: the ASCII check passes over 62 files, the links of the user pages were checked, ADRs 0025 and 0026 record the decisions of the phase |
| 19 | The codebase carries no unnecessary framework or dependency complexity | Holds: Phase 7 added no dependency; what is bundled is listed in [dependencies.md](../dev/dependencies.md) |

So V1 is complete by its own definition, as far as tests and CI can say. What is left is the
owner's, by hand: installing on Windows and Linux from a build, a folder carried between two
systems, and the release itself. The last criterion of the phase, installation from published
artifacts, stays open until something is published.

### Decisions

- [ADR 0025](adr/0025-svg-attachments-are-shown-as-images.md): SVG attachments are shown as images,
  on the owner's condition. Accepted.
- [ADR 0026](adr/0026-hardening-and-release-open-points.md): what the spec left open, nineteen
  points. Accepted: the owner confirmed it on 2026-12-03.
- Findings: [notes/2026-11-24-phase-7-findings.md](notes/2026-11-24-phase-7-findings.md).

### What was run, on macOS, on 2026-11-24

| Check | Result |
|---|---|
| `pnpm check` | Passed on the final code: format, lint, docs check over 62 files, 10 type-check projects, 2535 tests. The 3 tests that need the Windows sharing rules skip themselves here. |
| `pnpm test:coverage` | Passed its floors. Measured, in lines: all files 92.0%; contracts 100%. |
| `pnpm test:e2e` | 59 tests, 11 of them new in this phase. Two complete runs passed on the final code. The two new files passed five times in a row, and so did the new tests of the other files. |
| `pnpm package`, `pnpm smoke:packaged` | Passed for the Apple silicon build: it started, made a workspace and an issue, and quit; its fuses are set, and its notices are in it. The Intel build is made and was not started. |
| After the version was set to 1.0.0 | `pnpm check` (2535 tests), `pnpm test:e2e` (59 tests, one run), `pnpm package`, and `pnpm smoke:packaged` passed again; the packaged build reports itself as napkid 1.0.0. |
| After the lock rule was built (spec 10.8) | `pnpm check` (2543 tests, 8 of them new), `pnpm test:coverage` (floors passed, 92.0% of lines), `pnpm test:e2e` (59 tests, two complete runs, and the test of the folder that goes away and comes back five times in a row), `pnpm package` with `pnpm smoke:packaged`, gitleaks over the history and a copy of the tree, and `pnpm deps:audit` all passed. 13 deliberate defects were put into the rule, one of them into the built app, and all were caught. |
| The `package` job of `ci`, and the `release` workflow | Not run: no workflow can be run here. The files were read back as YAML, and the check that every file of a release is there was tried on made-up files: a complete set passes, a missing package and another version fail. |
| The same with one fuse left on, as a control | Failed, as it must, and named the fuse. |
| `pnpm perf` | Ran three times during the phase; the numbers are in the [findings](notes/2026-11-24-phase-7-findings.md#performance-measured-for-the-first-time). Not run again on the final code. |
| gitleaks over the history and over a copy of the working tree | Nothing found. |
| `pnpm deps:audit` | No known vulnerabilities. |
| Deliberate defects | 109 put into the new code, one at a time. 107 were caught at once, and two after a test was added for each ([findings](notes/2026-11-24-phase-7-findings.md#what-the-deliberate-defects-found)). |

No dependency was added.

Not run at all: anything on Windows or Linux, and the `package`, `perf`, and `release` workflows.

### To confirm after the push

1. `static`: the secret scan over the new tests, scripts, and documents; the linter leaves
   `apps/desktop/build` alone; the docs check over 62 files.
2. `test` on Windows and Linux: scenario L (`integration/portable.test.ts`). It is the first time
   that bytes made on Windows and on Linux are compared with bytes made on macOS. If it fails, the
   message names the files whose content differs.
3. `test` on Windows: the folder that goes away and comes back
   (`integration/real-directory.test.ts`). It removes a junction in the path above an open
   workspace and makes it anew, which was never tried on Windows
   ([findings](notes/2026-11-24-phase-7-findings.md#moving-an-open-folder-and-windows)).
4. `test` on Linux: the coverage floors with the new modules, and the tests of a watcher that ends.
5. `e2e` on Windows and Linux: `shell.spec.ts` (the log, the Help menu, and the window that opens
   as large as it was left, under a virtual display on Linux), `recovery.spec.ts`, the test of the
   hostile SVG, which compares screenshots, the test of the Problems actions, which compares paths
   of the system, and the folder that goes away in `board.spec.ts`.
6. `e2e` on every system: no test fails with a message that starts with `INV-11: the app sent
   requests`. Every test is now checked for that.
7. `required` is green.
8. The `package` job of `ci`, which every pull request now runs and `required` needs: `version`,
   then `package` on each system with the build, the packaged smoke test with its workspace and
   its issue, the fuses read from the binary of that system, and the notices, then `assets`. On
   Windows and Linux everything in `package` runs for the first time, so `required` may well be
   red at first for reasons that are in the packaging and not in the app. `assets` expects one `.exe`,
   two `.dmg`, three `.zip`, one `.deb`, one `.AppImage`, and the notices, each under the version;
   the names on Windows and Linux were never seen here, so a failure there may be the check and
   not the build. The summary of the run lists the files, and the artifact `release-assets` holds
   them: the installer and the ZIP for the hand tests below are in it.
9. The `perf` workflow, started by hand once it is on `main`: it ends green and its summary holds
   the table.

### To try by hand on Windows

With the installer and the ZIP of the `ci` run of the pull request (the artifact `release-assets`).
Any `ci` run has them; the next is that of the pull request of M0. This list is tried now and not
left to the release, which waits for the migrator (the owner's decision of 2026-11-30):

1. Start the installer. Note what Windows says about the unsigned program, and whether More info
   and Run anyway are there. It should ask for no administrator rights. napkid is in the Start
   menu with its icon; the icon is in the taskbar and in the title bar; Help > About says the
   version.
2. Unpack the ZIP into a folder and start `napkid.exe` from it.
3. Problems: with a workspace open, write `000099.md` with Notepad, with any text and no header.
   The banner comes. In the Problems tab, Open in editor starts the program Windows has for `.md`
   files, or the entry says that the system could not open the file; Reveal in file manager opens
   Explorer with the file selected. Give the file a header in Notepad
   ([how](../user/other-programs.md#writing-an-issue-file-by-hand)): it leaves the list and is on the
   board.
4. Try to rename the folder of the open workspace in Explorer. Expected: Explorer refuses, because
   the folder is in use. If it lets you, napkid should close the workspace with the message that
   the folder is gone, at the latest when its window gets the focus. Either way, say which it was.
5. Put a workspace on a USB stick, open it, and pull the stick out. napkid closes the workspace
   and says that the folder is gone or cannot be reached. Put the stick back and open the
   workspace again from the list of recent ones: it opens at once, and nothing is asked.
6. Help > Open Log Folder opens Explorer in the `logs` folder. `napkid.log` starts with a line
   that names the version and `win32`, and holds no text of an issue.
7. Help > napkid Releases... asks, with the full address. Cancel opens nothing; Open Link opens the
   browser.
8. Resize and move the window, close napkid, start it: same place, same size. Maximize, close,
   start: maximized. With a second screen: move the window there, close, unplug the screen, start:
   the window is on the screen that is left.
9. Change the width of the side panel, close napkid, start it, open an issue: the same width.
10. Attach an SVG file to an issue. It is shown as a picture in the preview, as a PNG is.
11. Scenario L by hand: copy a workspace folder from the Mac to the Windows machine, `.napkid`
    included, and open it there. Everything is there and nothing is listed under Problems. Change
    an issue, copy the folder back, and open it on the Mac.
12. Remove napkid in Settings > Apps. The workspaces are untouched.

### After the merge: the first build that was downloaded

On 2026-11-24 the owner took the disk image that CI had built for the pull request, on macOS 27
with Apple silicon. macOS called the app damaged, and with the mark of the download taken off, the
app was ended as it started. The build was broken: the packaging tool signs nothing for a pull
request, so the fuses were set and the app was never signed afterwards
([findings](notes/2026-11-24-phase-7-findings.md#the-first-download-a-build-that-was-never-signed)).
Builds for `main` and for a tag are signed.

- The `package` workflow now asks for signing in every build, and the packaged smoke test verifies
  the signature of every macOS build. Replayed here: a build packaged as for a pull request is
  ended at launch and fails the smoke test; with signing asked for it is signed and passes; a
  bundle with a file added after signing fails on the signature alone.
- A first explanation, that the app was whole and macOS only worded its refusal that way, was
  wrong, and the user page on installation had been rewritten around it. The page now says what is
  expected of a whole build and what a build that ends at once means.
- Run for this change, on macOS: `pnpm check`, three packaging runs (as a pull request, as a pull
  request with signing, and one control), and `pnpm smoke:packaged` against each. The app itself is
  unchanged.
- Not explained: why the smoke test of CI passed for the broken build, when the same kind of build
  is ended at once on the development machine.
- A whole build, packaged here and marked as downloaded, was tried by the owner the same day.
  macOS said that Apple could not verify that napkid is free of malware, which is the message for
  an app that is whole and not notarized. No Open Anyway was offered under Privacy & Security.
  With the mark of the download taken off by the command, the app started and ran. The user page
  describes exactly that.
- Confirmed by the owner on 2026-11-26, after the change was merged: builds of CI are signed now.
  The build of the pull request has a whole signature. The build of `main`, downloaded with a
  browser, is refused at its first start with the message that Apple could not verify it, offers
  no Open Anyway on macOS 27, and runs once the mark of the download is taken off with the
  command. The user page describes exactly that.

### What only the owner can do

- Answer the [open questions](#open-questions).
- Read the `package` job of `ci` on the pull request of this phase. It is the first time the
  installers and packages for Windows and Linux are built and started at all.
- Start the `perf` workflow by hand, after the merge, for numbers from a second machine.
- Now, before the migrator is built: install on Windows by hand from the files of a `ci` run and go
  through [the list above](#to-try-by-hand-on-windows-7). The pull request of M0 builds them.
- For the release, after M2 and M5 of the migrator: push the tag `v1.0.0` that starts `release`,
  read the draft, install from its files on Windows by hand once more, and publish it
  ([ci.md](../dev/ci.md#release)).
- Open on one system a workspace that was made on another, once per release (scenario L).

## M0 - Rules and documents

From sections 0, 3, 5, and 32 of [the migrator's specification](github-migrator-spec.md). Planned
and written on 2026-11-30. No product code.

### Decided by the owner when the phase was planned, on 2026-11-30

1. The rules are amended and the migrator lives in this repository
   ([ADR 0027](adr/0027-github-migrator-in-the-repository.md)).
2. The author of a GitHub comment is kept as a first line of the update's text and as an `author`
   attribute on its marker.
3. The owner's draft of the specification is saved in a revised form, with an appendix that lists
   every change.
4. Reads against a real GitHub project are run by the owner, with a script that only reads.

Decided the same day, after M0 was written:

5. napkid 1.0.0 is released after the baseline of the migrator, that is after M2 and M5. M3 and M4
   do not hold the release, and the addition to the core does not wait for a tag. The installation
   by hand on Windows is tried before, from a build of CI
   ([the list](#to-try-by-hand-on-windows-7), [what only the owner can do](#what-only-the-owner-can-do)).

### Milestones

| # | Milestone | State |
|---|---|---|
| M0.1 | The check that keeps the app, the core, and the contracts offline: the architecture test for built-in modules, the linter for functions | Done |
| M0.2 | [github-migrator-spec.md](github-migrator-spec.md): the draft, revised against the repository | Done |
| M0.3 | [ADR 0027](adr/0027-github-migrator-in-the-repository.md) | Done |
| M0.4 | The codebase review that the draft asked for ([note](notes/2026-11-30-migrator-codebase-review.md)) | Done |
| M0.5 | `docs/spec.md` (1.3, 4.3, 4.5, 6.7, 14.1, 18.6, 19.1, 20.2, 21, 23, A.7) and `CLAUDE.md` amended; `architecture.md`, `testing.md`, `development.md` say what the check does | Done |

### Acceptance criteria

| Criterion (migrator spec, section 32) | State |
|---|---|
| The format as it exists is understood | Read from the code, with the spec beside it; the note gives what a generator can reuse, function by function. |
| The points of reuse are written down | In the note, and as section 3 of the specification. |
| Required changes are apart from optional ones | In the note: one function in the core with two small additions, two exports, a writer for a configuration that is not the default. Nothing else. |
| No product code | Apart from documents, three files changed: `scripts/dependency-rules.ts`, its test, and `biome.json`. |
| `pnpm check` passes | Yes: see below. |

### Decisions taken while writing

They are in the specification, most of them in its
[Appendix A](github-migrator-spec.md#appendix-a-changes-from-the-draft), and wait for the owner's
reading.

- The offline check covers all of the app, not only the core and the contracts as planned: the main
  process may not import a module that starts a program or opens a connection either. Nothing had
  to change for it; no source file did so.
- `populateWorkspace` takes the configuration together with the issues and writes a complete
  workspace into an empty directory, `config.yaml` last. The plan had the workspace created and
  configured through the session first and the issues added after. Then `config.yaml` would have
  been the first file, and a migration that was cut off would have left a directory that napkid
  takes for a workspace.
- Issues are imported in the order of their creation, and stand in their columns in that order.
- The first revision of an imported issue has source `external` and the time of the migration,
  which is what napkid records by itself for a file without history (spec 9.3). `migration` was
  not used: it means a bulk change of the configuration (spec 7.7).
- A test of an acceptance scenario of the migrator is named `MIG-A` to `MIG-M`, because the bare
  letters belong to spec 18.5.

### What was run, on macOS, on 2026-11-30

- `pnpm check`: format, lint, the docs check (65 files), 10 type-check projects, 2547 tests passed
  with the 3 Windows-only ones skipped. Four of the tests are new, in the tooling project.
- The lint rule, tried with a file written for the purpose and removed again: in the core, an
  import of `electron` and the use of `fetch` and of `WebSocket` were each refused.
- gitleaks over the history (32 commits) and over a copy of the files as they are, the new ones
  included: no finding.
- The links of the new and the changed documents, with a script written for the purpose: none
  broken.
- Not run: `pnpm test:coverage`, `pnpm test:e2e`, `pnpm package`, `pnpm smoke:packaged`. No source
  file of the app, the core, or the contracts changed.

### CI

To confirm after the push: `static` on Linux (lint with the new rule, the dependency rules) and
`test` on all three systems. The new tests read `biome.json` from the repository root and use no
path of one system.

No run of this pull request was read. It was merged, and the branch rule for `main` requires the
check `required`, as the owner said on 2026-12-03.

### To try by hand on Windows

Nothing. M0 changes no program.

### What M1 needs from the owner

The run of the spike: [how](#for-the-owner-running-the-spike).

## M1 - Extraction and the spike

From sections 5, 6.4, 7, 8, 9, 28, 31.2, and 32 of
[the migrator's specification](github-migrator-spec.md). Planned and built on 2026-11-30. The code
is described in [architecture.md](../dev/architecture.md#the-migrator-appsmigrator).

### Milestones

| # | Milestone | State |
|---|---|---|
| M1.1 | The package `apps/migrator`: manifest, type-check projects, a test project with the coverage floors of the core, its area in the architecture test, and the rule that the app, the core, and the contracts never import it | Done |
| M1.2 | The URL of a project (spec 6.4) | Done |
| M1.3 | The `gh` adapter (spec 7): starting `gh` without a shell, the fixed list of read-only invocations, version and authentication | Done |
| M1.4 | GraphQL: constant query documents, the answer read with its errors, bounded retries (spec 8.5, 8.6) | Done |
| M1.5 | Extraction: project, fields, items, labels, comments, every connection to its end, completeness (spec 8, 9) | Done, and corrected once: the items are asked for in both states, because GitHub leaves the archived ones out otherwise. Against GitHub on 2026-12-01: two projects of organizations were read whole, one of 108 items and one of 974, of which 310 are archived. Not seen there: a pull request, the project of a user |
| M1.6 | The spike script that the owner runs, and the note with what it showed | Done. Run four times by the owner, on 2026-12-01: [first run](notes/2026-12-01-migrator-spike-first-run.md), [later runs](notes/2026-12-01-migrator-spike-second-runs.md) |

### Acceptance criteria

| Criterion (migrator spec, section 32) | State |
|---|---|
| A real project is read | Yes, on 2026-12-01: two public projects of organizations, by the owner, on macOS. |
| Every relevant field option is found | Yes. In both projects every single-select field has the options that the project's own page shows, by name, color, and order: 19 fields with 138 options, and 6 with 25. The page shows one field more than the API lists, the type of the issue, which the migrator does not use. |
| Items beyond the default page are found | Yes: 108 items in five pages of 25 and 974 in 39, and the count is GitHub's own. In the tests: `MIG-H`. |
| Every comment that can be read is found | Yes: 5047 comments, 198 of them on one issue, and for each issue the count is GitHub's own. In the tests: `MIG-H`. |
| Issues, drafts, and pull requests are told apart, as are active and archived items | Issues and drafts: yes. Active and archived items: yes, since the query asks for both: 664 and 310 in one project, as GitHub counts them. A pull request: in the tests, and by GitHub's schema; no project that was read had one among its items. |
| It is known whether history can be read well enough and what limits attachment downloads | History: yes. Changes of status are events with their time and their project; they hold names as they were, so one gives a time of completion only when it went to the name the status has today. Attachments: for public repositories, yes: all four forms answer without credentials, two through a redirect to a storage host, and some uploads answer 404 all the same. For a private repository: not seen. The limit is taken as it stands: M3 builds no way to them. |
| Nothing is written to GitHub | Yes. The adapter can start three things, all of which read, and sends only queries it made itself; the tests named `MIG read-only` hold it to that. The runs of 2026-12-01 sent queries and nothing else. |

### Decisions

[ADR 0028](adr/0028-github-adapter-and-extraction-open-points.md) lists twenty-one points that the
specification left open or that could not be built as it said, the last of them two proposals for
M3 and M4. Two of them changed the
specification: a REST request is not among the invocations yet (7.7), and the pause after a rate
limit is fixed, because `gh` does not pass on the header that says when to come back (8.5). The
owner confirmed the record on 2026-12-03.

### What was run, on macOS, on 2026-11-30

- `pnpm check`: format, lint, the docs check, 12 type-check projects, 2619 tests passed with the 3
  Windows-only ones skipped. 68 of them are the migrator's and 4 are new in the tooling project.
- `pnpm test:coverage`: the floors hold. The migrator is at 99.7% of lines and 98.7% of branches.
- 18 deliberate defects in the migrator and the spike, among them a mutation after a query, a
  forged document, a flag that is not a field, comments and items that are not counted, a page
  that is read twice, and a title in the report of the spike. 16 were caught at once. One showed a
  missing test, for an item whose content comes with an error about a part of it; the test was
  added. One showed a condition that could never decide anything; it was removed.
- The spike, started with Node.js as it will be: its usage, a wrong address, a GitHub CLI that is
  not there, and a `.cmd` file each end with their message and their exit code.
- `pnpm notices`: 215 packages, as before. The migrator adds no dependency to the app's notices.
- gitleaks over the history and over a copy of the files as they are: no finding.
- `pnpm test:e2e`: 59 tests passed, once. The app is unchanged; it was run because the workspace
  has a package more.
- Not run against GitHub: anything. The machine has a GitHub CLI by now, and it was not started.
- Not run: `pnpm package`, `pnpm smoke:packaged`. No source file of the app, the core, or the
  contracts changed; the `package` job of CI builds all three systems for the pull request.

One thing went wrong on the way and is worth knowing: the first version of the test that passes
hostile arguments to the process held a real deleting command as one of them. It could never run,
because there is no shell, but the test exists for the day that changes. The argument is now one
that would only print a word.

### Against GitHub, on 2026-12-01

The owner ran the spike four times, on macOS, against two public projects of organizations:
<https://github.com/orgs/kubernetes/projects/269> twice, and
<https://github.com/orgs/github/projects/4247> twice. What they showed is in two notes, on
[the first run](notes/2026-12-01-migrator-spike-first-run.md) and on
[the later runs](notes/2026-12-01-migrator-spike-second-runs.md). In short:

- The extraction read both projects whole: 108 items with 5047 comments in 45 requests, and 974
  items with 1052 comments in 41. Both completeness checks held against GitHub's own counts.
- One query of the migrator was wrong, and the first three runs could not show it. GitHub lists and
  counts only the items that are not archived unless a query asks for the others; it said so when
  its schema was read. The query asks for both now. The fourth run sent it: the second project has
  974 items, not the 664 that had been read, and 310 of them are archived.
- Every query of the migrator has been answered by GitHub, except the one that finds the project
  of a user.
- Every single-select field has the options that the project's own page shows.
- History: changes of status are on the timeline of an issue, each with its time and its project.
  They name the statuses as they were called on the day. The last change went to the status of
  today for 14 of 15 issues of the first project. In the second, whose status field was reshaped,
  10 of 15 issues have no status today; of the 5 that have one, 4 have a last change into it.
- Attachments: uploads of a public repository answer without credentials, in all four forms. Two
  uploads of one form answered 404 on the second project. GitHub signs images when it renders a
  text, which may be the way to the uploads of a private repository; that is not known.
- The first run left two questions unanswered through mistakes of the spike: GitHub refused the
  query about its schema, which asked for too much at once, and uploads were looked for in the
  descriptions of issues only. Both were corrected, and the second runs answered them. The spike
  was sharpened again after those; the second note says how.
- Neither project had a pull request among its items.

Not seen against GitHub, because the owner has no project of their own to run the spike against
for now. Nothing that was built depends on a guess about these:

| Not seen | Until it is |
|---|---|
| An upload of a private repository | M3 builds no way to it. Such an upload is a failed download: its link stays and the report names it |
| The project of a user | Its query differs from the one for an organization in one word and is held by a test. The first migration of a project of the owner's own shows it |
| A pull request among the items | GitHub's schema confirms the kind, and the tests hold the skipping |

A run against a small private project of the owner's own would answer all three, whenever there is
one: an issue with a pasted image, one with an attached file that is no image, a draft, an archived
item, a pull request.

Where M3 and M4 stand after these runs
([ADR 0028](adr/0028-github-adapter-and-extraction-open-points.md), point 21):

- M3 builds `download` for what answers without credentials, which covers public repositories,
  with `links-only` and `skip`. It builds no way to the uploads of a private repository.
- M4 can be built as the specification shapes it, with one rule added: a change of status gives a
  time of completion only when it went to the name the status has today. Whether it is built is
  the owner's decision; the recommendation is yes, after M2 and M3.

Run on macOS after the corrections that followed the first run:

- `pnpm check`: 2622 tests passed with the 3 Windows-only ones skipped; 71 are the migrator's.
- `pnpm test:coverage`: the floors hold, the migrator as before.
- gitleaks over the history and over a copy of the files as they are: no finding.
- 12 deliberate defects in the corrected spike. 9 were caught at once. 2 showed a missing test: for
  a third upload of one form, and for which hundred changes of status are asked. Both tests were
  added. 1 showed a condition that decided nothing; it was removed.
- The spike, started with Node.js: its usage and a wrong address end as before.
- Not run again: `pnpm test:e2e`, `pnpm package`, `pnpm smoke:packaged`. Only the spike, its
  tests, a helper of the tests, the list of ignored files, and documents changed.

Run on macOS after the corrections that followed the second runs:

- `pnpm check`: 2629 tests passed with the 3 Windows-only ones skipped; 78 are the migrator's.
- `pnpm test:coverage`: the floors hold. The migrator is at 99.7% of lines and 98.7% of branches.
- gitleaks over the history and over a copy of the files as they are: no finding.
- 23 deliberate defects, one at a time: in the query for the items (without the argument, and
  with one state only), and in what was changed in the spike. The tests caught all 23.
- The spike, started with Node.js: its usage and a wrong address end as before.
- The fields of both projects were compared with the public page of each project, in a browser.
- Not run against GitHub at that point: the corrected query for the items, and the corrected
  spike. The owner's fourth run was that.
- Not run again: `pnpm test:e2e`, `pnpm package`, `pnpm smoke:packaged`. Two queries of the
  migrator, the spike, their tests, the GitHub of the tests, and documents changed; no source file
  of the app, the core, or the contracts did.

The fourth run changed no code. After it, only documents changed. Run then, on macOS, before the
phase was reported:

- `pnpm check`: as above, 2629 tests passed with the 3 Windows-only ones skipped.
- `pnpm test:e2e`: 59 tests passed, once. The app is unchanged.
- `pnpm package`, then `pnpm smoke:packaged`: the packaged build started, made a workspace and an
  issue, and quit.
- gitleaks over the history and over a copy of the files as they are: no finding.

### CI

To confirm after the push: `test` on all three systems. New there are tests that start a real
process, with the Node.js executable in the place of `gh`: arguments with quotes, an empty one, and
a line break in them; a program that is ended after 300 milliseconds; one that is cancelled; one
that writes more than is read. They pass on macOS. That they pass on Windows is expected and not
observed.

### To try by hand on Windows

1. Run the spike on Windows as well, with the path of `gh.exe` given:
   `node apps\migrator\spike\spike.ts --project <address> --gh "C:\Program Files\GitHub CLI\gh.exe" --out <file>`.
   It should end as on macOS, and the two reports should say the same.
2. Give it `--gh gh.cmd`: it refuses and asks for `gh.exe`.

### For the owner: running the spike

What it needs:

- This repository with `pnpm install` done, and the Node.js version the repository pins.
- The GitHub CLI, signed in, with the permission to read projects. If the spike says that the
  permission is missing: `gh auth refresh --hostname github.com --scopes read:project`.
- A project. The more of these it has, the more the spike can answer: archived items, draft
  issues, a pull request, more than 25 items, an issue with more than 50 comments, attachments in
  a private repository, and items that moved between statuses.

From the repository root:

```text
node apps/migrator/spike/spike.ts --project https://github.com/orgs/NAME/projects/NUMBER --out spike-NAME.json
```

`NAME` and `NUMBER` are those of the project: its address is in the browser when it is open. Git
ignores a file named `spike-<something>.json` in the repository root, so the report can stay where
it is written and is never committed.

- It reads the project through `gh`, then asks GitHub how many items it counts with and without
  the archived ones, for 15 types of its schema, for the events on the timelines of 15 issues, and
  for the rendered form of the texts that hold an upload. It also sends, once each, the two queries
  of the migrator that reading a project seldom needs.
- It asks for the first byte of at most two uploads of each form, without credentials, to see
  what answers. `--no-downloads` leaves that out.
- It writes nothing to GitHub and stores nothing but the report.
- The report holds counts, the names of the fields and options of the project as they are, and
  the names of types of GitHub's schema. Options can be names of people. It holds no title, text,
  repository name, or address, and no login of an author. Read it before handing it over.

M1 ended on 2026-12-01 with the runs [above](#against-github-on-2026-12-01): two notes record what
each showed, the one query that GitHub answers differently than assumed is corrected and was seen
to work, and it is known how much of M3 is built. Whether M4 is built is the owner's decision.
The spike stays in the repository for the day there is a private project to run it against.

## M2 - Baseline migrator

From sections 5.5, 6, 10 to 17, 19, 21 to 27, 31, and 33 of
[the migrator's specification](github-migrator-spec.md). Planned and built on 2026-12-01. The code
is described in [architecture.md](../dev/architecture.md#the-migrator-appsmigrator).

### Milestones

| # | Milestone | State |
|---|---|---|
| M2.1 | The core: `populateWorkspace`, with extra frontmatter keys on a new issue and the edit time and further attributes on an added update; the export of `attachmentFileName` and `attachmentReference` (spec 5.5). Test first | Done |
| M2.2 | The mapping file and the discovery of the status, priority, and due date fields (spec 10, 11) | Done |
| M2.3 | The configuration of the new workspace: statuses with their categories and the default, priorities and their order, the modes of the fields, names, IDs, colors (spec 12, 13, 14.1) | Done |
| M2.4 | Issues: the text pass, titles, tags, the order and the IDs, the source identity, comments as updates, the lifecycle times (spec 14.2, 15, 16, 17, 19) | Done |
| M2.5 | Generation: claiming the destination, writing through the core, removing what was written after a failure, validation by opening (spec 21.5, 21.6, 22, 23) | Done |
| M2.6 | The report, as Markdown and as JSON (spec 26) | Done |
| M2.7 | The command line: arguments, preflight, the dry run, progress, exit codes, cancellation, and the build that makes it runnable (spec 6, 21.1, 24.5, 25, 30.2) | Done |
| M2.8 | The acceptance scenarios that the baseline can show (spec 33) | Done: MIG-A, B, C, D without attachments, E, F, H, I, J, K without attachments, L, M. MIG-G is M3's |

Left to their phases: the `--attachments` argument and everything it does (M3), events of history
(M4), the README, the user page, the release, and the CI job that builds the program (M5).

### Acceptance criteria

| Criterion (migrator spec, section 32) | State |
|---|---|
| A project becomes a valid new workspace | Yes, in the tests: from the command line to a real folder, which the core then opens without a Problem or a warning (`MIG-A`). Against GitHub, by the owner on 2026-12-01: a public project of 974 items became a workspace of 664 active and 310 archived issues with 1052 updates, which the core opened and the migrator compared with what it meant to write. The owner opened it in the app and found it right. |
| An existing destination is refused | Yes: an empty folder, a folder with content, a file, a link, also one that leads nowhere, and a folder that appears while the project is read (`MIG-C`). |
| The current state is kept | Yes: status, priority, due date, labels, title, description, times, the source identity. |
| Every comment that can be read is an update with its time and author | Yes: the ID of the comment, its time, its edit time, the author on the marker and in the text (`MIG-A`, `MIG-H`). |
| Archived items are in the archive | Yes, and they can be unarchived (`MIG-D`). |
| Automatic archiving is off | Yes (`MIG-I`). |
| What is not supported is left out | Yes: pull requests, items that cannot be read, kinds that are not known; each is in the report. |
| The workspace opens without GitHub | Yes: copied elsewhere and opened through the core alone (`MIG-K`). |
| napkid's architecture is not changed beyond spec 5.5 | Yes: one function in the core, with two small additions to what an issue file can be given, and two exports ([ADR 0029](adr/0029-a-workspace-written-in-one-go.md)). The format and the app are unchanged. |

### Decisions

[ADR 0029](adr/0029-a-workspace-written-in-one-go.md) is the addition to the core.
[ADR 0030](adr/0030-baseline-migrator-open-points.md) lists 27 points that the specification left
open, among them: how the report deals with line endings, which names count as completed, the
color table, and that `--attachments` waits for M3. The owner confirmed both on 2026-12-03.

### What was run, on macOS, on 2026-12-01

- `pnpm check`: format, lint, the docs check, the type-check projects, and 2775 tests passed with
  the 3 Windows-only ones skipped. 202 of them are the migrator's, 22 are the new ones of
  `populateWorkspace` in the core.
- `pnpm test:coverage`: the floors hold. Not covered in the migrator: its entry file, `cli.ts`,
  which only hands the process to `main`; it was run by hand, below.
- 68 deliberate defects, one at a time, in the new code of the core and of the migrator: an
  archived issue written onto the board, a first revision that claims the app wrote it, a
  destination that is created although it exists, what was written left behind after a failure, a
  time of completion taken from the time of creation, a title of an issue in the report, and so
  on. 65 were caught at once. 2 showed a missing test: for the ranks of one column beside
  another, and for a run that is cancelled while something else fails; both tests were added. 1
  showed a condition that decided nothing; the rule it stood for is written out now.
- Two tests found defects before any was planted: files inside a folder that is renamed were lost
  track of, so they would have stayed behind after a failure; and the counter of IDs was checked
  after the workspace was opened, when napkid has already corrected it. Both are fixed.
- The built program, started with Node.js as a user starts it: its version, its usage, arguments
  it cannot use (code 2), a GitHub CLI that is not there (code 1). And a whole run against an
  executable that stands in for `gh` and answers from a made-up project: six issues, one of them
  archived, a draft, a pull request, comments with CRLF and an open code fence. The workspace was
  written, validated, and reported on; a second run against the same folder was refused.
- `pnpm test:e2e`: 59 tests passed, once. The app is unchanged; the core has one function more
  and two small additions to what an issue file can be given.
- `pnpm package`, then `pnpm smoke:packaged`: the packaged build started, made a workspace and an
  issue, and quit. The notices list 215 packages, as before: the migrator adds none.
- gitleaks over the history and over a copy of the files as they are: no finding.
- Against GitHub, by the owner, with the built program: a dry run of
  <https://github.com/orgs/github/projects/4247>. It read 974 items, mapped the status field,
  found no priority and no due date field, and would write 664 active and 310 archived issues with
  1052 updates, with two warnings: 649 items without a status, and the time of archiving. These
  are the numbers the spike of M1 counted for the same project. Nothing was written.
- Against GitHub, by the owner, the same project for real, with a mapping file that names one
  status as completed: the workspace was written, validated by opening, and reported on. 664
  active issues, 310 archived, 1052 updates, nothing skipped, three warnings: 649 items without a
  status, 148 issues in the completed status with the time of the migration as their time of
  completion, and the time of archiving. A first attempt named a mapping file that was not there
  yet and ended with code 2 before anything was asked of GitHub.
- That workspace in the app, by the owner: opened with `pnpm dev`, and reported as looking right.

### CI

To confirm after the push: `test` on all three systems. New there are tests that write real
temporary folders, with a space and a letter beyond ASCII in their path, remove them again, and
make a junction or a symbolic link where the new workspace should go. They pass on macOS. That
they pass on Windows is expected and not observed. CI does not build the program yet (M5).

### For the owner: trying it

Build it, then run it. It needs the GitHub CLI signed in, as the spike did:

```text
pnpm --filter @napkid/migrator build
node apps/migrator/dist/cli.js github --project https://github.com/orgs/github/projects/4247 --output ../roadmap-workspace --dry-run
```

A dry run reads and maps everything and writes nothing. Without `--dry-run` the folder is created,
which must not exist yet; open it in napkid afterwards. The roadmap is the project that is known
best from M1: 974 items, 310 of them archived. Its finished work is in a status that none of the
usual names fits, so a mapping file is what makes it completed:

```yaml
statuses:
  completed:
    - "Shipped"
```

given as `--config mapping.yaml`.

### To try by hand on Windows

1. Build and run a dry run, with the path of `gh.exe` given and an output path with a space in it:
   `node apps\migrator\dist\cli.js github --project <address> --output "C:\Temp\new workspace" --gh "C:\Program Files\GitHub CLI\gh.exe" --dry-run`.
2. The same without `--dry-run`, then open the folder in napkid: the columns, an issue with its
   updates, the archive, a new issue.
3. Run it a second time against the same folder: it refuses, and the folder is as it was.
4. Press Ctrl+C while it reads the project: it ends with code 130 and creates nothing.

## M3 - Attachments

From sections 20, 21, 23, 26.3, 27, 28.3, 31.5, and 33 of
[the migrator's specification](github-migrator-spec.md), and from what the spike of M1 showed
([note](notes/2026-12-01-migrator-spike-second-runs.md#attachments)). Planned and built on
2026-12-01.

### Milestones

| # | Milestone | State |
|---|---|---|
| M3.1 | Recognizing the uploads of GitHub in a description or a comment, in every form they are written in, and rewriting a reference: to the local file, or away (spec 20.2 to 20.4, 20.6) | Done |
| M3.2 | The download: without credentials, over HTTPS, to named hosts only, with every redirect checked, and within limits of size, time, and redirects (spec 20.5, 20.7 to 20.9, 28.3) | Done |
| M3.3 | The core: the content of an attachment is read when it is written, so that a migration holds one file in memory at a time (spec 5.5, 27) | Done |
| M3.4 | The three modes in the run: `--attachments`, progress, the dry run, cancellation, and the removal of temporary files (spec 6.3, 20.1, 21, 27) | Done |
| M3.5 | Validation with attachments, and the attachments in the report (spec 23, 26.3) | Done |
| M3.6 | The scenarios MIG-D with attachments and MIG-G (spec 33) | Done |

Not built: a way to the uploads of a private repository. None was seen to work, because no run
of the spike had a private repository; such an upload is a failed download whose reference stays
([ADR 0028](adr/0028-github-adapter-and-extraction-open-points.md), point 21).

### Acceptance criteria

| Criterion (migrator spec, section 32) | State |
|---|---|
| Recognized attachments that can be reached are imported | Yes. In the tests, with a network that exists only there: the five forms of address, through the redirects GitHub was seen to send. Against GitHub: the owner's migration of the roadmap fetched 159 of 163 uploads ([below](#the-first-migration-with-downloads-on-2026-12-01)). For the other four GitHub answered 404. The owner opened the workspace in the packaged build: the two pictures of issue 107 show. |
| A failed download keeps its reference | Yes: the reference stays as it was, and the report has the issue, the address, and the reason (`MIG-G`). |
| `links-only` downloads nothing | Yes: no request is made, and every reference stays. |
| `skip` removes recognized references safely | Yes: the text of a link and the description of an image stay, and so does everything around. |
| Other Markdown is kept | Yes: code, other links, and addresses that only look alike are not touched in any mode. |
| Nothing unsafe or arbitrary is downloaded | Yes: only the five forms are asked for, from four named hosts, over HTTPS, without credentials; a redirect elsewhere ends the download. |
| A failed attachment does not fail the migration | Yes (`MIG-G`). |

### Decisions

[ADR 0031](adr/0031-attachments-open-points.md) lists 15 points that the specification left to
this phase: the forms that are recognized, what each mode does to a reference, the four hosts, the
limits (100 MB, 60 seconds, three redirects, one download at a time), and where what was fetched
waits. [ADR 0029](adr/0029-a-workspace-written-in-one-go.md) gained a sentence: the core takes
the content of an attachment as a function that reads it. The owner confirmed both on 2026-12-03.

### What was run, on macOS, on 2026-12-01

- `pnpm check`: 2824 tests passed with the 3 Windows-only ones skipped. 249 of them are the
  migrator's; 24 are those of `populateWorkspace` in the core, two of them new.
- `pnpm test:coverage`: the floors hold.
- 47 deliberate defects, one at a time, in the new code: a host that is not on the list asked, a
  redirect followed unseen, credentials sent, a file past the limit kept, a failed download that
  loses its reference, what was fetched left behind, a dry run that downloads, and so on. 43 were
  caught at once. 3 showed a test that was missing or looked at too little: a file that is no
  image written as one, an image that links to another upload, and an attachment that was meant
  and is neither there nor referred to; the tests were added or tightened. 1 showed a condition
  that decided nothing; it was removed.
- The built program, started with Node.js against the stand-in for `gh`: `links-only`, `skip`, and
  the default on a project without uploads each wrote and validated a workspace; a mode that is
  none ended with code 2; no temporary folder was left. No upload was asked of GitHub.
- `pnpm test:e2e`: 60 tests passed, once. The app is unchanged; the core takes the content of an
  attachment in one more form.
- `pnpm package`, then `pnpm smoke:packaged`: the packaged build started, made a workspace and an
  issue, and quit. The notices list 215 packages, as before.
- gitleaks over the history and over a copy of the files as they are: no finding.
- Not run against GitHub by then: a download. The spike of M1 had asked for the first byte of a
  few uploads. The owner's migration came afterwards
  ([below](#the-first-migration-with-downloads-on-2026-12-01)).

### CI

To confirm after the push: `test` on all three systems. New there are tests that write fetched
files into a temporary folder and remove it, on real disks, and the tests of the download, which
use the `fetch`, the streams, and the timers of Node.js with answers made up in the test. They
pass on macOS. That they pass on Windows is expected and not observed.

### The first migration with downloads, on 2026-12-01

Run by the owner on macOS, with the program built from the code of this phase, against the public
roadmap of GitHub, and with the mapping file of M2, which names `Shipped` as completed.

```text
pnpm --filter @napkid/migrator build
node apps/migrator/dist/cli.js github --project https://github.com/orgs/github/projects/4247 --output ../roadmap-with-files --config ../roadmap-mapping.yaml --dry-run
node apps/migrator/dist/cli.js github --project https://github.com/orgs/github/projects/4247 --output ../roadmap-with-files --config ../roadmap-mapping.yaml
```

- The dry run found 976 items, two more than the migration of M2 earlier that day: 666 active and
  310 archived issues, 1052 updates, three warnings. It downloaded nothing and said that a
  migration would ask GitHub for 163 uploads, which is the number the spike had counted.
- The migration downloaded 159 uploads; 4 were unavailable. The workspace was written and passed
  the validation of the migrator, attachments among it. The run ended as completed with warnings:
  the three of the dry run, and one that says four uploads could not be downloaded and that their
  references are kept as they are.
- So a failed download did not fail the migration, as `MIG-G` asks, this time against GitHub.
- The four failures, from the report of the run, which the owner printed: each is an address of
  the form `github.com/user-attachments/assets/<id>`, in the issues 1020, 1021, 1031, and 1087 of
  `github/roadmap`, and for each GitHub answered 404. That is the answer the spike had seen for
  two of the few uploads it asked for. Whether such an upload is gone or needs a sign-in cannot
  be told from the answer, and the report says so.
- Nothing came back that the tests do not have: no host that is not on the list, no redirect
  elsewhere, no page in place of a file, no file past the limit, and no request out of time.

- In napkid, the packaged build on macOS: the owner opened the workspace and looked at issue 107,
  which has two pictures. Both show.

Not looked at:

- The other 157 files. That each is with its issue and that a text refers to it is what the
  validation checks, and it passed; that each is what its name says was seen for two pictures.
- Whether the Attachments of an issue list its files, and what an issue shows whose upload
  answered 404, such as 616.
- How long the downloads took.

`download` is the default. `--attachments links-only` leaves every address as it is, as M2 did;
`--attachments skip` takes the references out.

### To try by hand on Windows

1. A migration with downloads, into a path with a space in it: the files are in `attachments\`
   under the workspace, and the system's folder for temporary files holds nothing named
   `napkid-migrate-` afterwards.
2. Ctrl+C while it downloads: it ends with code 130, creates no workspace, and leaves no
   temporary folder.
3. Open an issue with a downloaded image in napkid: the image shows.

## M4 - Historical activity

From sections 6.6, 8.3, 8.6, 18, 19.4, 21.2, 24.2, 25, 26.3, 32, and 33 of
[the migrator's specification](github-migrator-spec.md), and from what the spike of M1 showed
([note](notes/2026-12-01-migrator-spike-second-runs.md#history)). Planned on 2026-12-01.

Whether this phase is built was the owner's question
([Appendix B](github-migrator-spec.md#appendix-b-open-questions-for-the-owner), question 2). After
M3 was merged the owner asked for the next phase; that is taken as the word to build it, in the
shape the appendix recommends. Nothing else depends on it: if M5 was meant, the phase can be left
out as a whole.

What it is, and what it is not (spec 18.5): the changes of status that GitHub has for an issue
are read. One of them can give the true time of completion, and all of them are listed in the JSON
report. No change is written as a revision, the format stays as it is, and neither the core nor
the app is touched.

### Milestones

| # | Milestone | State |
|---|---|---|
| M4.1 | Reading the changes of status: a pass of its own over the items of the project, after everything required is read, with the timeline of each issue read to its end; only the changes of this project are kept; what fails here never fails the migration (spec 8.3, 8.6, 18.2 to 18.4, 18.8) | Done |
| M4.2 | The time of completion: the time of the last change, when it went to the name the status of the item has today; otherwise the time of the migration, with the reason (spec 18.5, 19.4) | Done |
| M4.3 | The run: when the changes are read and when not, progress, the dry run, cancellation (spec 6.6, 18.8, 21.2, 25) | Done |
| M4.4 | The report: what was read, what was left out, where each time of completion comes from, and every change by issue in the JSON report (spec 18.5, 24.4, 26.3) | Done |
| M4.5 | The scenario MIG-F against a GitHub that is asked and has nothing, and napkid's own history as before (spec 33) | Done |

How the changes are read: one further query walks the items of the project a second time, 25 to
a page, and asks each issue for its changes of status, 100 to a page; an issue with more is asked
by itself for the rest. That is about one request for every 25 items, where one request an issue
would be about ten minutes more for the roadmap. Each part was answered by GitHub in the spike;
the two together were not, so the owner's first run shows it.

Not built, and outside this phase: showing any of it in the app; other kinds of event (closing,
renaming, labels); a time of archiving, which GitHub does not have; an argument that switches the
reading off.

Neither the core nor the app is changed, and the format is as it was. The reading of connections
that the extraction and the history share moved into a module of its own
(`github/connection.ts`); the extraction does what it did.

### Acceptance criteria

| Criterion (migrator spec, section 32) | State |
|---|---|
| Transitions that GitHub has are represented accurately | Yes, in the tests: every change of status of an issue in this project is read, to the end of its timeline, and listed in the JSON report with its time and both names. A time of completion comes only from the last change, and only when it went to the name the status has today. Against GitHub: the owner's dry run of the roadmap read 1683 changes, and no issue was left unread ([below](#against-github-on-2026-12-01-a-dry-run-of-the-roadmap)). No single time was compared with what GitHub's own pages show. |
| Other projects are left out | Yes: their changes are counted and left out, and so is a change whose project GitHub does not name. |
| No snapshot is made up | Yes: every issue has one revision, that of the migration, with or without changes on GitHub (`MIG-F`). |
| napkid's history works as before | Yes: neither the core nor the app is touched. A migrated workspace opens, lists one revision an issue, and an imported issue can be edited (`MIG-K`, `MIG-L`). |
| Exit: out of proportion? | No. One module that reads, two queries, and one rule in the preparation of the issues. |

### Decisions

[ADR 0032](adr/0032-historical-activity-open-points.md) lists 19 points that the specification
left to this phase. The owner confirmed it on 2026-12-03. The ones that were most likely to be
wanted otherwise:

- GitHub is asked only when the statuses come from the field called `Status` (point 3). A project
  whose statuses come from another field gets no time from GitHub.
- No argument switches the reading off (point 2).
- With two completed statuses, an issue that moved between them gets the time of that move, where
  napkid itself would keep the earlier time (point 13).
- Who made a change is not read (point 6).

### What was run, on macOS, on 2026-12-01

- `pnpm check`: 2872 tests passed with the 3 Windows-only ones skipped. 297 of them are the
  migrator's, 48 more than after M3.
- `pnpm test:coverage`: the floors hold. The two new modules are covered in full.
- 73 deliberate defects, one at a time, in the new code: changes of another project kept, a
  change without a project taken for one of this project, the first change looked at in place of
  the last, a time taken although the change went to another name, a failure that ends the
  migration, the end of a run taken for a failure, a part of a timeline taken for the whole, a dry
  run that does not ask, and so on. 69 were caught at once. 3 showed a test that was missing: an
  error on one entry of a timeline, the rest of a long timeline asked for by kind, and a change
  that comes with something missing; the tests were added. 1 showed a comparison that no test
  could tell from its absence; it was written without it. All 73 are caught now, and so are
  five more that were planted in the line added after the owner's dry run.
- The built program, started with Node.js against a stand-in for `gh` whose project has changes
  of status: a dry run and a migration said the same of the times; the workspace was written and
  validated; the issue with a change into its status has the time of that change, the three
  others the time of the migration, each for the reason the report gives; one revision an issue.
- `pnpm test:e2e`: 60 tests passed, once. Neither the app nor the core is changed.
- `pnpm package`, then `pnpm smoke:packaged`: the packaged build started, made a workspace and an
  issue, and quit. The notices list 215 packages, as before.
- gitleaks over the history and over a copy of the files as they are: no finding.
- All of the above once more after the last change to the code, which was the line that says how
  many completed issues have their time from GitHub: the same counts, and the built program
  printed the line against the stand-in, in a dry run and in a migration.
- Not run against GitHub by then: anything of this phase. The owner's dry run came afterwards
  ([below](#against-github-on-2026-12-01-a-dry-run-of-the-roadmap)).

### CI

Merged on 2026-12-01 as one commit. The owner said that the branch was merged and removed; what
the jobs showed was not said, and nothing was recorded. On 2026-12-03 the owner said that the
branch rule for `main` requires the check `required`, so the merge stands for a green run; no
single run was read. To look at: `test` on all three systems.
The new tests use the made-up GitHub of the earlier phases and no file system beyond what the
tests of M2 use; they pass on macOS.

The merged commit holds the phase as it was verified before the owner's dry run. The line that
says how many completed issues have their time from GitHub is not in it: see
[Outside the phases](#outside-the-phases).

### Against GitHub, on 2026-12-01: a dry run of the roadmap

Run by the owner on macOS, with the program built from the code of this phase and the mapping file
of M2, which names `Shipped` as completed:

```text
pnpm --filter @napkid/migrator build
node apps/migrator/dist/cli.js github --project https://github.com/orgs/github/projects/4247 --output ../roadmap-with-history --config ../roadmap-mapping.yaml --dry-run
```

- GitHub answered the query that asks 25 issues at once for their changes of status, for all 976
  items: 1683 changes of status in this project, and no issue that could not be asked about. That
  query had been built from two parts that GitHub answered in M1 and had never been sent.
- The run had two warnings, those for the items without a status and for the time of archiving.
  The warning for completed issues with the time of the migration was not among them: no issue
  in a completed status fell back. With `Shipped` as completed that was 148 issues in the run of
  M3 the same day, so every one of them got the time of its change into `Shipped`.
- That number is a conclusion and was not on the screen: the run said how many changes it read
  and not how many issues got a time from them, and a dry run writes no report to look it up
  in. The program says it now, under "Reading the history...": how many of the completed issues
  have their time of completion from GitHub. It is left out when no issue is completed.

Not looked at: a migration that writes, and its report; how long the reading took and how many
requests it needed; whether any issue has more than 100 changes; one time of completion set
beside what the page of the issue on GitHub shows.

To see the number, the same dry run again after a build. For a migration that writes, with its
report, `--attachments links-only` saves downloading everything again:

```text
node apps/migrator/dist/cli.js github --project https://github.com/orgs/github/projects/4247 --output ../roadmap-with-history --config ../roadmap-mapping.yaml --attachments links-only
```

### To try by hand on Windows

1. A dry run of a project with completed issues: "Reading the history..." is followed by a number
   of changes, and the run ends as before.
2. Ctrl+C while the history is read: it ends with code 130 and creates nothing.

## M5 - Hardening and distribution

From sections 5.1, 7.4, 8.5, 22.4, 24, 28, 29, 30, 31, 32, 34, and 36 of
[the migrator's specification](github-migrator-spec.md). Planned on 2026-12-02.

### Decided by the owner when the phase was planned, on 2026-12-02

- The migrator is released with the app: its bundled program is one more file of the napkid
  release, under the version and the tag of the app, so that napkid 1.0.0 holds both. This is
  question 1 of [Appendix B](github-migrator-spec.md#appendix-b-open-questions-for-the-owner),
  answered as it was recommended. A release goes from 9 files to 10.
- The line of output that was added after M4 gets no pull request of its own and goes with this
  phase ([Outside the phases](#outside-the-phases)).

### Milestones

| # | Milestone | State |
|---|---|---|
| M5.1 | The program as it is distributed: one file that needs nothing of the repository, under the version of the app, with a `bin` entry, a first line that lets a system start it, the license notices of what is built into it, and a plain message under a Node.js that is too old (spec 5.1, 30.3) | Done |
| M5.2 | The run, hardened: a wait for GitHub is said and ends with the run; output that nobody reads any more does not end a migration; a terminal that is closed ends the run like Ctrl+C; nothing that looks like a token of GitHub gets from the GitHub CLI into a message (spec 8.5, 22.4, 28.4) | Done |
| M5.3 | A smoke test of the built file, away from the repository, on every system: its version, its help, wrong arguments, an output that exists, and a real program started in the place of `gh` (spec 29, 31.9) | Done |
| M5.4 | CI and the release: the file is built and smoke-tested on the three systems for every pull request, and is the tenth file of a release, with its checksum (spec 30.5) | Done; green in CI on 2026-12-03, as the owner reported |
| M5.5 | The tests that section 31 lists, gone through one by one, and what is missing added (spec 31.2 to 31.7) | Done |
| M5.6 | Documentation: `apps/migrator/README.md`, a page of the user documentation, the notes of the first release, and the pages on development, testing, CI, and dependencies (spec 34) | Done |
| M5.7 | The definition of done of the migrator, point by point (spec 36) | Done: [below](#definition-of-done-migrator-spec-section-36) |

Outside this phase, and not built: standalone executables (spec 30.4), continuing a run that was
ended (22.6), and everything of section 35.

One thing a smoke test of the built file cannot do on every system: a whole migration. That
needs a program that answers as `gh` does, and on Windows only an `.exe` can be started without a
shell. The whole run is covered on all three systems by the tests, which drive the same code from
the command line down to real folders, and one of which starts a real process.

What changed for somebody who works on the repository:

- `pnpm package` now also makes `apps/migrator/release/napkid-migrate-<version>.js`.
  `pnpm package:migrator` makes it alone, and `pnpm smoke:migrator` tries it.
- The version of the migrator is the version of the app. A test fails when the two manifests
  differ.
- `scripts/third-party-notices.ts` reads the inventory through `scripts/inventory.ts`, which the
  script for the migrator's file uses too. It writes what it wrote: 215 entries.

### Acceptance criteria

| Criterion (migrator spec, section 32) | State |
|---|---|
| The migrator works on Windows, macOS, and Linux | In the tests and in the smoke test of the file, which CI ran on the three systems: green on 2026-12-03, as the owner reported. By hand on Windows: not done, and the owner's. |
| Its workspaces pass the validation | Yes: every migration validates what it wrote by opening it, and removes it otherwise. The owner's migrations of a real project validated. |
| Failed required extraction is never passed over | Yes: the tests of what is cut short, of comments that cannot be read to their end, and of a project that changes while it is read. |
| A failed migration overwrites nothing | Yes: the destination is claimed by creating it, every file is created and none replaced, and a failure removes what was written and nothing else (`MIG-C`, `MIG-J`). |
| Credentials are not exposed | Yes: nothing of what `gh` says about the session is passed on, the reports hold no login, and what has the form of a token is taken out of what `gh` says of a failure. |
| The app stays offline by itself | Yes: the dependency rules keep the migrator out of the app, the core, and the contracts, and the modules for a process and a connection out of those three. The packaged app is as it was. |
| Installation and use are documented | Yes: [user/migrating-from-github.md](../user/migrating-from-github.md) and the [README of the migrator](../../apps/migrator/README.md). Read by nobody but its author so far. |

### Definition of done (migrator spec, section 36)

| No. | Point | State |
|---|---|---|
| 1 | A command-line program of its own in this repository | Holds: `apps/migrator`, its one file, and the dependency rules |
| 2 | Strict TypeScript | Holds: the type-check of its source and of its tests |
| 3 | Uses the `gh` the user installed | Holds: the adapter, and the test that starts a real process |
| 4 | Accepts an explicit path to `gh` | Holds: `--gh`; the smoke test starts a program by its path |
| 5 | Accepts the URL of a GitHub Project V2 | Holds: the tests of the address, of a user and of an organization |
| 6 | Accepts the path of a new workspace | Holds: the tests on real folders, with paths as each system writes them |
| 7 | Refuses every destination that exists | Holds: `MIG-C`, and a folder, a file, and a link at the path |
| 8 | Discovers the relevant fields | Holds: the tests of the fields |
| 9 | Accepts an explicit mapping | Holds: the tests of the mapping file |
| 10 | Imports the issues and draft issues that can be read | Holds: `MIG-A` |
| 11 | Imports the current status and priority | Holds: `MIG-A` |
| 12 | Imports labels and the mapped due date | Holds: `MIG-A` |
| 13 | Imports descriptions | Holds: `MIG-A`, `MIG-M` |
| 14 | Imports the comments that can be read as updates | Holds: `MIG-A`, `MIG-H` |
| 15 | Keeps their times and authors | Holds: the tests of comments as updates |
| 16 | Keeps the source identity | Holds: `MIG-A`, `MIG-B`, `MIG-L` |
| 17 | Gives valid napkid IDs and ranks | Holds: the tests of `populateWorkspace`, and the validation of every migration |
| 18 | Puts archived items into the archive | Holds: `MIG-D` |
| 19 | Switches automatic archiving off in the new workspace | Holds: `MIG-I` |
| 20 | Writes a valid first revision of each issue | Holds: `MIG-F`, and INV-6 in the validation |
| 21 | Makes up no history | Holds: `MIG-F`; a change of status on GitHub gives a time and is never a revision |
| 22 | Has the three attachment policies, with downloads as best effort | Holds: the tests of attachments; against GitHub, 159 of 163 uploads |
| 23 | Validates the workspace | Holds: the tests of validation by opening |
| 24 | Has a dry run | Holds: the tests; the owner's dry runs of a real project |
| 25 | Writes the report as Markdown and as JSON | Holds: the tests of the report |
| 26 | Reads every page | Holds: `MIG-H`, for items, comments, labels, field values, and changes of status |
| 27 | Reports what is incomplete or not available | Holds: the report tells apart what is not supported, what GitHub does not have, and what failed |
| 28 | Never modifies GitHub | Holds: the tests named `MIG read-only`; the adapter can start three things |
| 29 | Never overwrites a destination | Holds: `MIG-C`, `MIG-J`, and a destination that appears during the run |
| 30 | Exposes no credentials | Holds: see the acceptance criteria above |
| 31 | Is independent of the app, and the app of it | Holds: the dependency rules, in both directions |
| 32 | Works on Windows, macOS, and Linux | Holds in CI: the tests and the smoke test of the file on the three systems, green on 2026-12-03 as the owner reported. By hand on Windows nothing was tried; that is the owner's |
| 33 | Produces workspaces that work completely offline | Holds: `MIG-K` |
| 34 | Is documented: installation, use, limits | Holds: the user page and the README |
| - | Historical activity: imported accurately, or deferred with the limit documented | Imported: M4 |

### Decisions

[ADR 0033](adr/0033-migrator-hardening-and-distribution-open-points.md) lists 16 points. The
first is the owner's decision on the release. The owner confirmed the others on 2026-12-03. The
ones that were most likely to be wanted otherwise:

- A release holds the copy of the file that was built on Linux; that the copies of the three
  systems are the same bytes is not checked (point 3).
- A Node.js newer than 24 is not refused, although the repository pins 24 (point 7).
- The smoke test runs no whole migration (point 14).

### What was run, on macOS, on 2026-12-03

- `pnpm check`: 2902 tests passed with the 3 Windows-only ones skipped. 311 are the migrator's
  and 67 those of the scripts.
- `pnpm test:coverage`: the floors hold. The entry of the program, `cli.ts`, is run by no test of
  that kind; the smoke test starts it.
- 44 deliberate defects, one at a time: 37 in the code and the scripts, each tried against the
  tests, and 7 in what makes the file, each tried against the making and the smoke test. All
  were caught at once: the pinned Node.js refused, a pause that does not end with the run or
  leaves its timer, a failure to write that ends the process, a run that asks GitHub again after
  it was ended, a token that stays in a message, a file without its first line, without its
  notices, or that asks for a package, a wrong exit code that passes, and so on. Reading the code
  for them beforehand found one thing that decided nothing, a file mode that no release keeps;
  it was taken out.
- One defect was not planted, because nothing here can tell it: the look at the Node.js coming
  last among what the program loads, where it must come first. It matters under a Node.js that
  lacks a function the rest needs, and the older one of the smoke test is the current one under
  another number.
- `pnpm test:e2e`: 60 tests passed, once. Neither the app nor the core is changed.
- `pnpm package`: the app as before, and then `apps/migrator/release/napkid-migrate-1.0.0.js`,
  801,543 bytes, with the notices of `yaml` and `zod`. `pnpm smoke:packaged` and
  `pnpm smoke:migrator` passed. The notices of the app list 215 packages, as before.
- The file of the release, copied to another folder and started there against the stand-in for
  `gh`: it gave its version, migrated the stand-in's project into a workspace that validated,
  wrote `napkid-migrate 1.0.0` into the report, and refused a second run into the same folder.
- gitleaks over the history and over a copy of the files as they are: no finding.
- Not run: anything on Windows or Linux; the workflows, which were read and parse; anything
  against GitHub, which this phase does not change.

### CI

To confirm after the push, all of it new or changed:

- `package` on the three systems: the step "Smoke test of the migrator", which has run on macOS
  only, and "Build and package", which now makes the file of the migrator as its last step.
- `assets`: ten files, among them `napkid-migrate-1.0.0.js`, each with its checksum in the
  summary of the run. The file is taken from the Linux job.
- `test` on Windows: the tests of output paths, which there take a folder on another drive than
  the repository, and the tests of the pause and of the output.

What the first run showed, as far as the owner passed it on (2026-12-03): the job `e2e` on Windows
failed. 58 tests passed, the one that skips itself there was skipped, and one failed:
`recovery.spec.ts`, "INV-5: a workspace with a change that cannot be finished stays closed, says
what the change is, and opens once it is set aside". That is a test of the app, and this phase
changes neither the app, nor the core, nor that test, nor how the job builds and runs. It had
passed on Windows for every pull request before. On macOS it was then run 15 times over and
passed each time. What the other jobs showed was not said.

The step that failed was the last one before the board: after "Keep the files, set the change
aside" the workspace did not open. The cause that fits is a fault of the app, which is fixed on
this branch ([Outside the phases](#outside-the-phases)): the window had asked to try again just
before, the main process ran both openings at once, and the second was refused by the lock of
the first. If the same test fails at the same place again, the
[note](notes/2026-12-03-two-openings-at-once.md#if-the-job-fails-again-at-the-same-place) says
what to read.

After the fix was pushed the owner reported CI green and merged, on 2026-12-03. `required` passes
only when every job it needs passed, so that includes `package` with the smoke test of the
migrator on the three systems, and `assets` with its ten files. None of the runs was read from
the development machine.

### What is left before 1.0.0

Nothing any more: the owner published 1.0.0 on 2026-12-08
([below](#the-release-of-100-on-2026-12-08)). The rest of this section is the list as it stood
before the release, with what became of each point.

Phases 0 to 7 of napkid and M0 to M5 of the migrator are merged. The owner's list of 2026-12-03
([Before 1.0.0](#before-100---the-owners-list)) is built and verified on macOS. The owner
committed it on 2026-12-05 on the branch `prerelease-fixes` and pushed it. Its first run on
GitHub that was read failed in three jobs ([below](#the-first-run-on-github-on-2026-12-05)),
the second in one, for a reason that is found and removed
([below](#the-second-run-on-github-on-2026-12-05)), and the third in one other, where two
tests ran out of time ([below](#the-third-run-on-github-on-2026-12-05)). The fourth was green,
by the owner's word of that day, and the owner merged it on 2026-12-06 (#20). Before those runs
the owner passed on one thing: a run could not keep its files, "Artifact storage quota has been hit". Every run of `package` keeps the
builds of the three systems and, a second time, the set of a release, each for 14 days. A run of
`release` uploads the same way and would fail the same way, so this is to be cleared before the
tag is pushed. The owner removed every artifact of the repository that day. The usage report of
the account, read by the owner the same day, shows 1488 gigabyte-hours of Actions storage for
December, all of it napkid's: that is 2 GB for the whole month of 31 days, used up in its first
five days. GitHub's page on billing says that what has accrued in a billing cycle stays in its
total when artifacts are removed, so uploads may stay refused until the next cycle or until the
account allows paid storage; which of the two was not tried. Whether the files are kept for
fewer days is the owner's to decide ([ci.md](../dev/ci.md#package)).

The repository is public since 2026-12-05. The owner had meant to make it public after 1.0.0 and
did it that day, with a couple of pull requests still to come before the release. GitHub
describes the storage allowance as one for private repositories, so that very likely ends the
refusal; no page of GitHub's says so in as many words, and none says what becomes of what a
repository accrued while it was private. A run keeps its files again: every job of `package`
passed in the run of that day. The settings the owner made with it, as shown that day: a pull
request from a fork runs no workflow until the owner approves it, private reporting of
vulnerabilities is on, and so are GitHub's scanning for secrets and its refusal of a push that
holds one; for the actions a workflow may use, see [ci.md](../dev/ci.md#rules). The dependency graph,
the alerts of Dependabot, and CodeQL were off that day; the alerts were on by 2026-12-06
([below](#the-alerts-of-dependabot-on-2026-12-06)). Looked at on the development machine before
it was made public, for what a public repository shows:

- gitleaks over the 52 commits of every branch finds nothing.
- No file and no commit holds a path of this machine, a report of a spike, a preferences file, a
  key, or the name of another repository of the owner's. `LICENSE` is there.
- The commits of `main`, and those of the pull requests, which GitHub keeps, carry the owner's
  own mail address as their author. It becomes readable with the repository, and a history that
  is rewritten does not take it out of the pull requests.
- Everything GitHub holds for the repository becomes readable with it: the pull requests with
  their descriptions and comments, and the logs of the runs.
- There was no page that says how a security problem is to be reported. On the owner's word of
  2026-12-05 there is one, [SECURITY.md](../../SECURITY.md), in `docs/` with the other documents, where
  GitHub reads it as the security policy of the repository. It names GitHub's private reporting,
  which the owner switched on that day. What it says of answers, of fixes, and of earlier
  releases is a first wording and the owner's to change.

What is left after that is the owner's, and none of it can be done from the development machine:

1. By hand on Windows, from the files of a `ci` run (`release-assets`) that has the owner's list
   in it: install the app and go through the lists of the phases, the one under Before 1.0.0
   first, since it moved things the older lists name, then the one of Phase 7; then the migrator,
   by the list above. The owner said on 2026-12-06 that this is done: the app "looks good and
   smooth for a small workspace". The files were those of a run of the pull request of the list
   (#20), as the owner said on 2026-12-07. The commits of that pull request after its first
   changed tests and documents only, so the app of any of its runs is the app that was merged.
   Nothing was said of the migrator. Nothing of napkid has been installed or started on Linux
   outside CI.
2. Read the pages on installation with the files in hand. The notes of the release,
   [releases/1.0.0.md](../releases/1.0.0.md), were read by the owner on 2026-12-05 and "seem ok".
   The user page of the migrator has been read by nobody but its author.
3. The [open questions](#open-questions). No decision record is marked Proposed any more.
4. Start the `perf` workflow by hand on `main` and read its summary. A run measures the branch
   it is started on, so the one for the release comes after the last merge before the tag. Its
   first run was on 2026-12-05 ([below](#the-first-run-of-perf-on-2026-12-05)), on `main`
   before the owner's list was merged: the workflow works. It is started again once the list
   is merged, and after any later pull request that changes the app. Since 2026-12-07 `main`
   holds the list (#20) and the two pull requests after it, neither of which changed the app
   (#21 the lockfile of the build tools, #22 the README). The owner started the run for the
   release that day ([below](#the-run-of-perf-for-the-release-on-2026-12-07)): done, unless
   something that changes the app is merged before the tag.
5. The release itself, as [ci.md](../dev/ci.md#release) says: push the tag `v1.0.0`, read the draft,
   install from its files once more, publish it, and change the status line of the README. Done
   by the owner on 2026-12-08, up to the status line, which is in the pull request after the
   release ([below](#after-the-release-on-2026-12-08)).
6. Once for the release: open on one system a workspace that was made on another (scenario L).
   Nothing was said of it.

The owner added two things to this list on 2026-12-05, neither planned then: GitHub shows
security issues for the repository, which get a pull request of their own after the one of the
owner's list, and the README gets a change the owner will speak about later. The issues were
read on 2026-12-06 and are the alerts of Dependabot
([below](#the-alerts-of-dependabot-on-2026-12-06)); what was to be done about them before the
release is merged (#21). The owner spoke about the README on 2026-12-07; the change is made
([below](#the-readme-on-2026-12-07)), and the owner committed it that day on the branch `readme`
in three steps, the last of them the icon under the line of the title, and merged it the same
day (#22). The branch rule allows that only with `required` green; nothing of the run was read
here. With it both additions to the list are done.

On 2026-12-07 and 2026-12-08, before the tag, the owner asked for one more change: the documents
sorted by reader, and a check of their links
([below](#the-documents-sorted-by-reader-and-their-links-checked-on-2026-12-08)). It is built and
verified on macOS, and the owner merged it on 2026-12-08 (#23). It changes no code of the app
beyond comments, so the run of `perf` of 2026-12-07 stands.

Done, by the owner's word of 2026-12-03: the branch rule for `main` requires the check `required`.

### For the owner: trying it

```text
pnpm package:migrator
pnpm smoke:migrator
```

Then the file as somebody gets it from a release: copy
`apps/migrator/release/napkid-migrate-1.0.0.js` to any other folder, and from there:

```text
node napkid-migrate-1.0.0.js --version
node napkid-migrate-1.0.0.js github --project https://github.com/orgs/github/projects/4247 --output ./roadmap --config <the mapping file> --dry-run
```

The user page is [user/migrating-from-github.md](../user/migrating-from-github.md): it is the first
text about the migrator that is written for somebody who has not built it, and has been read by
nobody else.

### To try by hand on Windows

1. `pnpm package:migrator` and `pnpm smoke:migrator`: both end without a failure.
2. The file, copied to a folder with a space in its path: `node napkid-migrate-1.0.0.js --version`.
3. A dry run and then a migration of a real project from there, with
   `--gh "C:\Program Files\GitHub CLI\gh.exe"` and an output path with a space. Open the folder
   in napkid.
4. Ctrl+C while it reads: it ends with code 130 (`$LASTEXITCODE`) and creates nothing.
5. Close the terminal window while it writes a large project: afterwards the folder is gone, or
   is there without `.napkid\config.yaml`, and napkid does not take it for a workspace.
6. `node napkid-migrate-1.0.0.js github ... | Select-Object -First 3`: the lines stop, and the
   migration still ends with a workspace that opens.

## Before 1.0.0 - the owner's list

Planned and built on 2026-12-03, from the owner's answers to what was open and from the owner's own
notes on the interface. It is no phase of spec section 21: it changes what the app shows, on the
owner's word, before the first release. From spec sections 8.5, 12.1 to 12.5, 12.8, 12.13, and
12.15, which were changed with it. The choices the list left open are in
[ADR 0034](adr/0034-interface-before-the-first-release.md). The owner confirmed them as built on
2026-12-05; they are listed as settled under [Open questions](#open-questions).

### Milestones

| No. | Milestone | State |
|---|---|---|
| B1 | A card's menu offers Archive and Move to trash, with no view open; a refusal opens the issue in the side panel, or shows in its tab (spec 12.3) | Done |
| B2 | The Archive and the Trash list have a find box, by title and by number, as quick find has; the text is kept while the tab is open (spec 12.8) | Done |
| B3 | A page that fails while it is drawn leaves an entry in the log: the kind of the error and where it was thrown, never its message; the screen says so once the log has it (spec 12.15, 12.13) | Done |
| B4 | The arrow of a list control is inside its box: the app draws it, over the system's control | Done |
| B5 | A tab and its close button are one box; the button shows on the selected tab, under the pointer, and with the focus in the tab (spec 12.4) | Done |
| B6 | The title of an issue is shown as text, on as many lines as it needs, and is marked as a field under the pointer and while it is changed (spec 12.5) | Done |
| B7 | The updates of an issue can be shown newest first: a switch in the issue view that lasts while the issue is open, and a default among the application preferences, in Settings (spec 8.5, 12.5, 12.13) | Done |
| B8 | Archive, Trash, Settings, Problems, Refresh, and Close workspace are in the header, beside the name of the workspace, on every tab; the toolbar keeps what belongs to the board and shows on the Board tab only (spec 12.1, 12.2) | Done |
| B9 | The tags of an issue and the field that adds one are one box (spec 12.5) | Done |
| B10 | The fields of an issue are one column of names beside their controls, with the status first; the issue view has lines between its parts (spec 12.5) | Done |
| B11 | Tests beside each change; the end-to-end tests follow the new places, and `e2e/interface.spec.ts` looks at what depends on the styles; the documents | Done |

Not in this stretch, by the owner's answers of 2026-12-03: the history of an archived or trashed
issue with Reveal and Copy path ("would be nice"), the difference view for a conflict and a
progress display for a large attachment (each "if easy"), and everything about Settings (reordering
by dragging, the color of a new option, comparing two versions), which is for a later version. The
sample workspace the owner proposed that day is not built either: on 2026-12-05 the owner said it
gets a pull request of its own, after this one.

### What changed for somebody who knew the app

- The row under the tabs is shorter and is there only with the board. What it lost is one row up,
  at the right of the name of the workspace, on every tab.
- The status of an issue is the first of its fields, not a list under its title.
- The preferences file can hold `updatesOrder`. The format of a workspace is unchanged.
- The page has one more call, `app.reportPageFailure`.

### What was run, on macOS, on 2026-12-03

All of it after the last change to the code:

- `pnpm check`: 2963 tests passed with the 3 Windows-only ones skipped. 47 are new.
- `pnpm test:coverage`: the floors hold, with 93.5% of lines.
- `pnpm test:e2e`: 68 tests passed, in each of two complete runs. Six are new: the four of
  `e2e/interface.spec.ts`, one in `lifecycle.spec.ts`, and one in `updates.spec.ts`; the test of
  `failure.spec.ts` now reads the log as well. `interface.spec.ts` with `failure.spec.ts`, and
  the two other new tests, passed five times in a row.
- 40 deliberate defects, one at a time, all caught. 32 were tried against the tests beside the
  code: the menu of a card that trashes where it should archive, a refusal that opens no view, a
  title that keeps a pasted line break, the order of updates that is never turned around, that
  outlives its panel or its tab, that is written to the file when it is the default, a find box
  that ignores the number or takes a part of one, a find text that outlives its tab, a report of
  a page failure that carries the message of the error, a schema that takes one, a screen that
  says "written to the log" whatever the answer, a toolbar on every tab, a Refresh that leaves
  out the lists or the folder, and so on. 8 were tried against the built app, since no test
  beside the code sees a style: the arrow of a list at the edge of its box, a second arrow from
  the system, a close button that never hides, one that the keyboard reaches unseen, a tab that
  colors only its label, a title that is a box at all times, an order of updates that is not
  stored, and a page failure that is not written.
- One fault was found by the end-to-end test while building, not planted: two cards that failed
  in one drawing left two entries in the log. The screen reports the first failure only, and a
  test beside the code fails without that.
- The look: pictures of the built app from before and after, in the light and in the dark theme,
  were looked at side by side. They are kept nowhere in the repository.
- `pnpm package`: the app, and `apps/migrator/release/napkid-migrate-1.0.0.js`, now 802,495
  bytes. It is 952 bytes larger without a change to the migrator: it carries the contracts of the
  app, which got the new call and the new preference. `pnpm smoke:packaged` and
  `pnpm smoke:migrator` passed. The notices list 215 packages, as before; no dependency was
  added.
- gitleaks over the history and over a copy of the files as they are, the new ones included: no
  finding.
- Not run: anything on Windows or Linux; any job of CI, which has not seen this work;
  `pnpm perf`, since nothing a measurement covers was changed on purpose. The frames of a drag
  were not measured again: a card got two entries in its menu and reads nothing new, and the
  test of what the board draws again holds.

### The first run on GitHub, on 2026-12-05

Run 47448409440 of `ci`, for the pull request of `prerelease-fixes`. The owner ran the commands
and handed over its jobs and the log of the steps that failed; nothing else of it was read.
`static`, `test` on Windows and macOS, `e2e` on macOS, and every job of `package` passed, so a
run keeps its files again now that the repository is public. Three jobs failed, and `required`
with them:

- `test` on Linux, in the run with the coverage thresholds: "INV-5 INV-6: deleting a status and
  a priority in use is all or nothing, across the board and the archive" in
  `packages/core/src/workspace/config-crash.test.ts` ran into the 5 seconds a test gets when it
  names no limit. The other 2962 tests passed. The test tries a crash at every point of the
  change, in memory. It takes about 1 second on the development machine and 1.5 with coverage;
  on the runner its file took 17 seconds. Nothing of the core was changed on this branch, and
  the same test passed in the runs before it. The sweeps over a real folder name a limit of
  their own (`real-directory.test.ts`, 60 to 120 seconds); the ones of this file do not. To give
  them one is proposed and not done: it changes a check, and that takes the owner's word.
- `e2e` on Windows: the new test of B1 and B2 in `lifecycle.spec.ts` read the Archive list once,
  as soon as its tab showed, and got no title: the list is read from the folder after the tab is
  there. The fault was in the test, which is mine, and not in the app. The test now waits for
  what it reads, and so do the other reads of that kind in the new tests of `updates.spec.ts`
  and `interface.spec.ts`. The other 66 tests passed, with the one that Windows skips.
- `e2e` on Linux: in "shows a deleted or broken file as such in the open view, and keeps unsaved
  text as a draft" of `issue.spec.ts`, the window of the app showed nothing within 30 seconds of
  its first start, and after that the main process gave the fixture no answer until the 120
  seconds of the test were over. The other 67 tests passed, the new ones among them. Neither the
  test nor what it starts was changed on this branch. The cause is not known. What Playwright
  kept of the failure was read and holds no more than the log of the job; the log of the app was
  not kept. One reading fits and is not shown: the main process opened an error box, which it
  does when its page fails to load or when starting fails, and waited for somebody to close it.
  The [note](notes/2026-12-05-an-app-that-showed-nothing-and-did-not-answer.md) has what is
  known, what is not, and what to read if it happens again.

What Playwright kept of the two end-to-end failures was read afterwards. For Windows it shows
the Archive tab with "Loading..." where the list would be, which is the read that came too soon.

For the Linux failure the fixture of the end-to-end tests was changed, and nothing of the app:
an app whose main process gives no answer when a test ends is ended after 30 seconds, and the
test fails with that; with a test that failed, the log of the app and what it wrote to its
output are kept with what Playwright keeps. Before, such a test ran until its time was up and
left nothing to read. Tried with an app that was made to hang, by tests that are not kept. This
was not asked for by the owner and is theirs to confirm.

Run on macOS after the changes: the three changed tests five times in a row, 15 passed;
`pnpm check`, 2963 passed with the 3 Windows-only ones skipped; `pnpm test:e2e`, 68 passed, in
each of two complete runs after the change to the fixture. That says nothing of Windows: the
read that failed there never failed here.

Open from this run: the limit for the sweeps, which is the owner's to allow, and the Linux
failure, which was seen once and is not explained.

### The second run on GitHub, on 2026-12-05

Run 47453716261 of `ci`, after the owner committed the changes above and pushed them. Again the
owner ran the commands and handed over the log of the steps that failed and what the tests kept.
One job failed, and `required` with it: `e2e` on Linux. `e2e` on Windows passed, so the read
that came too soon is gone there, and `test` on Linux passed, the sweep of the core within its
5 seconds this time.

`e2e` on Linux: 63 tests passed and five did not, each at the start of the app, each like the
one of the first run, and each with the line about a main process that gave no answer. So it
was no single case. This time the log and the output of the app were kept, and they name the
cause, which is in how the tests drive the app and not in the app:

- Playwright reads `performance` in the main process when a test first calls into it. When that
  read arrives in the few milliseconds in which the app serves its first page, the runtime is
  left without that name, its fetch classes fail to load, and with them the page. The app then
  opens its error box, as it does for a page that fails to load, and waits for somebody to
  close it.
- A release cannot be driven over the debugger, so it is not affected.
- It was made to happen on macOS: with the first call some 90 to 100 milliseconds after the
  start, one start of 123 failed with the same error and the same entry in the log.
- `e2e/before-the-app.cjs` is new, and `launch` has the runtime load it before the app. It reads
  the name first, which settles it. Aimed the same way, two starts of 108 failed without the
  file and none of 108 with it; and in Node.js by itself, without Electron or Playwright, the
  fault shows six times of six without such a first read and never with it.

The [note](notes/2026-12-05-an-app-that-showed-nothing-and-did-not-answer.md) has the whole of
it: what was kept, how it reads, what is shown and what is only read from the source of the
runtime, and what it costs.

Open from this run: the limit for the sweeps of the core is still the owner's to allow, though
this run passed without it. Whether the change holds on the runner is seen at the next run:
with one failed start in 68 and five in 68 before it, a run without one says something and is
no proof.

### The third run on GitHub, on 2026-12-05

Run 47458415103 of `ci`, after the owner committed the file that is loaded before the app. The
owner handed over the job that failed, `test` on Linux, and the list of the checks. Every other
job passed, and `required` failed with the one. `e2e` on Linux passed in 2 minutes and 26
seconds, where the two runs before took more than 6 with their failed starts: none of its 68
starts failed with the file in place. One run is no proof, as said above, and it is the first
of the three runs read here in which that job passed.

`test` on Linux, with the coverage thresholds: two tests of
`packages/core/src/workspace/config-crash.test.ts` ran into the 5 seconds a test has by default,
the one of the first run and "INV-5 INV-6: changing the category of a status is all or
nothing". The other 2961 passed. It failed in two runs of three, so it is no single case
either.

- These two are the longest sweeps of the core. Each cuts 49 calls short in three ways, which
  is 147 runs of the operation, each followed by an opening of the workspace. They take 1.0
  second each on the development machine and 1.5 with coverage. The whole suite with coverage
  takes 27 seconds there and took 77 on the runner, so on the runner they are at 5 seconds, a
  little under or a little over.
- To make them shorter would mean to cut fewer calls short, which is what they are there for.
- The tests of that file now have 30 seconds each, with the reason beside it. Nothing they
  check was changed, and a limit of a tenth of a second fails all six, so the limit is the one
  in force. The sweeps of `crash.test.ts` and `lifecycle-crash.test.ts` are not changed: the
  longest takes 0.9 seconds with coverage on the development machine, which is some 3 on the
  runner.

This changes a check, which is the owner's to allow. It was asked twice and not answered, the
failure came back, and the change was made so that it could be looked at. The owner allowed it
the same day: "Yes, keep it".

Run on macOS afterwards: `pnpm test:coverage`, 2963 passed with the 3 Windows-only ones skipped
and the floors hold; `pnpm check`.

The run after that was green, by the owner's word of 2026-12-05. Nothing of it was handed over,
so nothing of it was read here.

### The first run of `perf`, on 2026-12-05

Run 47462872727, started by the owner on `main` after the green run of `ci`, and the first run
the workflow ever had. It ended green: the app was built, started under the virtual display,
and measured, in a minute and 40 seconds. Its checkout step names the commit, a5d2314: that is
`main` before the owner's list, which was not merged yet. So the run shows that the workflow
works, and its numbers are of the code before the list.

Read wrongly at first: the log names another commit in its first lines, that of the runner's
own agent, and it was taken for the one that was measured. The owner was told the run had the
merge in it, and was told otherwise on 2026-12-06.

The same day `pnpm perf` ran three times on the development machine, on the last commit of
`prerelease-fixes`, which has the list. The runner is an AMD EPYC 7763 with 4 cores and 16 GB,
on Linux; the development machine is the Apple M1 Max of
[Phase 7](notes/2026-11-24-phase-7-findings.md#performance-measured-for-the-first-time), whose
numbers are the last column.

| Measure | Target | Runner, before the list | Development machine, with the list, three runs | Phase 7 |
|---|---|---|---|---|
| Open 200 active issues, first time | 500 ms | 266 ms | 155 to 164 ms | 135 ms |
| The same, again | 500 ms | 213 ms | 127 to 140 ms | 121 ms |
| Open the reference workspace, first time | 2,000 ms | 1,898 ms | 943 to 1,103 ms | 935 ms |
| The same, again | 2,000 ms | 1,739 ms | 907 to 991 ms | 894 ms |
| Field edit, on disk (median of 20) | 150 ms | 154 ms | 101 to 116 ms | 95 ms |
| Field edit, the slowest of 20 | - | 276 ms | 141 to 177 ms | 153 ms |
| Card move, on disk (median of 20) | 150 ms | 115 ms | 94 to 129 ms | 90 ms |
| Card move, the slowest of 20 | - | 190 ms | 130 to 378 ms | 128 ms |
| Typing, a key from press to paint (median) | none | 24 ms | 24 ms | 24 ms |
| Typing, the slowest key | none | 32 ms | 32 ms | 72 ms |
| Quick find over 2,000 cards | none | 597 ms | 297 to 371 ms | 523 ms |
| Reading the list of the 10,000 archived issues | none | 6,287 ms | 3,350 to 3,619 ms | 3,387 ms |
| Archive tab with 10,000 issues | none | 8,795 ms | 4,392 to 4,497 ms | 4,377 ms |
| Settings, to the counts of what is in use | none | 13,059 ms | 7,288 to 7,291 ms | 7,308 ms |

What the numbers say:

- On the development machine nothing moved since Phase 7 by more than the three runs differ
  among themselves, with two exceptions: the workspace of 200 issues takes 20 to 30 ms longer
  to open the first time, and quick find is faster. The four targets hold there, with the room
  they had. That is the code with the list: the list cost nothing that is measured.
- The runner takes about twice as long for everything that reads files; its code is the one
  before the list, which by the first point changes little in these numbers. Three targets hold
  on it; the median of a field edit is 4 ms over. The targets are stated for a typical developer
  laptop with an SSD (spec 15), which a shared runner with 4 cores is not, and numbers of
  different machines are not compared ([testing.md](../dev/testing.md#performance-smoke-test)).
- What the runner does show: on a machine half as fast as the development machine two of the
  four targets have no room left. The reference workspace opens in 1.9 of its 2 seconds, and
  a field edit is at its 150 ms.
- Nothing was changed. The test informs and gates nothing, and a target is changed by an ADR
  when measurements disagree with it (spec 15); one run on a shared runner is not that.
- The workflow is started again on `main` once the list is merged, for the numbers of what is
  released.

### The alerts of Dependabot, on 2026-12-06

The security issues the owner named on 2026-12-05, read from the three lists the owner handed
over ([note](notes/2026-12-06-the-alerts-of-dependabot.md)): 26 alerts of Dependabot, no finding
of code scanning, which is not set up, and no alert for a secret. All 26 are for four packages
that come with `electron-builder`. None of the four is among the production dependencies or in
a file of a release.

- Changed: `cross-spawn` 7.0.6 to 7.1.2 and `tar` 7.5.22 to 7.5.24 in the lockfile, inside the
  ranges that are asked for. That takes away four alerts, with the one marked critical.
- Left: 22, which need `tar` 8, `minimatch` 11, and `glob` 14. electron-builder 26 asks for none
  of them; 27, which does, is not released.
- The owner's word of 2026-12-06: the 22 stay until electron-builder 27 is released. `tar` 8 and
  `minimatch` 11 are not forced under electron-builder 26, which would have taken away 21 more
  and had the tool package the first release with major versions it was not released with. To
  dismiss an alert on GitHub meanwhile is the owner's to do.
- To do when electron-builder 27 is released: take it, package on the three systems, and see
  that GitHub closes the 22.

Verified on macOS: `pnpm check` (2963 tests passed, the 3 Windows-only ones skipped),
`pnpm package`, `pnpm smoke:packaged`, and `pnpm test:e2e` (68 passed). Not run: anything on
Windows or Linux; the `package` job on Windows is what shows that the tool still packages there
with the newer `cross-spawn`. The owner committed it on the branch `update-deps` and merged it on
2026-12-07 (#21). The branch rule allows that only with `required` green; nothing of the run was
read here.

### The README, on 2026-12-07

The owner's words of that day: no site for the documentation for now; the README is to be more
inviting and to show a little of napkid, perhaps with a picture or a small animation, the logo,
and a couple of emojis, with links to the documents where they help, and it stays short and in
the lean form of the other documents.

Spec 20.1 ruled out a screenshot and a list of features in the README. The request is the
owner's, so 20.1 and 20.3 are changed and the decision is recorded
([ADR 0035](adr/0035-a-readme-that-shows-the-app.md)). The owner was told of both the same day:
"thanks! sounds good".

- The README, 51 lines: the name, the icon of the app at the right under it, the description, the
  line on the origin of the name, the status line, one picture, four lines on what napkid is and
  one on the migrator, where the builds are, three links into `docs/`, the commands, the license.
- The picture: the board of a made-up workspace with one issue open beside it, 1240 by 690 points
  at two pixels for each, in a light and a dark version of about 225 KB each. GitHub shows the one
  that fits the theme of the reader. A picture and not an animation, for the reasons in the
  record.
- The two files are in `.github/images/`. Under `docs/` the check for ASCII would read them as
  text; the check is unchanged.
- An emoji is written by its name between colons, so the README stays ASCII. Outside GitHub the
  four show as their names.
- `pnpm pictures` takes both pictures anew
  ([development.md](../dev/development.md#the-pictures-of-the-readme)). The script is
  `apps/desktop/pictures/readme.pictures.ts`, with a Playwright configuration of its own; it is
  type-checked and linted with the other tools and is on no gate.

Decided here and put to the owner the same day, who agreed to each: a picture and not an
animation, the emojis by their names, the pictures in `.github/images/`, and the script kept in
the repository. Of the README as a whole: "I do like the new one!". The four lines and their
wording, the made-up workspace, and the issue that is open in the picture were not spoken of one
by one.

One thing the README says is not true yet: the builds are on the releases page. That page is
empty until 1.0.0 is published, and the status line above it says pre-release until then. The
owner, the same day: "it's ok for now". The release follows in the next pull request or in a
couple, and the status line is changed then. Since 2026-12-08 the sentence is true: 1.0.0 is
published, and the new status line is in the pull request after it
([below](#after-the-release-on-2026-12-08)).

The owner asked whether the pictures should go into Git LFS. They are not, and the answer given
was no. Together they are about 450 KB, and a new pair adds as much to the history; the icon
pictures of the app are plain files in the repository already. LFS would bring an allowance of
its own for storage and bandwidth on the account, and a clone or a checkout without it gets a
pointer in place of each picture. It is worth that for files of tens of megabytes, or for ones
that change often. The owner's to overrule.

The owner asked for a skill with which the README can be updated and its form kept. It is
`.claude/skills/update-readme/SKILL.md`, the first file of the repository under `.claude/`: the
parts of the README in their order, the rules that keep it as it is, the steps for the common
changes (the status line, a line that is no longer true, new pictures, a link), and what is done
when something new is asked for: the owner is asked first, and spec 20.1 and a new decision
record come before the README.

It was tried once, as a dry run that changed nothing: a second agent, which had seen none of this
work, followed its first version for two made-up requests. For "1.0.0 is published" it changed
the status line and nothing else, and put the wording to the owner. For a Features section, a
badge, and a picture that is out of date it left the README as it was, would have taken the
pictures anew, and put the two additions to the owner with what the specification says. In both
the line on the origin of the name was untouched. Its seventeen remarks are worked in. The worst
was a command of the skill that would have emptied a picture that is not committed yet; the skill
now keeps a copy of the pictures before a run and uses no git for it. The version with the
corrections has not been tried again.

The owner looked at the README on GitHub the same day, on the branch: the line under the title
ran across the icon. GitHub puts a title into an element of its own, which it draws over whatever
stands beside the title from outside it, and the icon was written before the title. It is now
written inside the line of the title, after the name, where GitHub draws it over the line. The
icon is where it was and as large as it was; the name stands 24 points higher, at the top of the
page. The `alt` text of the icon was empty in that form, since it stood in the heading, whose
text is the name. The owner committed and pushed it that day.

Tried with GitHub's own styles, in the browser of the development machine: on the page of a
public repository of GitHub's, the README shown there was replaced, in the page only, by the
first parts of this one with other words and a stand-in for the icon, in four forms. The form
that was pushed showed the line over the icon, at the height the owner's picture shows it; the
icon inside the title showed the icon over the line. Nothing of napkid was sent anywhere for
it. The two other forms, a smaller icon that ends above the line and the icon under the title,
were measured and not taken then.

The owner looked again: the icon lay over the line, and "bleeds a little below". It is 96 points
tall and the row of a title about 50, so half of it hung under the line. Three forms were drawn
for the owner in a local page with the measures that GitHub's page had given, of which the first
matched what the owner saw: the icon as it was; the icon at 44 points in the row of the title,
which is about the largest that ends above the line; and the icon at 96 points under the line.
The owner's word: "C, under the line". The icon is now written in a line of its own between the
title and the description. On GitHub it stands at the right under the line of the title, beside
the description, the line on the origin of the name, and the status line, which together are 104
points tall, so it ends above the picture. Its `alt` text is the one it had at first. The README
is 51 lines again, and the skill describes this form and says why the other two were given up.

[ADR 0035](adr/0035-a-readme-that-shows-the-app.md) says that the README shows the icon beside
the name. It now stands under the line of the name, at the same side. The record is left as it
is: what it decided, that the README shows the icon of the app and no second file, holds.
GitHub itself had not shown this form of the README when it was written. The owner merged it
on 2026-12-07 (#22); how it looks on GitHub was not said.

Verified on macOS:

- `pnpm check`: 2963 tests passed, the 3 Windows-only ones skipped.
- `pnpm test:e2e`: 68 passed. The script is not among them: it has a configuration of its own.
- `pnpm pictures`, then the script alone fourteen more times with the time zone fixed: the light
  picture came out the same byte for byte every time, the dark one in one of two versions that
  differ in two pixels of one icon by 2 steps of 255. Six of those runs waited two frames before
  each picture; that did not end the difference and was taken out again. The pictures in the
  repository are those of the last run.
- The line on the origin of the name is the one of the last commit, byte for byte, once in the
  README and in no other file of the repository.
- Every link and every picture of the README leads to a file that exists, and so does every new
  link of the documents that changed.
- The README laid out in a local page with styles close to GitHub's, light and dark, and looked
  at: the icon beside the name, the picture, the lines. That page did not show the line of the
  title over the icon, which GitHub then did (above).
- gitleaks over the changed paths finds nothing.
- After the skill was written and the documents were changed for it: `pnpm check` once more, with
  the same result, and the line on the origin of the name looked for once more, the skill
  included.

Not run: `pnpm package` and the packaged smoke test, since nothing that is built or packaged
changed; anything on Windows or Linux, where the script is not meant to run.

For the owner after the push: read the README on GitHub in the light and in the dark theme (the
picture follows the theme, the four emojis are pictures, the icon is at the right under the line
of the title and ends above the picture), and once on a phone, where the picture is small and
the three lines beside the icon are narrower.

### The run of `perf` for the release, on 2026-12-07

Run 47922497572, started by the owner on `main` after the README was merged. It ended green in
a minute and 57 seconds. Its checkout step names the commit, 7b590d2: `main` with #22, which is
what the tag is put on if nothing else is merged. The runner is of the same kind as in the first
run, an AMD EPYC 7763 with 4 cores and 16 GB, on Linux.

The same day `pnpm perf` ran three times on the development machine, on the same commit.

| Measure | Target | Runner, first run, before the list | Runner, this run | Development machine, this commit, three runs |
|---|---|---|---|---|
| Open 200 active issues, first time | 500 ms | 266 ms | 281 ms | 154 to 168 ms |
| The same, again | 500 ms | 213 ms | 245 ms | 134 to 143 ms |
| Open the reference workspace, first time | 2,000 ms | 1,898 ms | 1,939 ms | 1,005 to 1,041 ms |
| The same, again | 2,000 ms | 1,739 ms | 1,745 ms | 958 to 1,017 ms |
| Field edit, on disk (median of 20) | 150 ms | 154 ms | 208 ms | 97 to 102 ms |
| Field edit, the slowest of 20 | - | 276 ms | 291 ms | 146 to 166 ms |
| Card move, on disk (median of 20) | 150 ms | 115 ms | 80 ms | 99 to 119 ms |
| Card move, the slowest of 20 | - | 190 ms | 315 ms | 143 to 677 ms |
| Typing, a key from press to paint (median) | none | 24 ms | 24 ms | 24 ms |
| Typing, the slowest key | none | 32 ms | 32 ms | 32 ms |
| Quick find over 2,000 cards | none | 597 ms | 645 ms | 320 to 374 ms |
| Reading the list of the 10,000 archived issues | none | 6,287 ms | 6,068 ms | 3,549 to 3,647 ms |
| Archive tab with 10,000 issues | none | 8,795 ms | 8,806 ms | 4,402 to 4,501 ms |
| Settings, to the counts of what is in use | none | 13,059 ms | 13,167 ms | 7,289 to 8,530 ms |

What the numbers say:

- On the development machine the commit that is released measures as the list did on
  2026-12-05: every number is inside what three runs differ among themselves, and the four
  targets hold with the room they had. Two single values stand out and move no median: one card
  move of twenty took 677 ms in one run, and the counts of Settings took 8.5 seconds in one run
  and 7.3 in the two others.
- On the runner three targets hold, the reference workspace at 1.9 of its 2 seconds as before.
  The median of a field edit is 208 ms, 58 ms over its target; in the first run it was 154 ms.
  The median of a card move went the other way, from 115 ms to 80 ms. Both measure one change
  from the call to the answer that it is on disk, and the code of both is the same as on the
  development machine, where a field edit is at 97 to 102 ms. So what moved is the disk of the
  runner from one run to the next, not the app.
- What reads files takes the runner as long as in the first run, about twice the time of the
  development machine.
- Nothing was changed, for the reasons of the first run: the test informs and gates nothing,
  the targets are stated for a typical developer laptop with an SSD (spec 15), and one run on a
  shared runner is not a measurement that disagrees with them.

### The documents sorted by reader, and their links checked, on 2026-12-08

On 2026-12-07, before pushing the tag, the owner asked for a debrief of the documents: how each
is written, and whether it is for users, for developers, or notes and record keeping. Counted
that day: 82 files and about 16,000 lines under `docs/`, and five documents outside it. A tenth
of the lines is for users, a tenth is the reference for developers, 28 percent is the two
specifications, 36 percent is decision records and notes, and 18 percent is this file and the
rules for the assistant. Asked on 2026-12-08 which of them name the owner: 43 documents, 403
times; no page for users, and five pages for developers in seven sentences.

The owner then asked for a clear separation and decided it point by point, on 2026-12-08:

- A folder inside `docs/` for the specifications, the decision records, and this file, named
  `_internal`. The owner had offered `.internal` as well; the check for ASCII does not go into a
  folder whose name begins with a dot, which was tried. The notes go there too ("agreed").
- The two specifications lie directly in it and not in a folder of their own: "no problem with
  that as long as they're in internal". Asked whether they belong there or with the pages for
  developers, the answer given was there, for the two reasons that ADR 0036 holds; the owner did
  not speak against it.
- The five pages for developers go to `docs/dev/` ("sounds good"), the README of the migrator
  stays where it is ("yep"), and the links from those pages into the specifications stay ("no
  problem with keeping the links").
- The owner is named in the internal records only: "prefer not to have the owner mentioned
  outside internal records (_internal/)". `CLAUDE.md` and the skill for the README "don't need
  any change whatsoever".
- A linter for the links, "lychee or something", fine if it runs on GitHub only. The first
  answer here was a script of our own, for two reasons the owner took apart: a link to the
  network can be left out by a setting, and lychee checks links inside the repository as well.
  The owner installed lychee 0.24.2 on the development machine and asked for it to be tried and
  for the decision to follow from that. It did: lychee for the links, and a small check of our
  own for the paths that are no links, which lychee does not read
  ([ADR 0037](adr/0037-links-and-named-paths-are-checked.md) has what was tried).
- Both in one pull request ("how about both in the same pr?").

What was built, the checks first, so that they could prove the move:

- `pnpm check:links`: lychee over `README.md`, `CLAUDE.md`, the README of the migrator, the
  skills under `.claude/`, and `docs/`, with its settings in `lychee.toml` (no network, headings
  followed). The `static` job of `ci` downloads lychee at a pinned version, verifies it against a
  pinned checksum, and runs the same script.
- `pnpm check:docs` is two steps now: the check for ASCII as it was, and a check that every path
  under `docs/` that a file names in plain text is there, letter for letter
  (`scripts/doc-paths.ts`, `scripts/check-doc-paths.ts`, 17 tests). On the layout of the day
  before it found nothing wrong in code; what it reported were made-up paths in the tests and
  comments of the check for ASCII, which now name real files.
- The move ([ADR 0036](adr/0036-documents-sorted-by-reader.md)): `spec.md`,
  `github-migrator-spec.md`, this file, `adr/`, and `notes/` to `docs/_internal/`;
  `architecture.md`, `development.md`, `testing.md`, `ci.md`, and `dependencies.md` to `docs/dev/`.
  136 links were corrected in 18 documents, as lychee had counted on a copy beforehand, and 58
  paths in plain text in 29 files: comments in code and in workflows, one message of
  `scripts/notices.ts`, the specification, the README, `CLAUDE.md`, and the skill.
- Seven sentences no longer name the owner: three in `ci.md`, one each in `development.md`,
  `testing.md`, `dependencies.md`, and the README of the migrator. Where a role is needed it is
  "the maintainer"; the cost of packaging for every pull request points to ADR 0026. One comment
  in the code did the same (`apps/migrator/spike/spike.ts`).
- The index is in three groups, and `docs/_internal/README.md` says what the folder holds, how its
  documents differ from the others, and where they were before.
- Spec 19.2, 19.3, 20.2, 20.3, and 20.4 say all of it. 20.3 has three new rules: links lead
  somewhere, named paths are there, and the owner is named under `docs/_internal/` only. 20.4 says
  that a link in an accepted record is corrected when a document moves, and that a path in its
  text stays.
- 28 paragraphs of the pages for developers and of `workspace-format.md` were wrapped again,
  because the longer paths of their links had pushed lines past the width. Records were not
  wrapped again.

Three things went wrong on the way:

- Two trial runs of lychee, made to find the names of its settings, ran without the setting that
  keeps it off the network, and fetched the thirteen links that lead there: public pages of
  GitHub, those of this repository among them. Ten answered, and the three that lead to the tag
  `v1.0.0` did not, which is what they will do until the tag exists. The owner was told.
- The owner was told that no code names the owner. One comment did. The search had used a word
  boundary that `git grep -E` does not know on this machine, so it found nothing and said
  nothing. Searched again without it; the comment is reworded, and the owner was told.
- The first count of the mentions in this file, 196, was a count of lines; 238 is the number.

Verified on macOS on 2026-12-08:

- `pnpm check`: the format check, the linter, both docs checks, the type-check, and 2980 tests
  passed, 3 skipped (the three that run on Windows only), 17 of them new.
- `pnpm check:links`: 670 links sound, none broken, 14 to the network left alone.
- The check of named paths: 88 paths in 382 files, all there.
- `pnpm test:e2e`: 68 passed. Nothing that is built changed; it was run because four files of
  the end-to-end tests changed in a comment.
- gitleaks: nothing in the 65 commits of every branch, nothing in the files as they are.
- The README: one line changed, the link to the page on development. The name-origin line in the
  README is as it was, byte for byte, once, and in no other file.
- In the code of the app and of the core only comments changed, so the app that is built is the
  one that `perf` measured on 2026-12-07.

Not verified, and for the owner:

- The two new steps of `static` have not run. The address of the download and the checksum are
  those of the release of lychee, read from its own checksum file; where the program lies inside
  the archive was not looked at, so the step searches for it. The first run on GitHub shows
  whether that holds.
- A file name in the wrong case passes lychee on a Mac. The job on Linux is expected to fail it;
  nobody tried.
- `CLAUDE.md` and the skill: the owner said they need no change. Ten paths in `CLAUDE.md` and
  seven in the skill were brought to the new places, and nothing else in either was touched. The
  owner was told so twice beforehand and did not answer to it: to look at in the diff.
- The wording of the new rules in spec 20.3 and 20.4 is not the owner's. What they say was asked
  for; how they say it was not read.
- The files were moved as files, so git shows the old paths as removed and the new ones as
  untracked until they are staged together.

Noticed on 2026-12-07 and left as they are, since the owner went on to other things when asked:
the status of ADR 0002 still waits for a first run of `package` that has long been green, and
Appendix B of the specification still lists the license and the visibility of the repository as
open.

### The security policy in the root, on 2026-12-08

The owner committed the change above as `a8cb871` on the branch `docs-reorg`, with the 67 moves
recorded as such, and opened the pull request. Its run of `ci` was green, as the owner reported:
the two new steps of `static`, which had not run before, hold.

On the front page of the repository the owner then saw the links of the security policy lead
nowhere. GitHub shows the policy there too and reads its links from the root, and the file lay
in `docs/`. Asked for: the file in the root, where its links work both ways. Done the same day:

- `docs/SECURITY.md` is `SECURITY.md`, moved as a file. Its four links start at the root, the
  index of `docs/` links to it there, and the one link to it in this file was corrected.
- `pnpm check:links` and the check for ASCII name it in its new place; before, both reached it
  through `docs/`. The check for ASCII reads 86 files as before.
- Spec 20.2 and 20.3 and the page on development say where it lies and what reads it.
- ADR 0036 and ADR 0037 were changed in place, and no third record follows them: both belong to
  this pull request and reach `main` as they are when it is merged. ADR 0036 holds the policy
  under `docs/` as an alternative that was built first. ADR 0037 holds what lychee cannot see: a
  file that GitHub shows in another place than its own. "Two thirds of the documents" in ADR 0037
  is "most" now; 67 of 82 files moved.
- Verified on macOS: `pnpm check` (2980 tests passed, 3 skipped; 92 named paths in 382 files),
  `pnpm check:links` (670 links sound). A throwaway script read the 670 links once more and found
  each of them there letter for letter, with no capital letter in a heading's name, so the job on
  Linux has no wrong case to fail on. Whether lychee fails one there is still not tried.
- Not verified, and for the owner after the push: the front page of the repository, and the
  policy under the Security tab, with the file in the root.

The owner committed it as `62e008f`. Run 47959083273 of `ci` on that commit failed in one job,
`test` on Windows: "MIG-D: an archived item keeps its attachments in the archive" in
`apps/migrator/src/attachments/migration.test.ts` and "MIG-H: reads every page of items and of
comments" in `apps/migrator/src/main.test.ts` ran into the 5 seconds a test has by default. Each
writes a whole workspace into a real folder and takes 0.6 seconds on the development machine;
the slowest of the two files takes 0.9. The branch changed comments only in the migrator and in
the core, `62e008f` changed neither, and the same code passed on Windows in the run before. Read
from the page of the run, which shows what failed without a sign-in, and not from its log. The
owner was told to run the failed job again. These tests have no limit of their own, as the
sweeps of `config-crash.test.ts` had none before 2026-12-05; a limit is a change of a check and
was not made.

### The documents checked against the code, on 2026-12-08

While `ci` ran on the pull request the owner asked for a full check of the documents: whether
they are right, whether anything outside `docs/_internal/` names the owner or a dated decision,
and which pages outside it are written so that every small change needs an edit. The check
changed nothing. What it found waits for the owner's word.

How it was done: four reviews in parallel read the pages against the code, about 1,500
statements by their own count (the pages for users with the README and the notes of the release;
the format of a workspace, the guide to the migrator, its README, and the security policy; the
four other pages for developers with the index; the page on architecture). Every finding below
was then read again by hand, in the document and in the code. Searches and two throwaway scripts
covered the owner, the dates, the links, and the names of files.

Sound:

- No page outside `docs/_internal/` names the owner, in any wording, a line break between the
  words included. `owner/repository` in an example of `workspace-format.md` is GitHub's word for
  an account.
- All 670 relative links lead to a file that is there letter for letter.
- Every source file that a page names exists: 109 names in `architecture.md`, 60 in
  `testing.md`.
- One number stands on two pages, 100 MB, and it is two limits: an attachment in the app and an
  upload in the migrator.

Dated, outside `docs/_internal/`. None is a decision of the owner; all are facts with a day:

- `dev/dependencies.md`: the count of packages and licenses "as of 2026-11-20", the audit of
  that day, the day `yaml` 2.9.1 was released (a version, on a page that says it repeats none),
  and the 26 alerts of 2026-12-06.
- `dev/ci.md`: public "since 2026-12-05", and a step of a release that is for the first one only.
- `dev/architecture.md` and the README of the migrator call the script in `spike/` "the script
  of M1" and "of the first phase".

Wrong, on the pages for users:

- `user/settings.md`, the table of sections: how many versions are kept is set under "Versions
  of the configuration". "History of the configuration" is the list of the versions. The table
  has six of the eight sections of the view.
- `user/workspaces.md`, a configuration that is not valid: "The message lists what is wrong."
  On opening, the message says only that it is not valid; the core hands the faults on and the
  window does not show them. They are shown when the file breaks while the workspace is open.
  The page or the app.
- `user/issues.md`: "A mark on a card says that its due date has passed." Only where the due
  date is shown on cards, which a new workspace does not do, and not in a completed status. The
  page says what spec 12.3 says. The page, or the app and the specification.
- `user/troubleshooting.md`, two files of one number: "Every file with that number is listed."
  A twin in the archive or in the trash has no entry of its own; the entry of the other names it.
- `user/workspaces.md`, moving a workspace: the old entry stays "until you remove it". The list
  holds ten, so it also goes when ten others were opened.
- `workspace-format.md`: the files shown as pictures leave out SVG, which `user/issues.md` has.
  "Two things are worth knowing" stands before three. "Nothing in it names the computer", and
  the lock holds the name of the host, as the page itself says further down.
- `user/migrating-from-github.md`: the migrator "sends nothing anywhere but its questions to
  GitHub, through the GitHub CLI". The uploads are fetched by the program itself, without
  credentials, from four hosts, one of them at amazonaws.com.
- `SECURITY.md`: the page on installing "says ... how to compare a download with its checksum".
  It says to compare, in four places, and nowhere how.
- `user/installation.md`: the table of what a release holds leaves out the file of the migrator.
- Names that the screen does not show as the page writes them: the button "Open in a tab" of a
  card is an icon without words, and the menu says "Open in tab"; "Quick find" is a box that
  reads "Find by title or #ID"; "Recovered drafts" is a sentence on screen; with several issues
  unsaved the answers are "Save all" and "Discard all"; a problem that is a symbolic link offers
  no "Open in editor".
- Lists that are short by an item: the folders not to change in `user/other-programs.md`
  (`.napkid/config-history/`), the preferences in `user/backups.md` (the width of the panel, the
  order of updates).

Wrong, on the pages for developers:

- `dev/architecture.md`: the calls of `workspace` are fourteen and the table has twelve
  (`openProblem` and `revealProblem` came with 3b59739, which edited the page and not this row).
  The diagram of the processes shows the foundation: one store where there are seven, one event
  where there are eleven, and no workspace controller with the core in the main process. The
  rows of the app store, of the settings, and of the contracts each leave out what came later
  (the order of updates and the last failure; the control for the order of updates; the schemas
  of every group, not of `app` alone). In some ten more places the wording is stronger than the
  code: "the only", "the one", "everything".
- `dev/testing.md`: "no sleeps", and the end-to-end tests wait a fixed time in six places
  (`board.spec.ts`, `attachments.spec.ts`, `smoke.spec.ts`). Component tests "render the whole
  App", and five of seventeen files render one component. The table of levels has no row for
  the 13 `.test.ts` files of the renderer nor for the smoke test of the migrator.
- `dev/development.md`: "A type assertion or a lint suppression carries its reason on the line
  above." The suppressions do. Most assertions do not: three places were read
  (`packages/core/src/issues/placement.ts`, `apps/migrator/src/main.ts`,
  `apps/desktop/src/renderer/stores/ui-store.ts`), and the review counted about 155 by a
  pattern, some 28 with a comment near; that count was not confirmed. `CLAUDE.md` has the same
  rule, so this is the code against a rule and not only a page. `pnpm check:deps` is called the
  architecture test and runs all seven test files of `scripts/`.
- `docs/README.md`: "The release workflow publishes them." It makes a draft; a person publishes.
- `dev/ci.md`: the setup action is "shared by all jobs", and six of ten use it; "Every job
  calls the same pnpm scripts", and four call none.
- `dev/dependencies.md`: `tslib` is reached through the dnd-kit packages too. The editor is
  taken "not as the bundle that also brings search, completion, and linting": completion and
  linting are installed through `@codemirror/lang-markdown`, and ADR 0015, which the row cites,
  says nothing of it. `radix-ui` is behind the toggle as well as the toggle group.
- The README of the migrator: `src/cli.ts` is "the one place that touches the process"
  (`node-version.ts` and `github/gh.ts` do too); "one test" starts Node.js in the place of `gh`
  (a block of eight); the list of what the smoke test starts leaves out a GitHub CLI that is
  not there.
- In the specification, noticed on the way: 4.7 says the install script of Electron must be
  allowed in `pnpm-workspace.yaml`. The package has none, and the file says `electron: false`.

Written so that a small change needs an edit, most exposed first:

- `dev/architecture.md`: a row for every file of the main process (19) and of the stores (7),
  half of the files of the features by name (18 of 36), 25 of 27 modules of the migrator, 18
  files and 25 arrows of the core in a diagram, and every call by name. It was edited in 18 of
  the 25 commits of the repository, and the five places above are where an edit missed a row.
- `dev/dependencies.md`: a row for every dependency with its license, which the generated
  notices hold as well, and the dated counts above.
- `dev/development.md`: 23 scripts in a table beside `package.json`, 11 TypeScript projects in
  a table, and the files that the two checks of the documents read, which the move of the
  security policy had to change by hand on the same day.
- `dev/ci.md`: every job with its steps beside the workflow files, and small counts (ten files,
  two lines, days of retention, names of runner images).
- `dev/testing.md`: the table of levels by pattern of file name, which test file replaces
  which dialog, and measured numbers that nothing in the code holds (49 calls, 147 runs).
- `user/migrating-from-github.md`: `napkid-migrate-1.0.0.js` by its full name in five places.
- Lists on the pages for users that copy the app: the sections of the settings, the files of a
  release, the names of buttons. A page for users has to name what is on screen; these are the
  places that were already off.
- `workspace-format.md` is a reference and has to be complete. No test reads it, and it was off
  in the three places above.
- Not exposed: `SECURITY.md`, the indexes, and the pages for users where they say what napkid
  does and not what a control is called.

Not checked, because it needs GitHub, another system, or a run: the settings of the repository
that `dev/ci.md` describes, what each operating system says at a first start, the two statements
on speed in the notes of the release, and the links to the network.

The owner had the wrong statements corrected on this branch the same day ("Yes, correct them"),
with each page changed to say what the app does. The lists that copy the code, and the type
assertions without a reason, wait until after the release, as was proposed with the question.

Corrected, in 15 documents and in no code: every statement listed above as wrong, on the pages
for users and for developers, with these to know of:

- Where the page and the app differed in what napkid does, the page follows the app now, and the
  app was not touched. Two of these are the owner's to decide after the release: on opening a
  workspace whose configuration is not valid, the window does not show the faults that the core
  hands on; and the mark for a date that has passed shows only where the due date is on cards,
  while spec 12.3 asks for it on every card whose issue is not completed. The second is the code
  against the specification, and the specification was not changed.
- Added, because a sentence promised it: how to compare a checksum, with one command for each
  system, in `user/installation.md` under "Unsigned builds", which is where `SECURITY.md` sends a
  reader. The command for macOS was run. Those for Windows and Linux were not.
- Also added: the file of the migrator among what a release holds (`user/installation.md`), a
  row for the smoke test of the migrator in the levels of `dev/testing.md`, and the workspace
  controller with the core in the diagram of the processes.
- `user/workspaces.md` says how napkid asks about unsaved text by a link to `user/issues.md` and
  no longer by naming the answers a second time.

Left as it is, on purpose:

- The dated statements. None is wrong today.
- `user/other-programs.md`, the folders that other programs are not to change: spec 11.1 names the
  same four, and `.napkid/config-history/` is in neither.
- The README of the migrator, "the only code in this repository that starts another program or
  opens a connection": it is the rule of `CLAUDE.md` in the same words. The scripts of the
  repository start programs, and the app hands a file or a link to the system.
- `dev/architecture.md`, an attachment "written with one exclusive, durable write": the code
  looks whether the name is taken and then moves a staged file onto it, so a file that another
  program puts there between the two would be replaced. The page, the specification, and
  ADR 0018 say "exclusive". Whether the code or the wording moves is the owner's, after the
  release.
- Spec 4.7 on the install script of Electron, and `dev/development.md` on type assertions.

Verified on macOS: `pnpm check` (2980 tests passed, 3 skipped), `pnpm check:links` (677 links
sound, none broken), the format check. Nothing that is built changed, so the end-to-end tests
were not run. The README was not touched. Not verified: the diagram of the processes as GitHub
draws it, and `Get-FileHash` on Windows.

### The release of 1.0.0, on 2026-12-08

- The owner committed the documents as they were corrected, and merged them the same day (#23).
  The branch rule allows that only with `required` green; no run after the corrections was read
  here.
- Asked whether anything else was to be done first, the answer here was no: the run of `perf`
  of 2026-12-07 stood, since #23 changed the app in comments only, and what was put off
  ([above](#the-documents-checked-against-the-code-on-2026-12-08)) could wait.
- The owner tagged the merged commit `v1.0.0` and pushed the tag. Seen here: the tag is on
  `bea8237`, the commit of #23. `release` ran for the first time and made the draft, by the
  owner's word; nothing of the run was read here.
- The draft showed a line break wherever the notes have one in the file, so sentences stopped
  in the middle of a line. The notes were wrapped at about 100 columns like every document, and
  GitHub shows the text of a release as it shows a comment, with every line break kept
  ([ADR 0038](adr/0038-notes-of-a-release-one-line-for-each-paragraph.md)). The mistake was
  made here, when the notes were written, and no check or local view could show it. The owner
  was given a copy with one line for each paragraph and each item, the same words in the same
  order, put it into the draft, and agreed to the lasting correction for the pull request after
  the release.
- The owner installed from the files of the draft, checked, and published the release: "installed
  and checked, published". On which system, and whether a checksum was compared, was not said.
  Scenario L, a workspace made on one system and opened on another, was not spoken of.

### After the release, on 2026-12-08

The pull request that the owner asked for once the release was published. It changes documents
and scripts, and nothing that is built.

- The README: the status line reads "Status: released, and still under development." It is a
  proposal, written into the file so that it is seen in its place; the wording is the owner's.
  It has no version number and promises nothing. The name-origin line in the README is as it
  was, byte for byte, once, and in no other file. The words under "Install" agree with
  `user/installation.md`. The pictures are those of the app that was released: since they were
  taken (#22) the renderer changed in five comments and nothing else, so they were not taken
  anew.
- `docs/releases/1.0.0.md` has one line for each paragraph and each item: 61 lines where there
  were 84, the same words in the same order, and the same bytes as the copy the owner was given
  for the draft.
- A third step of `pnpm check:docs`, `pnpm check:docs:releases`: it reads every file of
  `docs/releases/` and fails on a line that goes on with the paragraph, the item, or the quote of
  the line before it (`scripts/release-notes.ts`, with 17 tests; the runner is
  `scripts/check-release-notes.ts`). A line break that is meant is written with a backslash. It
  fails where the folder holds no notes at all. Tried on the notes as they were: 23 lines
  reported, which is 84 less 61, and the script ends with code 1.
- [ADR 0038](adr/0038-notes-of-a-release-one-line-for-each-paragraph.md) records the decision,
  with what was turned down: joining the lines in the workflow, and correcting each draft by
  hand. Spec 20.3 has the rule. `dev/development.md` names the exception to the 100 columns and
  the third thing `pnpm check:docs` fails on. `dev/ci.md` says it where the notes are written,
  and its step for the first release, the status line, is gone from the list.
- The skill for the README says one thing more: a diff without context lines still holds the
  name-origin line in the README, in the header of its hunk. That happened here: the diff of the
  status line was printed with its headers, and the beginning of that line with them, into the
  output of the session. It went into no file and no reply.
- This file: the two tables at the top, what was left before 1.0.0, and the places that spoke of
  the release as still to come.

Not decided: the notes begin with the heading "napkid 1.0.0", and a release shows them under its
own title of the same words, so the name stands twice on the page of the release. The file was
left as it is, and the owner was asked.

Verified on macOS: `pnpm check` (2997 tests passed, 17 of them new, 3 skipped), `pnpm check:links`
(697 links sound, none broken), and `pnpm test:coverage` (floors passed, 93.6% of lines). Nothing
that is built changed, so the end-to-end tests and the packaging were not run.
Not verified: how the release of 1.0.0 reads on GitHub now, which was not looked at from here,
and the new check on Windows.

What waits now, each recorded where it came up: Dependabot's updates, which the owner put after
1.0.0 and which were to be the first pull request after it, a place this one took
([Open questions](#open-questions)); the sample workspace (the same place); the two
places where the app and a page differed, the lists that copy the code, the type assertions
without a written reason, and the wording on how an attachment is written
([above](#the-documents-checked-against-the-code-on-2026-12-08)); and electron-builder 27 for the
alerts that stayed ([above](#the-alerts-of-dependabot-on-2026-12-06)).

### To try by hand on Windows

1. The header: Archive, Trash, Settings, Refresh, and Close workspace at the right of the name, on
   the Board tab, on the Archive tab, and on the tab of an issue. Make the window narrow: the three
   names give way to their pictures, and nothing runs into the name of the workspace.
2. The lists (Sort on the board; Status and Priority in an issue; the lists in Settings): the arrow
   is inside the box, there is one arrow and not two, and a click on the arrow opens the list. In
   the dark theme the opened list is dark.
3. Tabs: open two issues in tabs. The pointer over the tab that is not selected colors the whole
   tab, the X included, and the X shows; away from it the X is gone and the tab keeps its width.
   Tab with the keyboard to a tab that is not selected: its X shows.
4. The title of an issue with a long title, in the side panel: it reads as text on several lines.
   The pointer over it marks it; a click edits it; Enter saves; Escape puts the saved one back.
   Paste two lines into it: one line.
5. Tags: the tags of the issue are inside the box where one is typed; the suggestions of the system
   still open under it.
6. Updates: with two or more, the button beside "Updates" turns the order around, and the way to
   add one moves to the top. Close the issue and open it: the preferred order again. Settings,
   Order of updates, Newest first: an issue opens that way, also after napkid was closed and
   started again.
7. The context menu of a card: Archive and Move to trash, with no panel opening. With unsaved text
   in the issue, the question comes first.
8. The Archive tab with several issues: the find box narrows the list by a word of a title and by
   `#` and a number, says how many of how many, and is empty again after the tab was closed.
9. Help, Open Log Folder: after a page failure, which no known step causes, `napkid.log` would hold
   "The page failed while it was drawn". Without one, only check that the log opens as before.
10. In PowerShell, `Get-FileHash` with the name of a downloaded file of a release and
    `-Algorithm SHA256`, as the page on installing gives it since 2026-12-08: the checksum is the
    one in `SHA256SUMS.txt`, in capital letters.
11. `pnpm check:docs`: its third step says that the notes of every release have one line for
    each paragraph and item, with one file checked.

## Outside the phases

| Change | State |
|---|---|
| One required check for the `ci` workflow ([ci.md](../dev/ci.md#the-required-check)) | Merged. Its script was run locally against sample results: it passes only when every needed job passed. |
| The packaged smoke test knows the groups of the preload API | Fixed in Phase 3. It still expected the single group of Phase 0 and had been failing since Phase 2 without being run. It passes on macOS, with the groups of Phases 4 to 6 added. |
| Try again for a change that waits for a file (spec 10.4) | Built on 2026-11-21 on the owner's word, after Phase 6 and before Phase 7 ([note](notes/2026-11-21-try-again-for-a-waiting-change.md)). Verified on macOS, and merged with Phase 6; every job was green. |
| A shortcut pressed on the button of a card was lost ([note](notes/2026-11-21-shortcut-lost-on-the-button-of-a-card.md)) | Fixed on 2026-11-21, on the branch of Phase 6, after its commit. Found through the `e2e` job on macOS, which failed twice on pushes to `main`, one of them the push of Phase 4, at the same step of `issue.spec.ts`, while the pull requests were green. The fault is shown and fixed; that it is what failed in CI was not reproduced locally. Merged with Phase 6, and every job was green; a failure that came now and then is not proven gone by one run, so if it comes back at that step the note says what to read. |
| The end-to-end fixtures removed the workspace under the running app ([note](notes/2026-11-21-workspace-removed-under-the-running-app.md)) | Fixed on 2026-11-21, in the fixtures and two tests; the app is unchanged. Found through the `e2e` job on Windows on the pull request of Phase 6: the steps of one test passed, and the cleanup after it ran until the test was out of time. The cause was replayed on macOS; Merged with Phase 6, and `e2e` on Windows was green after it. |
| A card dragged from column to column without being let go blanked the window ([note](notes/2026-12-01-a-dragged-card-blanked-the-window.md)) | Fixed on 2026-12-01, on the branch of M2, after its commits. Found by the owner in the packaged build, on the first workspace the migrator wrote; it happens on a board of six cards as well and has been there since Phase 2. A card now enters one column per drawn frame. A new end-to-end test fails without the change and passes with it. Verified on macOS, and tried by the owner in the rebuilt packaged build on a board of 100 issues, where dragging felt right. Merged with M2; the owner reported CI green. Two things were left to the owner: a page that fails while it draws still shows a blank window, and a drag on a very large board has hitches. Both were taken up on 2026-12-03. The page that fails has the last row of this table. The hitches were reduced in a change of its own on the owner's word ([note](notes/2026-12-03-smoother-dragging-on-a-large-board.md)): a column and a card are drawn again only when they changed. On a board of 664 cards the frames of 50 ms or more went from 23 to 25 down to 4 to 6, and the longest frame from 100 ms down to 50 ms; a small board is as it was. Verified on macOS and merged on 2026-12-03; not tried by hand on Windows. One thing of it can be seen: a card that makes room for the dragged one is at its new place at once, where it jumped aside and slid back before. The owner said on 2026-12-03 to keep it so ([ADR 0012](adr/0012-drag-and-drop.md), point 5). |
| The migrator says how many completed issues have their time of completion from GitHub ([M4](#against-github-on-2026-12-01-a-dry-run-of-the-roadmap)) | Built on 2026-12-01, after the owner's dry run of M4 showed that the number was nowhere on the screen. One line under "Reading the history...", left out when no issue is completed. Verified on macOS with everything a phase is verified with, and with five deliberate defects, all caught. M4 was merged before it. On the owner's word of 2026-12-02 it got no pull request of its own and was merged with M5. |
| Two requests for a workspace at once met each other's lock ([note](notes/2026-12-03-two-openings-at-once.md)) | Fixed on 2026-12-03, on the branch of M5, after its commit. Found through the job `e2e` on Windows, which failed once on that pull request in a test of the recovery screen. A window that asked to open a workspace twice in quick succession, as by Try again and then "set the change aside", had the second request refused with "open in another napkid window" by its own first one; no file was at risk. The main process now takes creating, opening, and closing one at a time. A unit test and a new end-to-end test fail without the change, the second with the message of the failed job, and pass with it. Verified on macOS. That this is what failed on the runner is the reading that fits and is not shown by the run. Merged with M5; after it the owner reported CI green, the job that had failed included. One thing is left to the owner: the recovery screen does not show that a try is under way. |
| A page that fails while it is drawn says so, and the recovery screen shows a try that is under way ([note](notes/2026-12-03-a-failing-page-and-a-try-under-way.md)) | Built on 2026-12-03, on the owner's answers to the two questions that were open about them. A page that fails while it is drawn shows a screen with what failed and two ways on, to load the window again and to close the workspace; the recovery screen says that a try or a setting aside is under way, takes nothing else meanwhile, and says when a try changed nothing. Verified on macOS: `pnpm check` (2911 tests passed, the 3 Windows-only ones skipped), the coverage floors, `pnpm test:e2e` twice (62 tests passed each time, one of them new, and the new one with the test of the recovery screen five times in a row), `pnpm package` with both smoke tests, gitleaks over the history and the files, and 24 deliberate defects, all caught, one of them the page with nothing around it, which the end-to-end test finds blank. Merged on 2026-12-03; not tried by hand on Windows. The second way on, closing the workspace, was added while building; the owner said on 2026-12-05 that it stays ("sounds ok"). Since the owner's list of 2026-12-03 the failure also leaves an entry in the log ([Before 1.0.0](#before-100---the-owners-list), B3). |

What was run for the Try again, on macOS, on 2026-11-21: `pnpm check` (2474 tests, the 3 Windows-only
ones skipped), `pnpm test:coverage` (floors passed, 92.6% of lines), `pnpm test:e2e` (48 tests, one
of them new, two complete runs, and the new one five times in a row), `pnpm package` with
`pnpm smoke:packaged`, gitleaks over the history and a copy of the tree, `pnpm deps:audit`, and 20
deliberate defects, of which 19 were caught and one showed code that did its work twice and was
removed. To confirm after the push: `e2e` on Linux runs `waiting.spec.ts`, which takes the write
permission from a folder; on Windows that test skips itself, and the banner is to be tried by hand
(Phase 5, hand test 3, and Phase 6, hand test 8).

What was run for the lost shortcut, on macOS, on 2026-11-21: `pnpm check` (2477 tests, three of them
new, the 3 Windows-only ones skipped), `pnpm test:coverage` (floors passed, 92.6% of lines),
`pnpm test:e2e` (48 tests, two complete runs, and `issue.spec.ts` five times in a row),
`pnpm package` with `pnpm smoke:packaged`, gitleaks over the history and a copy of the tree,
`pnpm deps:audit`, and two deliberate defects, both caught. To confirm after the push: `e2e` on
macOS, on the pull request if the macOS jobs run there and on `main`. If the first test of
`issue.spec.ts` fails again at its Ctrl/Cmd+W, the explanation in the note is wrong, and the
output the job keeps (`e2e-results-macos-15`) is the next thing to read.

What was run for the fixtures, on macOS, on 2026-11-21: `pnpm check` (2477 tests, the 3 Windows-only
ones skipped), `pnpm test:e2e` (48 tests, two complete runs, and `updates.spec.ts` with
`attachments.spec.ts` five times in a row), and gitleaks over the history and a copy of the tree.
Two things were tried with a test written for the purpose and removed again: the workspace folder
is still there when the app ends, and a test that ends with unsaved text fails after eleven seconds
with the new message and leaves no process. Coverage, packaging, and the packaged smoke test were
not run again: the app has not changed since they last passed. To confirm after the push: `e2e` on
Windows. If a test there fails with "The app was still open", its name says where to look; if the
cleanup still runs out of time, the explanation in the note is wrong.

What was run for the smoother dragging, on macOS, on 2026-12-03, is in
[its note](notes/2026-12-03-smoother-dragging-on-a-large-board.md#what-was-run), with the frames
before and after. To try by hand on Windows: the five points
[at the end of the note](notes/2026-12-03-smoother-dragging-on-a-large-board.md#for-the-owner-to-try-on-windows).

On GitHub the branch rule for `main` requires the status check `required`, as the owner said on
2026-12-03. So every pull request that was merged under the rule passed every job that `required`
needs, also where no single run was read from here; since when the rule is in place was not said.

The `package` workflow, which was open from Phase 0 as a workflow to start by hand, runs as a job
of `ci` since Phase 7 and has been green on the three systems since 2026-11-26. `release`, which
needs a tag, ran once: on 2026-12-08 for `v1.0.0`, where it made the draft
([above](#the-release-of-100-on-2026-12-08)). `perf`, which is started by hand, ran twice: on 2026-12-05
([above](#the-first-run-of-perf-on-2026-12-05)) and on 2026-12-07 for the release
([above](#the-run-of-perf-for-the-release-on-2026-12-07)).

## Not built yet

Nothing is stubbed: what exists is complete for what it claims to do.

Board and workspaces:

- The history of an archived or trashed issue cannot be looked at, and Reveal in file manager and
  Copy file path are not offered for one. The read-only view says how many revisions there are.
- The Archive and Trash lists are read in full each time their tab is shown. They have a find box
  for titles and numbers since 2026-12-03, and no filter, no search through the text of an issue,
  and no paging. With 10,000 archived issues the Archive tab takes about four seconds to
  show ([findings](notes/2026-11-24-phase-7-findings.md#performance-measured-for-the-first-time)).
- A relative link that is not an attachment of the issue, such as a link to another issue file, is
  not opened (spec 8.6).
- The compare view of a conflict shows the two versions side by side as text. It does not use the
  difference view of the history.
- The attachment folder is not watched: a file that another program adds or removes shows when the
  issue is read again or the workspace is refreshed. There is no progress display while a large file
  is attached.
- Settings: the order of statuses and priorities is changed with buttons, not by dragging. A new
  option starts gray. Two versions of the configuration cannot be compared; a version is shown as
  its text. A tag rename or merge cannot be taken back other than by renaming again.
- Auto-scroll during a drag in a long column was not measured. A board of 2,000 cards opens in
  under a second and finds a card as fast as its title is typed
  ([findings](notes/2026-11-24-phase-7-findings.md#performance-measured-for-the-first-time)).
  A drag on a board of 664 cards still has hitches when the card enters another column: since
  2026-12-03 a frame of 50 ms about once in five such moments, and frames of 25 to 42 ms with
  the others, where every such moment had a frame of 50 to 100 ms before. What is left is the
  drag library's work for every card the page holds; only holding fewer cards in the page would
  take it away, and that is not built: the owner keeps it for after 1.0.0 (2026-12-05)
  ([note](notes/2026-12-03-smoother-dragging-on-a-large-board.md#what-is-left)). It was first
  measured on 2026-12-01
  ([note](notes/2026-12-01-a-dragged-card-blanked-the-window.md#how-a-drag-feels-on-a-large-board)).
- The screen for a page that fails while it is drawn covers that and no more: a failure in the
  answer to a click, or in something the page waits for, is not caught by it. Since 2026-12-03 the
  log says where such a draw failed and of what kind, and never the message of the error; in a
  packaged build the names in that entry are the short ones the build gives the code.
- The order of updates is chosen for the application or for an open issue. It is not kept per
  issue or per workspace.
- A tag is added by typing it, with the suggestions of the system. There is no list to choose
  several tags from.
- An issue file that is deleted outside the app is not offered back from its history (the owner's
  decision, not in V1). [The user documentation](../user/other-programs.md#an-issue-file-that-was-deleted)
  says how to copy it back.

Storage core:

- The whole archive is read to count what carries which status, priority, and tag: when Settings
  opens and before every change that rewrites issues. Settings does it twice, once for the counts
  and once for the tags, which takes about seven seconds with 10,000 archived issues
  (left so for V1, on the owner's word). A bulk change prepares every file it rewrites with a flush
  of its own; how long a large bulk change takes was not measured.
- Automatic archiving is evaluated when the window asks for it (spec 8.9).

The migrator:

- It has migrated one real project (2026-12-01), a public one of an organization, and never the
  project of a user or one with a pull request among its items.
- An upload of a private repository is not downloaded: nothing is known that reaches one without
  taking credentials out of `gh`. Its reference stays an address, and the report names it.
- Downloads were run against GitHub once (2026-12-01), on the public uploads of one project. Four
  of 163 were not fetched: GitHub answered 404 for each.
- A file larger than 100 MB is not downloaded, and a failed download is not tried again within a
  run.
- Of the past of an issue only its changes of status are read, and only to give a time of
  completion and to be listed in the report. An issue whose status was renamed since it was set,
  or set with no change on record, has the time of the migration. Against GitHub it was run once,
  as a dry run of one project (2026-12-01).
- A project whose statuses come from another field than `Status` gets no time of completion from
  GitHub.
- It is released as a file that Node.js runs, with the app; there is no installer and no
  standalone executable. Nothing of it was tried by hand on Windows or Linux.
- A run cannot be continued: one that was ended starts again from the beginning.

App shell and release:

- The builds are not signed with a certificate and not notarized (spec Appendix B).
- The icon has no drawing of its own for small sizes.
- Nothing has been built, installed, or started on Linux outside the tests of CI. On Windows the
  owner installed the app and tried it by hand on 2026-12-06, with a small workspace.
- GitHub opens no pull requests for newer versions of the dependencies or of the pinned actions:
  Dependabot's updates are kept for the first pull request after 1.0.0
  ([Open questions](#open-questions), settled on 2026-12-06). Its alerts are on, and 22 of them
  stay open until electron-builder 27 ([above](#the-alerts-of-dependabot-on-2026-12-06)).

## Open questions

For the owner: a sample workspace. On 2026-12-03 the owner proposed that the app can make one in
a temporary folder from a sample corpus, with a number of issues that the user chooses and that
defaults to 100. On 2026-12-05 the owner said it is built in a pull request of its own, after the
one of the owner's list; whether that is before 1.0.0 was not said. Asked on 2026-12-05, the
owner went on to other things, so it is taken as after 1.0.0 until the owner says otherwise.
It is not built and not planned yet. It is new behavior that neither specification has, so its
shape is the owner's to decide before it is built: where the folder is (the system cleans a
temporary folder, and somebody may keep real work in it; the other way is a folder the user
picks), where in the app it is asked for, the largest number, and what the corpus is.

For the owner, from the building of Phase 7 and of M5: the notes of the first release,
[releases/1.0.0.md](../releases/1.0.0.md), which now speak of the migrator too, and the user pages on
installation are written before any build was published. The owner read the notes on 2026-12-05,
after the list of 2026-12-03 was built, and found them ok. The pages on installation were to
be read with the first draft release in hand: the owner installed from the files of the draft on
2026-12-08 and checked the app, and did not say on which system or whether the pages were read
against it. The part on macOS has been tried with a build that
was downloaded; the parts on Windows and Linux have not.

The questions named Q10, Q15, and Q16 below are those of the
[reference project review](notes/2026-11-12-reference-project-review.md#not-covered-by-the-spec-questions-for-the-owner).

Settled:

- Confirmed by the owner on 2026-12-05, as built, in the words "they're fine for now"
  ([ADR 0034](adr/0034-interface-before-the-first-release.md)):
  - The toolbar of the board shows with the Board tab alone, and Archive, Trash, Settings,
    Problems, Refresh, and Close workspace are in the header on every tab (spec 12.1, 12.2). It
    takes the place of the toolbar that stays on the Archive and Trash tabs, which the owner had
    confirmed after Phase 5.
  - The fields of an issue are one column of names beside their controls, with the status first
    (spec 12.5).
  - The title is a field that looks like text and takes as many lines as it needs (spec 12.5).
  - The tags of an issue are in the box in which one is added; there is no list to choose several
    from (spec 12.5).
  - The order of updates is a preference of the application, on this computer, and not of the
    workspace; the other order for one issue lasts while that issue is open (spec 8.5, 12.13).
  - The log entry of a page that failed has the kind of the error and where it was, never its
    message (spec 12.15).
  - The close button of a tab keeps its place while it does not show, which leaves a space at
    the end of a tab that is not selected (spec 12.4).
- The 22 alerts of Dependabot that no version inside the asked ranges takes away stay until
  electron-builder 27 is released, and nothing is forced under electron-builder 26: the owner,
  on 2026-12-06 ([above](#the-alerts-of-dependabot-on-2026-12-06)).
- Dependabot's updates are added in the first pull request after 1.0.0 and not before, so that
  the dependencies stand still until the release is built: the owner, on 2026-12-06, in the
  words "Yes, after 1.0.0". It is a file, `.github/dependabot.yml`, by which GitHub opens pull
  requests for newer versions. What was put to the owner: the actions the workflows pin by their
  commits, monthly; the packages monthly, the development tools in one pull request and the
  production dependencies one by one, with a waiting time for a version that was just
  published. To look at first: whether Dependabot reads the lockfile of the pnpm in use.
- A drag on a board of about two hundred issues is smooth enough: the owner, on 2026-12-03. The
  third step, which would hold only the visible cards of a long column in the page, is not built
  ([note](notes/2026-12-03-smoother-dragging-on-a-large-board.md#what-is-left)). On 2026-12-05
  the owner said to keep it for after 1.0.0, in the shape that was put to them: for long columns
  only, so that a small board stays as it is. A library for it would be a new production
  dependency and needs the owner's word.
- A card that makes room for a dragged one is at its new place at once, without the drag
  library's slide: the owner, on 2026-12-03, with the measurements of both at hand
  ([ADR 0012](adr/0012-drag-and-drop.md), point 5). That day the owner found the large board
  faster but "snappy, not the good kind", in contrast to a smaller one, and whether a small
  board gets the slide back stayed open. On 2026-12-05 the owner said the drag feels good on
  the small board, so nothing is changed there.
- The screen of a page that failed keeps its second way on, to close the workspace
  ([note](notes/2026-12-03-a-failing-page-and-a-try-under-way.md), spec 12.15). It was added
  while building; the owner said on 2026-12-05 that it "sounds ok".
- The editor does not need the content policy relaxed ([ADR 0015](adr/0015-editor-in-a-shadow-tree.md)).
- The recent list names a workspace by its name, its folder, and the folder above it. No full path.
- The dialog for a new issue stays as it is: every field that is switched on, and the description
  box. No separate title-only input.
- Ctrl/Cmd+click and the context menu of a card open its tab; Ctrl/Cmd+Enter saves; closing a tab
  with unsaved text asks also when the side panel shows the same issue (spec 12.3, 12.9, 12.10).
- Confirmed by the owner after Phase 3, as built:
  - Showing another issue in the side panel does not ask. An issue with unsaved text gets a tab,
    opened in the background, with the mark for unsaved text (spec 12.4,
    [ADR 0017](adr/0017-drafts-and-unsaved-text.md)).
  - Cancel in Write mode asks before it discards changed text (spec 8.3).
  - A link is confirmed in a message of the system, and an `https` link that carries a user name is
    refused (spec 14.6, [ADR 0016](adr/0016-external-links-are-confirmed-in-the-main-process.md)).
  - Enter on a focused card opens the side panel; Space alone starts a keyboard drag (spec 12.3).
- The end-to-end tests wait up to 20 seconds for an assertion and two minutes for a test, so that a
  slow disk on a CI machine does not fail them ([testing.md](../dev/testing.md#end-to-end-tests)).
  Confirmed by the owner after the first CI run of Phase 3.
- Confirmed by the owner after Phase 4, as built
  ([ADR 0020](adr/0020-updates-and-restoring-a-revision.md)):
  - Q10: a deleted update keeps `edited_at` beside `deleted_at`, and it cannot be edited until it
    is restored. Deleting a deleted update, and restoring one that is not deleted, change nothing
    (spec 8.5).
  - Restoring a revision replaces the whole updates region with that of the snapshot. Text before
    the description, between the regions, and after the updates stays as it is (spec 9.6).
  - Restore is offered only while no text of the issue is unsaved.
  - A reference to an attachment has to match the file name in case too, on every system
    (spec 8.6).
- Confirmed by the owner after Phase 5, as built
  ([ADR 0022](adr/0022-archive-and-trash-open-points.md)):
  - An archived issue whose status or priority is gone is asked about when it is unarchived, in
    the dialog of a restore, and stays archived until it has a replacement (spec 8.8).
  - Automatic archiving is asked for by the window, after opening and every hour, and has no
    event of its own. An issue is left on the board while a text of it is in Write mode, changed
    or not (spec 8.9).
  - After Archive or Move to trash from the issue view, the panel or the tab stays and shows the
    issue read-only with Unarchive or Restore (spec 12.5).
  - Empty Trash is refused as a whole when one trashed issue cannot be deleted safely (spec 8.11).
  - A file in the trash that cannot be read can be deleted permanently when its name is the
    canonical one, and cannot be restored (spec 8.10).
  - The board's toolbar stays on screen on the Archive and Trash tabs, as on the Problems tab,
    and its Refresh reads their lists again (spec 12.8). Changed on 2026-12-03, and confirmed so
    by the owner on 2026-12-05: Refresh is in the header on every tab, and the toolbar shows with
    the board alone
    ([ADR 0034](adr/0034-interface-before-the-first-release.md)).
  - Move to trash asks nothing. Delete permanently and Empty Trash ask, and name what will be
    lost (spec 12.5, 8.11).
- Confirmed by the owner after Phase 6, as built
  ([ADR 0024](adr/0024-configuration-open-points.md)):
  - Q15: Settings keeps comments, unknown keys, and layout in `config.yaml`. A comment on an option
    that is deleted goes with it, and a file the app cannot change without changing something else
    in it is refused, not reformatted (spec 7.1).
  - Settings is one form with one Save: one save is one version of the configuration. Tags and the
    versions act at once, each after a question. Unsaved settings are asked about like unsaved
    text (spec 12.8, 12.9).
  - Issues of a deleted status go to the top of the column of the replacement, in the order they
    had; a rewritten issue gets a new `updated_at` (spec 7.7).
  - A bulk change stops for a file napkid cannot manage only when the file can be read far enough
    to see that the change concerns it. A file that cannot be read that far is passed by
    (spec 7.7).
  - A version of the configuration is restored only when it has every status and priority that an
    active or archived issue carries, the ones the current configuration lacks included
    (spec 7.8).
  - Renaming a tag to a name that is in use is refused, and the message says to merge (spec 7.6).
  - With a workspace open the theme is in Settings and in the View menu, not in the header
    (spec 12.11).
  - A board filter for a priority or a tag that is not offered any more is dropped.
- Decided by the owner on 2026-12-03, and built that day
  ([note](notes/2026-12-03-a-failing-page-and-a-try-under-way.md)):
  - A page that fails while it is drawn shows a screen that says so and offers to load the window
    again (spec 12.15). It also offers to close the workspace, for a window that fails again at
    once; that second way on is an addition while building and waits for a word.
  - The recovery screen shows that a try is under way ("preferable"), and says when a try changed
    nothing (spec 10.5).
- Confirmed by the owner on 2026-12-03, as built: the decision records 0026 and 0028 to 0033
  ([the list](adr/README.md)), which were all that were still marked Proposed. Named one by one
  when they were confirmed:
  - The log is two files of one megabyte at most, and a release is a draft that a person
    publishes (0026).
  - A request to GitHub is sent four times at most, an answer is limited to 64 MB, and a request
    to 60 seconds (0028).
  - `populateWorkspace` refuses whatever the board would warn about, and what it wrote before a
    failure is the caller's to remove (0029).
  - Finished are the statuses named `Done`, `Completed`, `Complete`, and `Closed`; the color
    table; line endings counted in the Markdown report and listed in the JSON one (0030). Good
    for now: the owner may come back to these.
  - A file of at most 100 MB, one download at a time, no second try, and `attachment.png` for an
    image without a name (0031). Several such images of one issue are `attachment.png`,
    `attachment-2.png`, and so on, each reference to its own file, which a test shows.
  - The changes of status are read only when the statuses come from the field called `Status`,
    and no argument switches the reading off (0032).
  - A release holds the copy of the migrator's file that was built on Linux, and a Node.js newer
    than 24 is not refused (0033).
- A change that waits for a file is tried again from the window (spec 10.4). The owner asked for it
  before Phase 7, on 2026-11-21; see [Outside the phases](#outside-the-phases).

- Decided by the owner on 2026-11-26:
  - No signing certificate for macOS for now, perhaps later. Until then macOS refuses the first
    start of a downloaded build, and the user runs one command in Terminal for each version
    ([user/installation.md](../user/installation.md#macos)).

- Decided by the owner on 2026-11-24, after the report on Phase 7:
  - The version of V1 is 1.0.0. `apps/desktop/package.json` says so since that day.
  - The icon files are in plain Git, not in Git LFS.
  - The maintainer address of the Debian package stays the one built from the GitHub user name,
    for now.
  - The icon gets no drawing of its own for small sizes.
  - A window that is closed in the moment after Ctrl/Cmd+S, while the save is still being
    written, is asked about as unsaved
    ([note](notes/2026-11-21-workspace-removed-under-the-running-app.md#still-open)). Not changed
    in V1; it is among the candidates for a later version (spec section 23).
  - Everything of a release but the draft runs for every pull request, as the `package` job of
    `ci`, and `required` needs it. If it proves too costly it is taken back
    ([ci.md](../dev/ci.md#package)).
  - An app takes back the lock it left in a folder that went away while it was open, and asks
    nothing (spec 10.8). Built on that day.
  - Settings reads the whole archive twice when it opens, about 3.3 seconds for each pass over
    10,000 archived issues on the development machine. Left as it is in V1. One pass for both
    questions, or an index of the archive, is among the candidates for a later version (spec
    section 23).

- Decided by the owner on 2026-11-24, when Phase 7 was planned:
  - The ID of a new status or priority is generated from its name in V1 and cannot be edited
    (spec 12.8). An ID that can be edited is for a later version (spec section 23).
  - An SVG attachment is shown inline if it is certain that no script runs when it is shown;
    until that is shown it stays a link (spec 8.6, Phase 7, milestone 7.6).
  - Q16: an issue file deleted outside the app is not offered back from its last revision. Not
    in V1 (spec 11.5).

Set aside by the owner for now. Each stays as it is until the phase that needs an answer:

- A standalone executable of the migrator: looked at again once the repository is on Node.js 26
  (the owner's word of 2026-12-03). The way Node.js itself offers is marked as in active
  development in 24 and in 26; on 24 it needs a second tool and the built file in another form,
  and an executable holds a whole Node.js for each system and processor.
- Node.js 26, which is the long-term line since 2026-10-28: the repository stays on 24, because
  its Node.js is the one that the pinned Electron brings, and the newest stable Electron on
  2026-12-03, 45, brings 24. The first that brings 26 is 46, which is not stable yet. This is a
  recommendation that the owner did not speak against, not a decision. Node.js 24 is supported
  until 2028-04-30.

- The interface font: the system font stack, no font bundled (review question Q24).
- `tslib` (0BSD) as a transitive production dependency, `skipLibCheck`, and Markdown that no tool
  formats: as described in `dependencies.md`, `development.md`, and
  [ADR 0001](adr/0001-lint-and-format-with-biome.md).
- Spec Appendix B: repository visibility, signing certificates for macOS and Windows, the performance
  targets of section 15, and the behavior changes of A.2 item 13, A.4, and A.5. The builds of Phase 7
  are unsigned, and the user documentation says what that means on each system. The targets were
  measured and hold on the development machine.
