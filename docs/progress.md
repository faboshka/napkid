# Progress

The state of the work, phase by phase. Updated whenever work stops. The phases and their acceptance
criteria are defined in [spec section 21](spec.md#21-development-phases).

## Phase checklist

| Phase | Topic | State |
|---|---|---|
| 0 | Foundation | Built and verified on macOS. Windows and Linux unverified until the workflows have run. |
| 1 | Storage core (no UI) | Not started |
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
| CI passes on a pull request, with test and end-to-end jobs green on three OS | Not verified: the workflows run only after a push. |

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

## Not built yet

Nothing is stubbed: what exists is complete for what it claims to do. These belong to Phase 0's
surroundings and are deliberately not built yet:

- The application menu has only Quit, the Edit roles, and View > Theme. Workspace commands, Refresh,
  and Help (About, log folder, releases page) arrive with the features behind them (spec 12.13).
- The theme switcher sits in the header of the shell. It moves to Settings when Settings exists
  (Phase 6).
- The welcome screen is a placeholder: name, tagline, version. Create, open, and the recent list are
  Phase 2.
- No log file yet (spec 12.13). Internal errors of the main process go to its standard error stream.
- Window size and position are not remembered (spec 12.13).
- No single-instance lock (spec 10.8).
- The preferences write does not retry a rename that fails while another program holds the file, which
  can happen on Windows. The failure is reported and nothing is lost. It will use the core's durable
  write once that exists (Phase 1).
- `packages/core` is not imported by the app yet; it is used from Phase 2.
- Coverage is measured but no threshold is enforced (core and contracts from Phase 1, renderer from
  Phase 3).
- No application icon; builds carry the default Electron icon.
- Third-party license notices for the bundled packages are not generated yet (Phase 7).

## Open questions

For the owner. None blocks Phase 1.

1. The 24 questions in the [reference project review](notes/2026-11-12-reference-project-review.md#not-covered-by-the-spec-questions-for-the-owner).
   Q1 to Q16 concern the on-disk format and the storage core and are best answered before or early
   in Phase 1.
2. The Debian package needs a maintainer contact. `electron-builder.yml` carries a placeholder
   address built from the GitHub user name. What should it be?
3. The interface uses the system font stack; no font is bundled (review question Q24).
4. `tslib` (0BSD) is a transitive production dependency and is noted in `dependencies.md` as
   acceptable. Confirm.
5. `skipLibCheck` is on, for the reason in `development.md`. Confirm.
6. Markdown is not formatted by a tool ([ADR 0001](adr/0001-lint-and-format-with-biome.md)). Confirm.
7. From spec Appendix B: repository visibility (it decides whether runner minutes cost anything);
   signing certificates for macOS and Windows; the performance targets of section 15; the behavior
   changes of A.2 item 13, A.4, and A.5 that were not discussed yet.

## Next: Phase 1 - Storage core

- Filesystem abstraction with the production adapter and the fault-plan adapter; durable single-file
  write; spikes P3 (durable writes on three systems) and P9 (journal format).
- Issue parser and writer with the fixture corpus and W1 to W4; spike P2 (YAML library).
- Configuration, workspace create and open, `state.json`, transactions and recovery, the workspace
  lock (spike P5), the session API with conflict detection, revisions.
- Things to remember from Phase 0: fixture directories need `-text` in `.gitattributes` from the
  first fixture on, or their CRLF and BOM bytes are lost at checkout; the coverage gate for core and
  contracts is switched on in this phase; integration tests join the `test` job on all three systems.
