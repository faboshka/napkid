# Reference project review (2026-11-12)

This note reviews an earlier, unfinished implementation of napkid: a Tauri 2 desktop app with a Rust
backend (about 23k lines including tests) and a React/TypeScript frontend (about 6.7k lines). It was
read only; nothing was built or run. It has no authority: `docs/spec.md` decides behavior and on-disk
format, and where the two differ the spec is right. Paths are relative to the reference project root.

## What exists and in what state

"Has tests for" means the tests exist in the tree, not that they were seen passing.

General signals:

- Seven commits in about twelve and a half hours: one scaffold-and-spikes commit, then six milestone
  commits, most of them 30 to 50 minutes apart. The last adds about 5,000 lines (settings, archive,
  trash). Its own decision log says several parts were written by delegated sub-agents.
- No git remote is configured, so the CI workflow has apparently never run. By the project's own
  account all Windows and Linux behavior is unverified: the Windows results table of the rename spike
  is empty, and every manual-test table is empty except one macOS row.
- No TODO or FIXME markers in source. Deferred work is recorded in `docs/decisions.md` (76 entries)
  and `docs/manual-tests.md` (9 checklists) instead.

| Area | What is there | Evidence and state |
|---|---|---|
| Issue format layer: `src-tauri/crates/napkid-core/src/frontmatter/`, `markers/`, `issue/`, `roundtrip.rs` | Hand-written line-level frontmatter patcher; marker parser built on a CommonMark parser; issue reader with three problem levels; pre-write round-trip check | Most mature part. Has a 64-case edit corpus, a 32-case marker corpus, a 62-case issue corpus, property tests, and a fuzz target (docs report 2.9M runs on macOS without a crash). Built for the reference's own format, not the spec's. |
| Persistence: `fs.rs`, `atomic.rs`, `history.rs`, `ids.rs`, `lock.rs`, `open.rs`, `ops/`, `transactions.rs` | Filesystem trait with a fault-injecting double; atomic replace with a Windows retry policy; history log; ID log; OS file lock; recovery on open; commit pipeline; manifests for trash operations | Has fault sweeps over every single-issue operation and a kill-the-process test (8 kills by default; a 500-kill run is defined for a nightly CI job). By its own docs the Windows rename tests have not been run. No symlink checks on issue files were found. |
| Board: `rank.rs`, move and create in `open.rs`, `src/features/board/` | Fractional ranks, move by neighbors, create at top, columns, cards, drag, temporary sort, filters, collapse | Has 8 core tests, rank property tests, 10 unit tests of pure board logic. Dragging was exercised only by a scripted drag in a packaged macOS build. No rebalancing, no quick find. |
| Editing: `src/features/editor/`, `drafts/`, `tabs/` | Side panel, tabs, shared drafts, CodeMirror, preview, metadata, add/edit/delete update, draft backup | Has Vitest tests for drafts, tabs, and the close flow (jsdom with a real CodeMirror). No update restore. Attachments are absent apart from a path resolver and protocol handler (`attachments.rs`, `src-tauri/src/protocol.rs`). |
| History and external edits: `history.rs`, scan in `open.rs`, `src-tauri/src/watcher.rs`, `src/features/history/` | Activity, Versions with a merge view, revision restore, change scan, watcher, refresh on focus | Has 15 + 9 core tests. The watcher glue is untested. |
| Settings, archive, trash: `settings.rs`, `archive.rs`, `trash.rs`, `src/features/settings/`, `archive/`, `trash/` | Config editing with snapshots, option removal only when unused, archive as a flag, automatic archiving, trash, restore, permanent delete | Has 9 + 19 core tests including fault sweeps. Newest and least reviewed code; its screens are untested. No bulk changes, tag rename or merge, Empty Trash, or storage figures. |
| Tauri layer: `src-tauri/src/` | Commands, close guard, menu, watcher, attachment protocol | 8 unit tests. Menu, shortcuts, and close guard were never driven end to end. |
| Frontend overall: `src/` | 52 Vitest cases in 9 files | No end-to-end runner; the "e2e" flows are autorun scripts in `src/spikes/` that work only in a special build. One shadcn component (Button). Dialog, context menu, and tab bar are hand-rolled without focus trapping. `src/dev/mockBackend.ts` fakes the commands for browser viewing and does not imitate persistence. |
| Not started | Attachment import, list, delete; recent workspaces; preferences; theme switching; file logging; packaging and release; user docs; README | - |
| Spike-only code | `src/spikes/`, `src-tauri/src/spike.rs`, `spikes/log-bench/` | Behind a build feature; throwaway. |

## Reusable items

Later work returns to the reference only for the items below. "Adapting" says what must change.
Phase 0 items: R1, R2, R3, R25, R43, R57, R58, R59, R60, R61, R63.

### UI components and styling

| ID | What | Where | Serves | Adapting |
|---|---|---|---|---|
| R1 | Theme token set: shadcn neutral palette in oklch, light and dark values, Tailwind 4 `@theme inline` mapping, base layer | `src/styles/globals.css` | 12.11; Phase 0 | Dark values sit in a `prefers-color-scheme` media query (OS only). Phase 0 kept a media query and has the main process pin the color scheme instead (ADR 0005). Nothing was taken over: the token names are the standard shadcn ones and the values are new. Add tokens for warning, info, and success surfaces and for editor and diff; the reference uses raw amber and blue utility colors and a hard-coded link color, which 12.11 forbids. Check 4.5:1 contrast. |
| R2 | shadcn setup: `components.json` (new-york style, neutral base, CSS variables, Lucide), trimmed Button, `cn` helper | `components.json`, `src/components/ui/button.tsx`, `src/lib/utils.ts` | 4.1; Phase 0 | Regenerate with the shadcn CLI at pinned versions; point aliases at the renderer directory. |
| R3 | Shell and workspace layout: header strip; tab bar with permanent Board tab, issue tabs with an unsaved dot that turns into a close icon on hover, right-aligned Archive, Trash, Settings; board kept mounted but hidden while another tab is active; resizable side panel (pointer capture, arrow keys, 320 px to 70% of window) | `src/app/AppShell.tsx`, `src/app/WorkspaceLayout.tsx` | 12.1, 12.4; Phase 0 (frame only), Phase 3 | Archive, Trash, Settings, Problems become closable tabs; panel width becomes a preference (12.13); state moves to the Zustand UI store. |
| R4 | Welcome screen: open, create (pick folder, then name prefilled from the folder name), lock-held message | `src/features/workspace/WorkspaceHome.tsx` | 12.1, 5.7; Phase 2 | Add the recent list and the non-empty-folder confirmation. |
| R5 | Card and column presentation: ID, title, priority chip (color dot plus tint), due date with overdue color, tags, warning badge; column header with color dot, count, collapse, add; inline title input that stays open | `src/features/board/Card.tsx`, `Column.tsx` | 12.2, 12.3; Phase 2 | Overdue must ignore completed-category statuses. Drop the "no valid status" column (unknown status is a Problem). Tinted chip background needs the contrast rule of 12.11. |
| R6 | Markdown preview styles (normalized heading sizes, tables, code), CodeMirror host and merge-view styles | `.md`, `.cm-host`, `.diff-host` rules in `src/styles/globals.css` | 12.6; Phase 3, 4 | Replace hard-coded colors with tokens; add automatic text direction (12.12). |
| R7 | Promise-based dialog service that non-React code can call; requests queue; Escape picks the cancel action; cancel is focused first | `src/features/dialog/confirm.ts`, `DialogHost.tsx` | 12.9; Phase 3 | Keep the API idea; render with the shadcn alert dialog for focus trap and restore. |
| R8 | Problems banner (dismissible per session) and list grouped by severity with file, line, code, message, copy, rescan | `src/features/board/Problems.tsx` | 11.6; Phase 2 | Add the persistent indicator and the per-entry actions; make it a tab. |

### Interaction details

| ID | What | Where | Serves | Adapting |
|---|---|---|---|---|
| R9 | Drag setup: pointer sensor with 4 px activation distance, keyboard sensor, drag overlay, `touch-action: none` on cards, memoized cards; clicks are ignored for 200 ms after a drag ends, because pointer-up also fires click | `src/features/board/Board.tsx`, `Card.tsx`, `dragGuard.ts` | 12.3, P1; Phase 2 | Re-check under Chromium. |
| R10 | Optimistic drag: the board keeps its own arrangement from drag start until the refreshed data lands, so cards never snap back mid-round-trip; cross-column move happens during drag-over; a drop at the origin sends nothing; on failure a banner explains and the card returns | `src/features/board/Board.tsx` | 8.4; Phase 2 | Use pending operations in the issue store instead of a query cache. Spec disables drag under filters and quick find. |
| R11 | Move intent names the visible neighbor above and below; the core computes the rank | `src/features/board/model.ts` (`neighbours`) | 8.1, 8.4; Phase 2 | Same idea as the spec; conflict rule per 8.1. |
| R12 | Card gestures: click opens the panel; middle click, Ctrl/Cmd+click, or a context menu opens a tab; Enter on a focused card opens the panel (Space starts keyboard drag); middle-button mousedown is cancelled to stop Linux paste and autoscroll | `src/features/board/Card.tsx` | 12.3; Phase 3 | Extra gestures need an owner decision (Q17). |
| R13 | Tab rules with tests: one tab per issue; closing activates the neighbor; middle click on a tab closes it; a tab whose issue vanished shows a placeholder; opening another workspace resets tabs | `src/features/tabs/store.ts`, `tabs.test.tsx` | 12.4, 12.9; Phase 3 | Zustand UI store. |
| R14 | Draft semantics with tests: base text and base version are captured at the first edit and kept until save or discard; typing back to the base clears the draft; the editor is uncontrolled and pushes 250 ms after typing stops and on blur; it pushes only text the store has not seen (fixes a draft resurrected by an unmounting editor right after save); after a save the draft is dropped only if nothing was typed meanwhile; explicit rebase after a conflict | `src/features/drafts/store.ts`, `actions.ts`, `drafts.test.tsx`, `src/features/editor/MarkdownEditor.tsx` | 12.4, 8.1, 11.5; Phase 3 | Drafts live in the issue store; base version is the SHA-256 region hash. |
| R15 | Backup timing: write 2 s after the last change per draft, skip if content is unchanged, delete at once after save or discard, delete on Discard-at-quit | `src/features/drafts/autosave.ts` | 10.7; Phase 3 | Storage location and file names per 10.7. |
| R16 | Close and quit guard that cannot get stuck: closing is intercepted only after the renderer says it is listening; every page load disarms it; if the request cannot be delivered the close proceeds; an error in the unsaved flow keeps the window open; repeated requests are ignored while one is pending. Ctrl/Cmd+W closes the active tab, then the panel | `src-tauri/src/lifecycle.rs`, `src/app/lifecycle.ts`, `handlers.ts`, `lifecycle.test.ts` | 12.9, 12.10; Phase 3 | Electron window `close` and app `before-quit`; with no tab open the shortcut must do nothing (spec), not close the window. |
| R17 | Stale-draft notice before saving ("changed outside") plus a compare view: saved version read-only on the left, the user's version editable on the right, then save | `src/features/editor/IssueView.tsx` (DraftEditor, ConflictResolver), `src/features/history/DiffView.tsx` | 11.5; Phase 3, P7 | Add the reload-current-text choice. |
| R18 | Pre-save lint in the editor for content the core will reject, with the line number | `src/features/editor/lint.ts`, `lint.test.ts` | 6.6 W4; Phase 3 | Re-express with the spec's line-based fence rule; an unclosed HTML comment is not an error under the spec. |
| R19 | Preview safety: no raw HTML, URL allow-list in one function, remote images replaced by a placeholder, links act only on click | `src/features/editor/MarkdownPreview.tsx`, `urls.ts` | 14.4, 14.6; Phase 3 | Only `https` opens, after a confirmation; show alt text and URL for remote images; attachment paths differ. |
| R20 | Date-only handling: never build a Date from `YYYY-MM-DD` (UTC shift); compare as strings; "today" from local parts | `src/features/board/model.ts`, `model.test.ts` | 6.3; Phase 2 | As is. |
| R21 | Sort and filter rules as pure functions with tests: plain code-unit rank comparison, ties by ID, fallback to manual order, OR within a filter and AND between, filters ignored for fields that are off | `src/features/board/model.ts`, `model.test.ts` | 8.4, 12.7; Phase 2 | Missing rank sorts first (spec), sorts are reversible, tag identity is case-sensitive. |
| R22 | Activity wording, hiding bookkeeping fields, muting rank-only revisions | `src/features/history/summary.ts` | 9.4; Phase 4 | Event names per 9.2. |
| R23 | ID from a display name: lowercase, diacritics folded, hyphens, numeric suffix on collision | `src/features/settings/slug.ts` | 7.2; Phase 6 | Limit 32, must start with a letter or digit. |
| R24 | Refresh when the window regains focus, guarded against overlapping runs | `src/features/workspace/liveRefresh.ts` | 11.3; Phase 2 | - |
| R25 | Single typed entry point: a map of operation name to argument and result types, one generic `call`, named wrappers per feature, feature code never calls the transport directly; first round trip is an app-info query; errors become one class carrying a kind, with a separate kind for transport failures | `src/lib/api/invoke.ts`, `index.ts`, `api.test.ts` | 13.1; Phase 0 | Becomes the channel map in contracts plus the preload API; results use the 13.1 envelope and Zod. |

### Sample issue files and fixtures

| ID | What | Where | Serves | Adapting |
|---|---|---|---|---|
| R26 | 32 tricky issue bodies (table below) | `src-tauri/crates/napkid-core/fuzz/seeds/*.md`, byte-identical to `tests/corpus/markers/*.md` | 6.4, 6.5, 18.3; Phase 1 | Inputs usable; expected results must be re-derived (see table). |
| R27 | 62 whole-issue files: ID forms, tag forms, null optionals, unknown keys with comments, encodings, each frontmatter and field fault | `tests/corpus/issues/*.md` | 6.3, 6.8, 18.3; Phase 1 | Expected JSON uses the reference's classes and codes; reclassify into Problem or Warning. |
| R28 | 64 frontmatter edit cases as `input.md` + `edits.txt` + `expected.md` or `expected.err`, in a language-neutral format | `tests/corpus/frontmatter/*/` | 6.3, 6.6 W1 and W2, P2; Phase 1 | Good acceptance set for the YAML spike; expected bytes assume every written scalar is double-quoted. |
| R29 | Token dictionary for generators: marker lines, fences, BOM, CR, HTML openers, list and quote prefixes | `fuzz/parse_issue.dict` | 18.3 property tests; Phase 1 | Turn into fast-check building blocks. |
| R30 | Workspace seeding through the real core API with N issues | `examples/seed_workspace.rs` | 15, 18.2; Phase 2, 7 | Idea only. |

Fuzz seeds against spec section 6. All use the `napkid:` marker prefix and the same six marker names,
frontmatter `id: 42`, a compact layout without blank lines, and update IDs like `u-0123456789abcdef`
(allowed by 6.7). "As is" means input and expected outcome both carry over.

| Seed | Exercises | Reference result | Under the spec | Use |
|---|---|---|---|---|
| 01-canonical | 6.1, 6.4: both regions, edited and deleted update | valid | valid | as is |
| 02-crlf, 03-bom, 04-bom-crlf | 5.5 | valid | valid | as is |
| 05-empty-body | 6.7, blank body | valid, no regions | valid, empty description | as is |
| 06-no-markers | 6.7, scenario N | parser error; reader then loads it as "unstructured" | valid, whole body is the description | new expectation |
| 07-missing-updates | 6.5 missing region | Problem | Problem | as is |
| 08-marker-in-list, 09-marker-in-blockquote | 6.4 marker not in column 1 | valid, text | valid, text | as is |
| 10-marker-in-fence | 6.5, scenario Q | valid | valid | as is |
| 11-duplicate-update-id | 6.7 uniqueness | Problem | implied Problem (Q7) | confirm |
| 12-edited-deleted-updates | 8.5 attributes, tombstone | valid | valid; has a fractional-second `edited_at` (Q9) | confirm |
| 13-unknown-attr | 6.4 unknown attributes | Problem | update attribute is kept; attribute on a description marker is undefined (Q8) | new expectation |
| 14-misnested-update, 24-update-outside-updates | 6.4 nesting and placement | Problem | Problem | as is |
| 15-sections-out-of-order, 25-duplicate-description | 6.4, 6.5 | Problem | Problem | as is |
| 16-headings-in-description | 6.4 headings are not boundaries (includes a fake `## Updates`) | valid | valid | as is |
| 17-extra-sections, 26-text-between-updates | 6.4 text outside regions | valid (26 with a warning) | valid | as is |
| 18-unclosed-fence | 6.5 fence swallows markers | Problem | Problem | as is |
| 19-unclosed-comment | unclosed `<!--` before the end marker | Problem | valid: column-1 markers count | new expectation |
| 20-pasted-end-marker, 30-unbalanced-end, 32-unclosed-sections | 6.5 duplicated or unbalanced | Problem | Problem | as is |
| 21-bad-update-id | 6.7 foreign IDs, malformed `at` | Problem | ID is fine; malformed `at` undefined (Q9) | new expectation |
| 22-unknown-kind-edge | misspelled kind, unknown or missing edge | Problem | undefined: plain text or Problem (Q8) | confirm |
| 23-malformed-marker | no inner spaces, trailing text, two-line comment | Problem | Problem, since only one real marker remains | as is |
| 27-html-block-swallows-marker | raw HTML block directly before the end marker | Problem | valid | new expectation |
| 28-frontmatter-unclosed | 6.3 delimiters | Problem | Problem | as is |
| 29-indented-markers | 6.4 "first column" | valid (up to 3 spaces accepted) | Problem: indented lines are not markers | new expectation |
| 31-no-final-newline | 5.5 | valid | valid; next write is Q6 | as is |

### Test cases to re-express

| ID | What | Where | Serves | Adapting |
|---|---|---|---|---|
| R31 | Table of 49 content endings followed by a marker (no final newline, CRLF, lone CR, fence closed by a longer fence, fence containing a marker, indented marker) | `tests/spacing_rule.rs` | 6.5, 6.6 W4; Phase 1 | Most HTML-block rows are moot under line-based rules; keep the rest. |
| R32 | Write checks: bytes outside the edited region are identical; mismatch between intent and re-parse is refused; a refused save performs zero filesystem operations | `tests/roundtrip.rs`, `prop_roundtrip.rs` | 6.6 W2, W3; Phase 1 | - |
| R33 | Durable write under faults: fail each step once; crash from each step on; target is old or new, never mixed; no stray temp file unless reported; retry then succeed; give up after budget; no retry for other errors | `tests/atomic_replace.rs` | 10.1, 10.3, P3; Phase 1 | Fault-plan adapter. |
| R34 | Windows: replace a file while another handle holds it in four sharing modes; released after 300 ms must succeed; held past the budget must fail cleanly | `tests/windows_rename.rs` | 10.1, P3; Phase 1 | Never ran. Needs a helper that opens a file with chosen share flags. |
| R35 | Crash-point sweep of every single-issue operation, then reopen; random process kill during a save loop | `tests/recovery.rs`, `tests/crash.rs` | 18.3, scenarios M, F, O; Phase 1, 5 | - |
| R36 | Operation tests: unchanged save writes nothing; unrelated external edit to another key survives a field change; CRLF and BOM style kept; empty tag list removes the key; lifecycle fields follow status | `tests/ops.rs`, `tests/issue_reader.rs` | 8.1, scenario A; Phase 1 | - |
| R37 | Board and rank: new issue on top, drop between, ends, in-place drop writes nothing, stale neighbor conflicts; `between(a, b)` strictly between; long insertion runs stay ordered | `tests/board.rs`, tests in `src/rank.rs` | 8.4, P10; Phase 2 | - |
| R38 | External change detection: own writes ignored; create and delete; half-written file read again; same-size edit with restored mtime | `tests/external.rs` | 11; scenarios A, B; Phase 2, 3 | - |
| R39 | History: tampered snapshot detected; fault at every step of an append | `tests/history.rs`, `history_props.rs` | 9.2; Phase 1, 4 | Log-format specifics do not apply. |
| R40 | Trash: stale version refused; existing target refused; tampered journal paths not followed; delete not completed over a changed file; fault sweeps | `tests/trash.rs` | 8.10, 8.11, 10.4; Phase 5 | - |
| R41 | Config and archive: stale version refused; snapshot pruning; issues revalidated after a config change; automatic archiving skips drafts and honors the switch | `tests/settings.rs` | 7, 8.9; Phase 5, 6 | - |
| R42 | Frontend tests: tab, draft, and close-flow cases | `tabs.test.tsx`, `drafts.test.tsx`, `lifecycle.test.ts` under `src/` | 18.2 component; Phase 3 | Fake IPC API instead of Tauri mocks. |
| R43 | Self-check run inside a packaged build, started by an environment variable, printing one JSON report and exiting: editor styled, remote image, fetch, and eval each blocked with a policy-violation event, enforced policy text captured, traversal through the attachment protocol refused | `src/spikes/csp/CspSpike.tsx`, `src/spikes/report.ts` | 14.2, 18.6, packaged smoke; Phase 0, 7 | Express as Playwright assertions. |

### Edge cases and behaviors to carry over

| ID | What | Where | Serves | Adapting |
|---|---|---|---|---|
| R44 | Windows rename over a busy file: retry only for access-denied, sharing-violation, lock-violation (codes 5, 32, 33); 5 attempts, 50/100/200/400 ms; on giving up remove the staged file and report "file busy", input kept | `atomic.rs`, `docs/spikes/03-windows-rename.md` | 10.1, 10.6; Phase 1 | Node reports these as error names, expected EPERM and EBUSY; confirm in P3. |
| R45 | After a successful rename a failed directory flush is success with a warning; a staged file that cannot be removed is named in the error | `atomic.rs` | 10.3; Phase 1 | - |
| R46 | Defensive scalar reading: `id` given as hex, octal, signed, zero-padded, or quoted; tags and titles that YAML types as null, number, or boolean; unquoted dates | `issue/read.rs`, `ids.rs`, corpus issues 05 to 18 | 6.3; Phase 1 | See Q2 to Q4. |
| R47 | YAML shapes where an in-place edit can damage neighbors: anchor, alias, or tag on the edited value; merge keys; duplicate keys; document markers and directives inside the block; tab indentation; a block scalar absorbing an indented comment after the key below it is removed; flow lists with comments; zero-indent lists; quoted keys | `frontmatter/line.rs`, `docs/spikes/01-frontmatter-patcher.md` | 6.3, P2; Phase 1 | Feed to the YAML spike. |
| R48 | Writing strings: reject line breaks in one-line fields; escape control characters, U+0085, U+2028, U+2029, U+FEFF, U+FFFE, U+FFFF; keep other non-ASCII raw | `frontmatter/render.rs` | 6.3; Phase 1 | - |
| R49 | Encoding cases: UTF-16 or UTF-32 BOM, doubled BOM, mixed line endings, lone CR, delimiter line with trailing spaces, body without final newline | `issue/read.rs`, corpus issues 28, 29, 46, 47, 49 | 5.5; Phase 1 | Q5, Q6. |
| R50 | Marker hazards in user content: unclosed fence swallowing later markers, pasted end marker, content not ending in a newline, near-miss marker lines | `markers/layout.rs`, `markers/grammar.rs` | 6.4 to 6.6; Phase 1 | - |
| R51 | Change detection: hash a file whose mtime is within 2 s of the previous scan (coarse FAT and exFAT clocks); re-read once after 150 ms when a file fails to parse right after an event; treat watcher events only as a trigger for a scan; ignore the app's own staging files | `open.rs` (`scan_changes`), `src-tauri/src/watcher.rs` | 11.2 to 11.4, P4; Phase 2 | - |
| R52 | Workspace creation writes `config.yaml` last as the commit point; a retry after a crash completes it and never moves `next_id` back | `workspace.rs` | 5.7; Phase 1 | Q14. |
| R53 | ID safety: the allocation is made durable before the issue file exists, so a crash burns an ID instead of reusing one; files created by other tools advance the counter when first seen | `ids.rs`, `open.rs` | 5.4, INV-8; Phase 1 | Q1. |
| R54 | Permanent delete carries the version of the trashed file the user saw and refuses when an active file with the same ID exists | `trash.rs` | 8.11, INV-1; Phase 5 | - |
| R55 | Interrupted-move scenarios: file in old place, new place, both, neither, or changed since; tampered journal | `transactions.rs`, `tests/trash.rs` | 10.4, 10.5; Phase 5 | Use as cases for the redo journal; outcomes follow 10.4. |
| R56 | Attachment serving: percent-decode first; reject `..`, `.`, empty segments, absolute paths, drive letters, backslashes; resolve and require containment; inline only png, jpeg, gif, webp; everything else, including SVG, as opaque bytes; sniffing off | `attachments.rs`, `src-tauri/src/protocol.rs` | 14.4, P8; Phase 4 | Q20. |
| R57 | Content-policy findings: CodeMirror injects a style element at runtime and the component kit sets style attributes, so styles need an inline allowance while scripts stay strict; a nonce added to the style directive silently disables that allowance; such breakage shows only in a packaged build; development needs a looser policy for hot reload | `docs/spikes/05-csp-packaged.md`, `src-tauri/tauri.conf.json` | 14.2; Phase 0, 3 | Electron sets the policy itself; verify packaged. |
| R58 | Menu and window notes: Quit must go through the guard, not the default role; Edit roles are needed on macOS for clipboard shortcuts in the web view; restore window size and position but never a hidden state; second launch focuses the first window | `src-tauri/src/menu.rs`, `main.rs` | 12.13, 10.8; Phase 0 (menu skeleton), 3 | - |
| R59 | CI shape: read-only token, cancel superseded runs, actions pinned to commit hashes with the version in a comment, three-OS matrix without fail-fast, frozen lockfile, "generated file is current" check, long crash test on a schedule | `.github/workflows/ci.yml` | 19.3; Phase 0 | Jobs per 19.3; Node 24 was used. |
| R60 | Repository hygiene: fixtures marked `-text` so CRLF and BOM bytes survive checkout; ignore list of `node_modules/`, `dist/`, `*.log`, `.DS_Store`, `.idea/` | `.gitattributes`, `.gitignore` | 19.1; Phase 0 | The spec forces LF globally; fixture directories need the exemption from day one. |
| R61 | Dependency hygiene: script that checks production package licenses against an allow-list with named exceptions; choosing versions older than pnpm's minimum release age instead of adding exclusions | `scripts/check-js-licenses.js`, `docs/decisions.md` (D-003) | 17, 19.3 audit; Phase 0 | Allow-list per section 17. |
| R62 | Drag library evidence: stable dnd-kit packages (`@dnd-kit/core` 6.3, `@dnd-kit/sortable` 10.0) held 60 fps with 500 cards in one column without virtualization and degraded at 2,000; a scripted pointer drag plus frame meter gives repeatable numbers | `docs/spikes/04-dnd-kit-board.md`, `src/spikes/board/scriptedDrag.ts`, `frameMeter.ts` | P1, 15; Phase 2 | Measured on WKWebView only; repeat on Chromium. |
| R63 | Strict TypeScript in practice: `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` were on; optional props are declared `name?: T \| undefined` | `tsconfig.json`, `src/features/editor/MarkdownEditor.tsx` | 4.6; Phase 0 | Input for the optional-field ADR. |

## Differences from the spec

The spec is right in every row.

### On-disk format

| Aspect | Reference | Spec |
|---|---|---|
| `.napkid/` contents | `config.yaml`, `state.json`, `ids.log`, `workspace.lock`, `attachments/`, `history/`, `config-history/`, `trash/`, `transactions/`, `migrations/`; all directories created up front | `config.yaml`, `state.json`, `lock`, `.gitignore`, `history/`, `config-history/`, `archive/`, `trash/`, `recovery/drafts/`, `recovery/transactions/`; created when needed (5.1) |
| `.napkid/.gitignore` | Not written | Written at creation (5.6) |
| `state.json` | `{"schema_version": 1, "next_id": N}`; unknown fields rejected | `{"format": 1, "workspace_id": "...", "next_id": N}` (5.4) |
| Workspace ID | Required key `workspace_id` in `config.yaml` | In `state.json` |
| ID record | Extra `ids.log` with `alloc N <time>` and `delete N <time>` lines | None; known limitation in 5.4 |
| Lock | `workspace.lock` held with an OS file lock; content is a diagnostic text line | `lock` created exclusively; instance ID, host, PID, version, time; refreshed; takeover rules (10.8) |
| Root files | Only `^[0-9]{6,}\.md$` without extra zeros is an issue; other `.md` files are listed as notes | Candidates are `^[0-9]+\.md$`; non-canonical digit names are Problems; everything else is ignored silently (5.2) |
| New-file key order | id, title, status, priority, rank, due_date, tags, created_at, updated_at, lifecycle | id, title, status, rank, priority, due_date, tags, created_at, updated_at (6.1) |
| Quoting | Every scalar except `id` double-quoted, including status, priority, and each tag | Only strings that could be misread (6.3); status, priority, tags plain in 6.1 |
| Lifecycle keys | `completed_at`, `archive_clock_since`, `archived_at` | `completed_at`, `archived_at`, `unarchived_at`, `trashed_at`, `restored_at` (6.2) |
| Timestamps | Fractional seconds accepted on read | Second precision (6.3) |
| Body layout written | No blank lines between frontmatter, headings, markers, content | 6.1 shows blank lines around headings, markers, and content |
| Marker recognition | A one-line top-level HTML block per CommonMark: up to 3 leading spaces allowed; not a marker inside a list, quote, code, an unclosed comment, or directly after a raw HTML block | A whole line starting in column 1, outside fenced code, with line-based fence tracking (6.4, 6.5) |
| Marker attributes | Values limited to `[A-Za-z0-9:._-]*`; any unknown kind, edge, or attribute is an error | Double-quoted values; unknown attributes on update markers preserved (6.4) |
| Update ID | `u-` plus 16 lowercase base-32 characters; other shapes invalid | UUID written by the app; any unique quote-free string accepted (6.7, 8.5) |
| Update heading | Stored as part of the update content, regenerated on each write of that update | Recognized by pattern, not part of the content (6.4) |
| Body without markers | Loads as "unstructured": metadata editable, description read-only | Whole body is the description; wrapped on first change (6.7) |
| Hash | BLAKE3 as `blake3:<hex>` | SHA-256 as `sha256:<hex>`; region hash over LF-normalized text (8.1, 9.2) |
| History files | `history/<id>/log.jsonl` (append-only lines of kind `revision` or `abort`) plus `snap/<hash>.snap`, content-addressed | `history/<id>/<revision>.md` and `<revision>.json` (9.1) |
| Revision metadata | revision, timestamp, source `app`, `external`, or `restore`, prev_hash, new_hash, snapshot, changes | meta_version, revision, timestamp, source `application`, `external`, `automatic`, or `migration`, events, content_hash (9.2) |
| Event names | `created`, `external_edit`, `restored`; rank and lifecycle changes as `field_changed`; no archive events | `issue_created`, `external_change`, `revision_restored`, `rank_changed`, `archived`, `unarchived`, `update_restored`, and the rest of 9.2 |
| Commit order | Revision appended first, then the file replaced; a revision that never applied is later marked aborted | Redo journal with a commit point; newest revision always equals the file (10.4, INV-6) |
| Config snapshots | `NNNNNN.yaml` only; time taken from the file's mtime | `NNNNNN.yaml` plus `NNNNNN.json` with timestamp, source, hash (7.8) |
| `config.yaml` writing | Re-rendered from the model in block style with every string quoted; comments in known sections dropped; unknown nested keys make the save fail | Unknown keys preserved (7.1); INV-2 |
| Option IDs | `[a-z0-9_-]`, up to 64 characters | `^[a-z0-9][a-z0-9-]{0,31}$` (7.2) |
| Archive | A flag: `archived_at` is set and the file stays in the root | File and attachment directory move to `.napkid/archive/` (8.7) |
| Trash | File renamed into `.napkid/trash/` with unchanged bytes; attachments stay | `trashed_at` set; attachments move to `.napkid/trash/attachments/<id>/` (8.7) |
| Attachments | `.napkid/attachments/<id>/`; links start with `.napkid/attachments/` | `attachments/<id>/` beside the issue file; links start with `attachments/` (8.6) |
| Transactions | One manifest `transactions/<txid>.json` for trash, restore, delete only; single-file saves have none | Journal and staging under `recovery/transactions/` for every mutation (10.4) |
| Staging files | `.napkid-tmp-...` next to the target, so issue saves stage in the workspace root | Under `.napkid/recovery/` (10.3) |
| Draft backups | In the OS app-data directory, keyed by workspace ID: `issue_42_description.json` with key, content, base version, time | In `.napkid/recovery/drafts/`: `000042-description.json` and the fields of 10.7 |

### Behavior

| Topic | Reference | Spec |
|---|---|---|
| Problem classes | Missing or blank title and missing or unknown status still load (extra board column); mixed line endings block the file | Missing or invalid title or status and unknown status are Problems (6.8) |
| Missing rank | Sorts last; no rebalancing, the move is refused when no key fits | Sorts first; column rebalanced in one transaction (6.7, 8.4) |
| `updated_at` | Set on every save, including reorders | Not touched by rank-only changes (8.4) |
| External change capture | Recorded as a revision when detected (on open and on scan), also for invalid files | Recorded only when the app is about to write (9.3, INV-3) |
| Blocked writes | Workspace opens with writes blocked when a transaction is stuck | No read-only mode; recovery screen (5.8, 10.5) |
| Drag under filters | Allowed | Disabled under filter, sort, and quick find (8.4) |
| Option removal | Only when unused, counting trashed issues; category change affects future moves only | Bulk change with replacement; trash never consulted (7.7) |
| Tags | Duplicates dropped case-insensitively; no rename or merge | Case-sensitive identity; rename and merge (7.6) |
| Revision restore | Keeps current status and rank; keeps current priority when the old one is gone | Restores status too; user replaces missing status or priority (9.6) |
| Restore from trash | Plain move back, refused only when the ID already exists in the root; an archived issue returns to the archive; no check against the configuration | Validated; returns active; replacement dialogs (8.10) |
| Archive clock | Separate `archive_clock_since` field | `max(completed_at, unarchived_at, restored_at)` (8.9) |
| Unsaved draft on trash | Warns, then discards | Save, Discard, Cancel (12.9) |
| Field conflicts | Hash per frontmatter key | The value the user saw (8.1) |
| Links | `http`, `https`, `mailto` open on click | Only `https`, after confirmation (14.6) |
| Theme | Follows the OS only | Light, Dark, System (12.11) |
| Shortcut Ctrl/Cmd+W without tabs | Closes the window | Does nothing to the Board (12.10) |
| Absolute paths | Renderer receives the workspace root path | Renderer gets no absolute paths (14.4) |
| Symbolic links | Checked only for attachment requests | Problem at any managed path (5.2, INV-10) |

### Architecture and stack

| Topic | Reference | Spec |
|---|---|---|
| Runtime | Tauri 2 on the system web view | Electron |
| Core | Rust crate | TypeScript `packages/core` |
| Contracts | Types generated from Rust, hand-written wrappers, no runtime validation in the renderer | Zod schemas in `packages/contracts`, validated in main |
| Errors | Rejected call with `{kind, message}`; 11 lowercase kinds | Result envelope; codes of 13.4 |
| Events | One coarse `workspace:changed {changed, added, removed}` plus menu and close events | Per-resource events with versions (13.3) |
| Frontend state | Query cache for backend data, two hand-written external stores (tabs, drafts), component state for filters and sort | Zustand, two stores, no query cache (12.14) |
| Markdown structure | CommonMark parser in the core | Line rules of 6.4 and 6.5 |
| YAML edits | Own line patcher; typed reads through a YAML library | `yaml` Document API (P2) |
| Lint and format | ESLint with typed rules; TypeScript 6 | Biome; TypeScript 7 |
| Tests | Vitest, Testing Library, jsdom; no e2e runner | Adds fast-check and Playwright |
| Repository | Single package plus a Cargo workspace | pnpm workspace with three packages |

## Not covered by the spec: questions for the owner

Q1. ID record. The reference keeps a second, append-only record of every allocated and permanently
deleted ID, so losing `state.json` cannot lead to reuse. The spec accepts that risk as a known
limitation (5.4). Keep the limitation, or add a small record?

Q2. Forms of `id`. A YAML 1.2 parser reads `0x2A`, `0o52`, `+42`, and `000042` as integers. The
reference accepts only plain digits (leading zeros allowed) and also accepts a quoted `"42"`. The spec
says integer, with floats and strings invalid (6.3). Must `id` be plain decimal digits?

Q3. Values that YAML types as non-strings. The reference reads text fields from their source text,
so a tag written `null` or `1.0` stays that text. Under 6.8 these would be an invalid tags value
(Warning) or an invalid title type (Problem). Accept the source text instead?

Q4. `tags: feature` (a scalar, not a list). The reference reads one tag. Warning under 6.8, or accept?

Q5. Mixed line endings or a lone CR in one file. The reference blocks the file and planned a
"normalize" action. Spec 5.5 covers only pure LF or pure CRLF. Problem, or edit using the dominant
style?

Q6. A file without a final newline. 5.5 says app-written files end with one newline; W2 says nothing
else moves. On the next change, add the newline or leave the ending alone?

Q7. Duplicate update IDs in one file. 6.7 requires uniqueness; 6.8 does not list the case. Problem?

Q8. Near-miss marker lines: a misspelled kind (`napkid:descripton:start`), unknown edge, missing
spaces, trailing text, or an attribute on a description marker. The reference treats anything in the
`napkid:` namespace that is not an exact marker as an error, so a typo cannot silently turn a marker
into text. Under the spec such lines are plain text. Keep that, flag them, or make them Problems?
The same definition decides which lines W4 rejects in saved content.

Q9. Timestamps in markers and frontmatter. Is a fractional-second value accepted on read? Is a
malformed `at` on an update a Problem or a Warning?

Q10. Deleting an edited update: the reference keeps `edited_at` beside `deleted_at`, refuses to edit a
deleted update, and treats a second delete as a no-op. The 8.5 example shows only `deleted_at`. Same?

Q11. Explanatory notes. Next to a marker error the reference adds notes such as "marker text on line
16 is inside the code block opened on line 12", and warns about text between update blocks. Wanted in
the Problems view (11.6)?

Q12. Fence tracking is line-based in 6.5, while the preview renders CommonMark. They disagree when a
fence is opened inside a list item (indented two or three spaces) and never closed: the spec sees an
open fence up to the end of the file. Accept that such a file is a Problem although the preview looks
fine?

Q13. Snapshot extension. Revisions are `.md` files (9.1). The reference used a non-Markdown extension
so editor and grep searches over the workspace do not surface stale copies. Keep `.md`?

Q14. Half-created workspace. A crash during creation can leave `.napkid/` without `config.yaml`. By
5.7 such a directory is opened, not re-created, and by 5.8 it cannot open. The reference lets Create
finish it. Allow that?

Q15. `config.yaml` formatting. INV-2 says YAML comments survive edits; the 7.1 example uses flow-style
option lists. Must Settings preserve comments and layout in `config.yaml` as it does in frontmatter,
or may it rewrite known sections?

Q16. Issue file deleted externally. The reference lists it in Problems as missing and planned a
"restore last revision" action, since history remains. Spec 11.5 only removes it from the index. Add
a way to see and recover such issues?

Q17. Card gestures beyond 12.3: Ctrl/Cmd+click and a context menu to open a tab (trackpads have no
middle button), Enter on a focused card. Add?

Q18. Ctrl/Cmd+Enter saves the text being edited in the reference. Add to 12.10?

Q19. Closing a tab with unsaved text while the side panel shows the same issue: the reference does not
ask, because the draft stays reachable. Is that right under 12.9?

Q20. SVG attachments. The reference never shows SVG inline because it can carry script. 14.4 says only
images are shown inline. Does SVG count as an image?

Q21. Trashing a Problem file. The reference allows it, since a move keeps the bytes. The spec makes
Problems read-only and sets `trashed_at` on trash. Offer "Move to trash" in the Problems view?

Q22. Settings aids: usage counts per status and priority, and a preview of which issues a new
`after_days` value would archive. Wanted?

Q23. Issue creation form. The reference creates from a title-only inline input that stays open for
the next title. With required fields (8.2) a fuller form is needed. Inline input when nothing else is
required?

Q24. UI font. The reference bundles Inter Variable (OFL-1.1, about 224 KB for all subsets). The spec
names no font, and OFL is outside the default license list (17). System font stack, or bundle one?
This is a Phase 0 choice.

## Not worth reusing

- Generated type bindings and their drift check (`src/lib/api/bindings/`): the spec defines contracts
  in TypeScript with Zod.
- Tauri plumbing: capability and permission files, `build.rs`, plugin wiring, `tauri.conf.json`, the
  custom-scheme registration, the web-view installer settings, and the policy-rewriting workaround.
- The query-caching layer (`src/app/queryClient.ts`, `src/features/workspace/queries.ts`): excluded by
  12.14.
- The Rust code as code. Its line patcher, CommonMark-based parser, history log with abort lines, ID
  log, per-operation manifests, and OS lock implement a different format and commit model. Only the
  cases and behaviors listed above carry over.
- Expected-output files of the three corpora: their diagnostic codes and classes are the reference's.
- Cargo tooling: `deny.toml`, `about.toml`, `about.hbs`, `THIRD_PARTY_NOTICES`, toolchain pins.
- Spike screens and autorun scripts (`src/spikes/`, `src-tauri/src/spike.rs`) and the log benchmark.
- The ESLint configuration: the spec uses Biome.
- Hand-rolled dialog markup, context menu, and native `select` controls: the spec wants accessible
  components from the UI kit (12.12).
- Its measurements as targets: taken on one macOS machine in another web view.
- Its older spec, amendments, and decision log as a source of requirements.
