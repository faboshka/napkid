# Progress

The state of the work, phase by phase. Updated whenever work stops. The phases and their acceptance
criteria are defined in [spec section 21](spec.md#21-development-phases).

## Phase checklist

| Phase | Topic | State |
|---|---|---|
| 0 | Foundation | Built and verified on macOS; merged. |
| 1 | Storage core (no UI) | Done. Merged; every job green on Windows, macOS, and Linux. |
| 2 | Board | Done. Merged; every job green on Windows, macOS, and Linux. |
| 3 | Editing and navigation | Done. Merged; every job green on Windows, macOS, and Linux. |
| 4 | Updates, attachments, history | Done. Merged; every job green on Windows, macOS, and Linux. |
| 5 | Archive and trash | Done. Merged; every job green on Windows, macOS, and Linux. |
| 6 | Configuration | Built and verified on macOS. On the branch `add-configuration`, in a pull request. There the `e2e` job on Windows failed once, in the cleanup after one test, for a reason in the test fixtures (see [Outside the phases](#outside-the-phases)); what the other jobs showed is not recorded yet. |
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

Not run: nothing of this phase is committed or pushed.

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

## Outside the phases

| Change | State |
|---|---|
| One required check for the `ci` workflow ([ci.md](ci.md#the-required-check)) | Merged. Its script was run locally against sample results: it passes only when every needed job passed. |
| The packaged smoke test knows the groups of the preload API | Fixed in Phase 3. It still expected the single group of Phase 0 and had been failing since Phase 2 without being run. It passes on macOS, with the groups of Phases 4 to 6 added. |
| Try again for a change that waits for a file (spec 10.4) | Built on 2026-11-21 on the owner's word, after Phase 6 and before Phase 7 ([note](notes/2026-11-21-try-again-for-a-waiting-change.md)). Verified on macOS, and committed with Phase 6; what CI showed is not recorded yet. |
| A shortcut pressed on the button of a card was lost ([note](notes/2026-11-21-shortcut-lost-on-the-button-of-a-card.md)) | Fixed on 2026-11-21, on the branch of Phase 6, after its commit. Found through the `e2e` job on macOS, which failed twice on pushes to `main`, one of them the push of Phase 4, at the same step of `issue.spec.ts`, while the pull requests were green. The fault is shown and fixed; that it is what failed in CI was not reproduced locally and is to be confirmed on `main`. Not committed; CI has not run. |
| The end-to-end fixtures removed the workspace under the running app ([note](notes/2026-11-21-workspace-removed-under-the-running-app.md)) | Fixed on 2026-11-21, in the fixtures and two tests; the app is unchanged. Found through the `e2e` job on Windows on the pull request of Phase 6: the steps of one test passed, and the cleanup after it ran until the test was out of time. The cause was replayed on macOS; that it is what happened on Windows is to be confirmed by the pull request. Not committed. |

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

Still to do on GitHub, unless it is done: in the branch rule for `main`, require the status check
`required` and take the single jobs off the list.

Still open from Phase 0: the `package` workflow, started by hand. It runs the packaged smoke test on
all three systems and has never been run.

## Not built yet

Nothing is stubbed: what exists is complete for what it claims to do.

Board and workspaces:

- A card has no Archive or Move to trash in its context menu. Both are in the menu of the issue view.
- The history of an archived or trashed issue cannot be looked at, and Reveal in file manager and
  Copy file path are not offered for one. The read-only view says how many revisions there are.
- The Archive and Trash lists are read in full each time their tab is shown. They have no search,
  no filter, and no paging, and nothing was measured with a large archive (Phase 7).
- A relative link that is not an attachment of the issue, such as a link to another issue file, is
  not opened (spec 8.6).
- The compare view of a conflict shows the two versions side by side as text. It does not use the
  difference view of the history.
- The attachment folder is not watched: a file that another program adds or removes shows when the
  issue is read again or the workspace is refreshed. There is no progress display while a large file
  is attached.
- The Problems view has Retry and Choose status. Open in editor and Reveal in file manager, and the
  complete recovery screen with the affected paths, are Phase 7. The dialog for an interrupted change
  offers Try again and setting the change aside.
- Settings: the order of statuses and priorities is changed with buttons, not by dragging. A new
  option starts gray. Two versions of the configuration cannot be compared; a version is shown as
  its text. A tag rename or merge cannot be taken back other than by renaming again.
- Window size and position and the width of the side panel are not remembered, and there is no log
  file (spec 12.13).
- Auto-scroll during a drag in a long column and a board with several hundred cards were not
  measured (Phase 7).

Storage core:

- The whole archive is read to count what carries which status, priority, and tag: when Settings
  opens and before every change that rewrites issues. A bulk change prepares every file it rewrites
  with a flush of its own. Nothing was measured with a large workspace (Phase 7).
- Automatic archiving is evaluated when the window asks for it (spec 8.9).

App shell:

- Help menu (About, log folder, releases page): with the features behind it (spec 12.13).
- No application icon; builds carry the default Electron icon.
- Third-party license notices for the bundled packages are not generated yet (Phase 7).

## Open questions

For the owner: none at the moment.

The questions named Q10, Q15, and Q16 below are those of the
[reference project review](notes/2026-11-12-reference-project-review.md#not-covered-by-the-spec-questions-for-the-owner).
Q15 is the first of the open questions above.

Settled:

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
  slow disk on a CI machine does not fail them ([testing.md](testing.md#end-to-end-tests)).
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
    and its Refresh reads their lists again (spec 12.8).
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
- A change that waits for a file is tried again from the window (spec 10.4). The owner asked for it
  before Phase 7, on 2026-11-21; see [Outside the phases](#outside-the-phases).

Set aside by the owner for now. Each stays as it is until the phase that needs an answer:

- The ID of a new status or priority is made from its name and cannot be edited (spec 12.8,
  [ADR 0024](adr/0024-configuration-open-points.md)). The owner accepted this on 2026-11-21 and may
  come back to it. No phase needs the answer; ask again when Phase 7 is planned at the latest.

- An SVG attachment is not shown inline, because it can carry script. It is a link like other files
  (spec 8.6, [ADR 0018](adr/0018-attachments-protocol-and-import.md)). The owner accepted this for
  now, on 2026-11-21, and wants to come back to it. No phase needs the answer; ask again when
  Phase 7 is planned at the latest.
- Q16: an issue file deleted outside the app leaves the board (spec 11.5), and its history stays on
  disk. The app does not offer to bring it back from its last revision. The owner said no for now,
  on 2026-11-21, and wants to come back to it. Ask again when Phase 7 is planned at the latest:
  that phase gives the Problems view its actions.

- The maintainer contact of the Debian package: `electron-builder.yml` carries a placeholder address
  built from the GitHub user name. Needed before a Linux package is published (Phase 7).
- The interface font: the system font stack, no font bundled (review question Q24).
- `tslib` (0BSD) as a transitive production dependency, `skipLibCheck`, and Markdown that no tool
  formats: as described in `dependencies.md`, `development.md`, and
  [ADR 0001](adr/0001-lint-and-format-with-biome.md).
- Spec Appendix B: repository visibility, signing certificates for macOS and Windows, the performance
  targets of section 15, and the behavior changes of A.2 item 13, A.4, and A.5. Signing and the
  targets matter in Phase 7.
