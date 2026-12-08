# Continuous integration

GitHub Actions. The plan for which check arrives in which phase is
[spec 19.3](../_internal/spec.md#193-workflows); this page describes the workflows that exist.

Every job that checks, tests, or builds calls the same `pnpm` scripts that run locally
([development.md](development.md#scripts)).

## Workflows

| Workflow | Trigger | Jobs | Blocks a merge |
|---|---|---|---|
| `ci.yml` | Pull requests, pushes to `main` | `static`, `test`, `e2e`, `package`, `required` | Yes, through [`required`](#the-required-check) |
| `package.yml` | From `ci.yml`, from `release.yml`, and by hand | `version`, `package` on three systems, `assets` | Yes, as the `package` job of `ci` |
| `release.yml` | A version tag (`v1.2.3`) | `package`, `draft` | No; it makes a draft release |
| `perf.yml` | By hand | `perf` on Linux | No; it reports |
| `audit.yml` | Weekly, and by hand | `audit` | No; it reports |

### ci

| Job | Runs on | Steps |
|---|---|---|
| `static` | Linux | Secret scan, frozen install, format check, lint, type-check, dependency rules, docs checks, links between the documents |
| `test` | Windows, macOS, Linux | Frozen install, `pnpm test`: unit, integration, fault-injection, component, and tooling tests. On Linux the same tests run as `pnpm test:coverage`, which also enforces the coverage floors of spec 18.4. |
| `e2e` | Windows, macOS, Linux | Frozen install, `pnpm test:e2e` (under a virtual display on Linux) |
| `package` | Windows, macOS, Linux | The [`package`](#package) workflow, called as it is: everything of a release but the release. |
| `required` | Linux | Lists the result of every job it needs and fails unless all of them passed. Installs nothing. |

- A newer run on the same pull request cancels the older one. Runs on `main` are never cancelled.
- A failing Windows job blocks like any other failure. Windows is the main platform of use and cannot
  be checked on the development machine.
- The secret scan is gitleaks, downloaded at a pinned version and verified against a pinned checksum.
  It reads the whole history, before anything is installed. Because it reads every commit, a finding
  goes away only when the commit that holds it is replaced, not when a later commit removes the line.
  The same scan runs locally with `gitleaks git --no-banner --redact --verbose .` where gitleaks is
  installed; it is not part of `pnpm check`, which needs nothing beyond the package manager.
- The links between the documents are followed by lychee, which is downloaded and verified the
  same way and then run through `pnpm check:links`
  ([development.md](development.md#links-and-paths-of-the-documents)). It reads no page of the
  network. To update it, replace the version and the checksum together; each release of lychee
  comes with a file that holds the checksum of the archive.
- Test data must not look like a secret: the scan takes a long, varied value behind a word such as
  `key`, `token`, or `password` for one. Use short, plainly made-up values.
- When an end-to-end job fails, its Playwright output is kept with the run for seven days. For
  each test that failed it holds the log of the app and what the app wrote to its output
  ([testing.md](testing.md#end-to-end-tests)).

### The required check

The branch rule for `main` on GitHub names one status check, `required`. Which jobs block a merge is
decided by the `needs` list of that job in `ci.yml`, so the list changes with a commit and never with
a setting.

- `required` passes only when every job in `needs` passed. A job that runs on several systems passed
  only if it passed on each of them.
- To make another job of the `ci` workflow block a merge, add its ID to `needs`. A job that is not in
  the list does not block, whatever it reports. Jobs of other workflows cannot be listed. A workflow
  that `ci` calls is a job of `ci`, as `package` is: it passed only if every job in it passed.
- A needed job that failed, was cancelled, or did not run fails the check. So does an empty list.
- The job carries `if: always()`, and that line must stay. Without it GitHub skips the job as soon as
  a needed job fails, and counts a skipped required check as passed.
- A run that is cancelled, by hand or by a newer push to the same pull request, shows a failed
  `required` on its commit. The newer run reports on the newer commit.
- The rule on GitHub names no system. Switching the macOS jobs off for pull requests (below) therefore
  needs no change there.

The setting on GitHub, made once: in the branch rule for `main`, require status checks to pass, and
list `required` alone. GitHub offers a check for selection once it has run in the repository.

### package

Everything of a release but the release, so that a release does not fail on the day it is needed.
Nothing is signed with a certificate and nothing is published.

| Job | Does |
|---|---|
| `version` | Fails unless `docs/releases/<version>.md` exists for the version in `apps/desktop/package.json`, and, when it is called for a tag, unless the tag is `v` and that version. A tag with another number would put the wrong version on every file. |
| `package` | On each system: builds the artifacts of [spec 16.2](../_internal/spec.md#162-packaging) and the file of the GitHub migrator with `pnpm package`, runs the [packaged smoke test](testing.md#packaged-smoke-test) against the unpacked result with `pnpm smoke:packaged` and the [smoke test of the migrator](testing.md#smoke-test-of-the-migrator) against its file with `pnpm smoke:migrator`, and keeps the artifacts and the third-party notices with the run. |
| `assets` | Takes the artifacts of the three systems, fails unless every file of spec 16.2 and the file of the migrator are there under the version and nothing else is, writes `SHA256SUMS.txt` over them, and keeps the set with the run as `release-assets` (14 days). The summary of the run lists the files with their checksums. |

The packaging step sets `CSC_FOR_PULL_REQUEST`. The packaging tool signs nothing when it runs for a
pull request, to keep certificates away from the code of strangers, and that includes the ad hoc
signature of the macOS build, which needs no certificate and no secret. Without the signature the
build is broken: its fuses are written into the binary after the runtime was signed, and an Apple
silicon Mac ends such an app as it starts
([ADR 0002](../_internal/adr/0002-packaging-and-bundling.md)). The smoke test verifies the signature
of every macOS build, so a build that is not signed fails the job, whatever the reason. Should the
repository ever hold a signing certificate, this setting is to be thought over again; GitHub gives
no secrets to pull requests from forks in any case.

The migrator is one file for every system
([migrator spec 30.5](../_internal/github-migrator-spec.md#305-releases)). Each system builds it and
tries its own copy; the set of a release holds the copy that the Linux job built. That makes ten
files: the nine of the app and its notices, and `napkid-migrate-<version>.js`. `SHA256SUMS.txt`,
written over them, is the eleventh.

It runs three ways:

- As the `package` job of `ci`, for every pull request and every push to `main`. It is in the
  `needs` list of [`required`](#the-required-check), so a pull request whose packaging fails
  cannot be merged. The files of `release-assets` are what a release of that commit would hold,
  and can be installed from.
- From `release`, for a version tag.
- By hand, on any branch: Actions, `package`, Run workflow.

What it costs: three builds for every push to a pull request, among them the macOS one, which is
the dear one on a private repository ([below](#runner-minutes-and-the-macos-switch)), and a
`required` that waits for the slowest of them. That cost was accepted so that a release does not
fail on the day it is needed, and the job is taken out again if it proves too costly
([ADR 0026](../_internal/adr/0026-hardening-and-release-open-points.md), point 16). Taking it out
is two changes to `ci.yml`: remove the `package` job, and its name from the `needs` of `required`.
The workflow can still be started by hand then, and `release` still calls it.

### release

Started by pushing a tag of the form `v1.2.3`. It makes a draft release and publishes nothing: a
person reads the draft and publishes it.

| Job | Does |
|---|---|
| `package` | The `package` workflow, called with the tag: the version check, three systems each with its packaged smoke test, and the files put together. |
| `draft` | Makes a draft release named after the version from `release-assets`, with `docs/releases/<version>.md` as its text. |

`draft` is the one job in the repository that may write (`contents: write`), and it runs only for a
tag, after every build passed its smoke test. It uses the token of the run and needs no secret.
Everything before it is what `ci` already ran for the commit, so little is left for a release to
fail on: the tag itself, and the call that makes the draft.

To release:

1. Set the version in `apps/desktop/package.json`, and the same one in `apps/migrator/package.json`
   and `apps/migrator/src/version.ts`, which a test holds together, and write
   `docs/releases/<version>.md` ([spec 16.3](../_internal/spec.md#163-distribution-and-updates)
   lists what the notes say), with one line for each paragraph and each item of a list
   ([development.md](development.md#conventions)). The pull request with that change is packaged
   like every other, under the new version; `version` fails it while the notes are missing. Merge
   it.
2. Start `perf` by hand on `main` and read its summary against the one of the release before
   ([below](#perf)).
3. Tag the merged commit `v<version>` and push the tag.
4. When the run is through, read the draft on GitHub, install from its files by hand, and publish it.

A run that failed leaves no draft. Delete the tag, correct what failed, and tag again.

### perf

Runs `pnpm perf` on Linux, under a virtual display, and puts the numbers into the summary of the run
([testing.md](testing.md#performance-smoke-test)). It fails only when the app does not work, never
because something was slow.

When to start it: before each release, and after a change to what the numbers measure, which is
opening a workspace, the look at its folder, and the way of a change to the disk. It does not run
for pull requests or on a schedule. A shared runner is a different machine each time and is busy
with other work, so two runs of the same code differ by more than most changes would; a number
that moved says something only when it moved a lot, or when the same machine measured both.

### audit

Runs `pnpm deps:audit` and `pnpm deps:licenses` and writes both to the run summary. A finding does not
fail the run.

## Rules

- Permissions are read-only (`contents: read`) in every workflow. The one exception is the `draft`
  job of `release`, which makes the draft release. No job needs a secret.
- Actions are pinned to a commit hash, with the version in a comment. To update one, look up the
  commit of the new version tag, replace the hash and the comment together, and read the action's
  release notes for changed inputs.
- The repository's settings on GitHub hold the same rules (Settings, Actions, General): an action
  has to be pinned to a full commit hash; only GitHub's own actions and the ones listed there may
  be used, and `pnpm/action-setup` is the one listed; the token of a run only reads unless a job
  asks for more; a pull request from a fork runs no workflow until a maintainer approves it. A
  workflow that uses an action from anybody else does not start until that action is added to the
  list.
- Runner images are named by version (`ubuntu-24.04`, `windows-2025`, `macos-15`), not `latest`.
- `.github/actions/setup` is shared by every job that installs: pnpm from the `packageManager`
  field, Node.js from `.nvmrc`, the pnpm store cache, the Electron download cache, and
  `pnpm install --frozen-lockfile`.

## Linux and the Chromium sandbox

The Ubuntu runner image restricts unprivileged user namespaces, which the Chromium sandbox is built
on. Jobs that start the app lift that restriction on the runner
(`sysctl kernel.apparmor_restrict_unprivileged_userns=0`). The sandbox itself stays on; it is never
disabled with a command-line switch (spec 16.2).

## Runner minutes and the macOS switch

On a private repository, Windows and macOS minutes are charged at a multiple of Linux minutes, macOS
the highest. Static checks therefore run on Linux only. The repository is public since 2026-12-05,
and GitHub charges nothing for its standard runners on a public repository; what follows is kept
for the case that this changes.

If minutes run short, the first lever is to run the macOS `test` and `e2e` jobs only on pushes to
`main`: macOS is the development machine, so its tests run locally anyway. The switch is one
repository variable, and it is off:

- To switch it on: create the repository variable `CI_MACOS_ON_MAIN_ONLY` with the value `true`
  (Settings, Secrets and variables, Actions, Variables).
- To switch it off: delete the variable or set it to anything else.

Both jobs build their list of systems from the same expression in `ci.yml`. Windows jobs always run
and are never the ones to cut.

The switch does not reach the `package` job, which always builds on all three systems: its last
job checks that the files of every system are there. To spend less on packaging, take the job out
of `ci` ([above](#package)).

## State

Run results are not recorded here. What the runs showed for each phase, and what is still to confirm
on GitHub, is listed in [progress.md](../_internal/progress.md).
