# napkid

An offline, local-first Markdown Kanban desktop app: Electron, React, strict TypeScript, pnpm workspaces.
Each issue is a Markdown file in a folder the user owns; never damaging or losing those files comes first.
`apps/migrator` is a separate command-line program that turns a GitHub Project into a new workspace.

## Sources of truth

- `docs/_internal/spec.md` is the specification. Its invariants (section 3) win over everything else.
- `docs/_internal/github-migrator-spec.md` is the specification of `apps/migrator`. On the workspace format and
  the invariants, `docs/_internal/spec.md` and the core win over it.
- `docs/_internal/progress.md` says where the work stands: read it first, update it whenever you stop.
- `docs/_internal/adr/` holds decisions; `docs/_internal/notes/` holds dated notes on problems and spike results.
- `docs/workspace-format.md` is the reference for the on-disk format; keep it in step with the spec.
- `packages/core/fixtures/` is test data whose exact bytes matter: never format or tidy it.
- Never deviate from the spec silently. If it affects behavior or the on-disk format, stop and ask.
  Otherwise take the simplest option that keeps the invariants, record an ADR, and update the spec.
- Spec 1.3 (non-goals) and section 23 (V2) are out of scope, as are sections 4.3 and 35 of the
  migrator spec. Do not build toward them.

## Rules with no exceptions

- Git: the owner makes every commit and push. Never run `git commit` or `git push`, in any form or
  through any tool, nor any git command that changes the index, working tree, or history (`add`,
  `reset`, `restore`, `checkout`, `switch`, `stash`, `clean`, `rebase`, `merge`, `cherry-pick`,
  `revert`, `tag`). Read-only git is fine. Undo your own work by editing files. When a commit would
  make sense, suggest a message and its paths.
- The name-origin line in the README appears exactly once, in `README.md`, and nowhere else in the
  repository: not in docs, code, comments, tests, package metadata, CI files, this file, or suggested
  commit messages. Refer to it only as "the name-origin line in the README".
- Offline: the app, `packages/core`, and `packages/contracts` have no network features of any kind
  and start no other program. `apps/migrator` is the only code that may, and only as its spec says:
  reading from GitHub through `gh`, and downloading recognized attachments. No secrets, tokens, or
  absolute machine paths in files.
- GitHub: the migrator only reads. No code, test, or script writes to GitHub, and reads against a
  real project are run by the owner.
- Never weaken a check to get a green result: no skipped or deleted tests, no `any`, no lint
  suppression or type assertion without a written reason, no lowered thresholds, no loosened compiler
  options. If a check is wrong, say so and propose the fix.

## Ask before you

Add a production dependency that neither spec names; change the on-disk format; do anything outside
the repository folder; relax any check.

## Commands

```sh
pnpm install
pnpm dev            # run the app in development mode
pnpm check          # format check, lint, docs check, type-check, tests: the gate for "done"
pnpm test:e2e       # build, then end-to-end tests against the built app
pnpm package        # distributable artifacts for the current OS
pnpm smoke:packaged # launch the packaged build and check it
```

More in `docs/dev/development.md`, `docs/dev/testing.md`, and `docs/dev/ci.md`.

## Working loop

One phase per stretch of work, of spec section 21 for napkid or of section 32 of the migrator spec
(M0 to M5) for the migrator:

1. Re-read the spec sections the phase touches and write the phase plan into `docs/_internal/progress.md`.
2. Build milestone by milestone, tests alongside the code (test first for the storage core). Each
   invariant has a test with its ID in the title.
3. Verify by running `pnpm check` and `pnpm test:e2e`. Report only what actually happened.
4. Update the docs the work changed, report, and stop. Do not start the next phase unasked.

Development is on macOS, use is mostly on Windows: never rely on POSIX-only behavior, treat a failing
Windows job as a blocker, and list what the owner should try by hand on Windows.

## Comments

- Comment why, not what. Self-explanatory code gets no comment.
- No commented-out code, banners, change history, or comments that restate a name or a type.
- Decisions and problems go to `docs/`; a comment may point there. A `TODO` names a note or an issue.
