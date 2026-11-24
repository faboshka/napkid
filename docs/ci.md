# Continuous integration

GitHub Actions. The plan for which check arrives in which phase is
[spec 19.3](spec.md#193-workflows); this page describes the workflows that exist.

Every job calls the same `pnpm` scripts that run locally ([development.md](development.md#scripts)).

## Workflows

| Workflow | Trigger | Jobs | Blocks a merge |
|---|---|---|---|
| `ci.yml` | Pull requests, pushes to `main` | `static`, `test`, `e2e`, `required` | Yes, through [`required`](#the-required-check) |
| `package.yml` | By hand, and from `release.yml` | `package` on three systems | No; it is the gate before a release |
| `release.yml` | A version tag (`v1.2.3`) | `version`, `package`, `draft` | No; it makes a draft release |
| `perf.yml` | By hand | `perf` on Linux | No; it reports |
| `audit.yml` | Weekly, and by hand | `audit` | No; it reports |

### ci

| Job | Runs on | Steps |
|---|---|---|
| `static` | Linux | Secret scan, frozen install, format check, lint, type-check, dependency rules, docs ASCII check |
| `test` | Windows, macOS, Linux | Frozen install, `pnpm test`: unit, integration, fault-injection, component, and tooling tests. On Linux the same tests run as `pnpm test:coverage`, which also enforces the coverage floors of spec 18.4. |
| `e2e` | Windows, macOS, Linux | Frozen install, `pnpm test:e2e` (under a virtual display on Linux) |
| `required` | Linux | Lists the result of every job it needs and fails unless all of them passed. Installs nothing. |

- A newer run on the same pull request cancels the older one. Runs on `main` are never cancelled.
- A failing Windows job blocks like any other failure. Windows is the main platform of use and cannot
  be checked on the development machine.
- The secret scan is gitleaks, downloaded at a pinned version and verified against a pinned checksum.
  It reads the whole history, before anything is installed. Because it reads every commit, a finding
  goes away only when the commit that holds it is replaced, not when a later commit removes the line.
  The same scan runs locally with `gitleaks git --no-banner --redact --verbose .` where gitleaks is
  installed; it is not part of `pnpm check`, which needs nothing beyond the package manager.
- Test data must not look like a secret: the scan takes a long, varied value behind a word such as
  `key`, `token`, or `password` for one. Use short, plainly made-up values.
- When an end-to-end job fails, its Playwright output is kept with the run for seven days.

### The required check

The branch rule for `main` on GitHub names one status check, `required`. Which jobs block a merge is
decided by the `needs` list of that job in `ci.yml`, so the list changes with a commit and never with
a setting.

- `required` passes only when every job in `needs` passed. A job that runs on several systems passed
  only if it passed on each of them.
- To make another job of the `ci` workflow block a merge, add its ID to `needs`. A job that is not in
  the list does not block, whatever it reports. Jobs of other workflows cannot be listed.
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

Builds the artifacts of [spec 16.2](spec.md#162-packaging) on each system with `pnpm package`, runs
the [packaged smoke test](testing.md#packaged-smoke-test) against the unpacked result with
`pnpm smoke:packaged`, and uploads the artifacts and the third-party notices to the run (kept 14
days). Nothing is signed with a certificate and nothing is published.

### release

Started by pushing a tag of the form `v1.2.3`. It makes a draft release and publishes nothing: a
person reads the draft and publishes it.

| Job | Does |
|---|---|
| `version` | Fails unless the tag is `v` and the version in `apps/desktop/package.json`, and unless `docs/releases/<version>.md` exists. A tag with another number would put the wrong version on every file. |
| `package` | The `package` workflow, called as it is: three systems, each with its packaged smoke test. |
| `draft` | Takes the artifacts of the three systems, writes `SHA256SUMS.txt` over them, and makes a draft release named after the version, with `docs/releases/<version>.md` as its text. |

`draft` is the one job in the repository that may write (`contents: write`), and it runs only after
every build passed its smoke test. It uses the token of the run and needs no secret.

To release:

1. Set the version in `apps/desktop/package.json` and write `docs/releases/<version>.md`
   ([spec 16.3](spec.md#163-distribution-and-updates) lists what the notes say). Merge that.
2. Tag the merged commit `v<version>` and push the tag.
3. When the run is through, read the draft on GitHub, install from its files by hand, and publish it.
4. For the first release, change the status line of the README afterwards.

A run that failed leaves no draft. Delete the tag, correct what failed, and tag again.

### perf

Runs `pnpm perf` on Linux, under a virtual display, and puts the numbers into the summary of the run
([testing.md](testing.md#performance-smoke-test)). It fails only when the app does not work, never
because something was slow.

### audit

Runs `pnpm deps:audit` and `pnpm deps:licenses` and writes both to the run summary. A finding does not
fail the run.

## Rules

- Permissions are read-only (`contents: read`) in every workflow. The one exception is the `draft`
  job of `release`, which makes the draft release. No job needs a secret.
- Actions are pinned to a commit hash, with the version in a comment. To update one, look up the
  commit of the new version tag, replace the hash and the comment together, and read the action's
  release notes for changed inputs.
- Runner images are named by version (`ubuntu-24.04`, `windows-2025`, `macos-15`), not `latest`.
- `.github/actions/setup` is shared by all jobs: pnpm from the `packageManager` field, Node.js from
  `.nvmrc`, the pnpm store cache, the Electron download cache, and `pnpm install --frozen-lockfile`.

## Linux and the Chromium sandbox

The Ubuntu runner image restricts unprivileged user namespaces, which the Chromium sandbox is built
on. Jobs that start the app lift that restriction on the runner
(`sysctl kernel.apparmor_restrict_unprivileged_userns=0`). The sandbox itself stays on; it is never
disabled with a command-line switch (spec 16.2).

## Runner minutes and the macOS switch

On a private repository, Windows and macOS minutes are charged at a multiple of Linux minutes, macOS
the highest. Static checks therefore run on Linux only.

If minutes run short, the first lever is to run the macOS `test` and `e2e` jobs only on pushes to
`main`: macOS is the development machine, so its tests run locally anyway. The switch is one
repository variable, and it is off:

- To switch it on: create the repository variable `CI_MACOS_ON_MAIN_ONLY` with the value `true`
  (Settings, Secrets and variables, Actions, Variables).
- To switch it off: delete the variable or set it to anything else.

Both jobs build their list of systems from the same expression in `ci.yml`. Windows jobs always run
and are never the ones to cut.

## State

Run results are not recorded here. What the runs showed for each phase, and what is still to confirm
on GitHub, is listed in [progress.md](progress.md).
