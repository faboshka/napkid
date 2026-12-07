# The alerts of Dependabot (2026-12-06)

GitHub lists 26 alerts for the repository. All of them are in four packages that the packaging
tool, electron-builder, brings with it. None of the four is in the app, in the migrator, or in
any file of a release. Four alerts were removed by taking newer versions of two of the packages,
the one marked critical among them. The other 22 need versions that electron-builder 26 does not
ask for, and electron-builder 27, which does, is not released. By the owner's word they stay
until it is.

## What GitHub lists

The owner handed over the three lists on 2026-12-06, as `gh api` gave them:

- Alerts of Dependabot: 26 open. The record of 2026-12-05 has these alerts switched off, so they
  were switched on since.
- Code scanning: nothing, since no analysis is set up.
- Scanning for secrets: no open alert.

The 26, by package, with the version the lockfile had:

| Package | Version | Alerts | Highest | Fixed in | Asked for by |
|---|---|---|---|---|---|
| `cross-spawn` | 7.0.6 | 3 | critical | 7.1.0, and 7.1.1 for one | `builder-util` (`^7.0.6`), `@malept/cross-spawn-promise` (`^7.0.1`) |
| `tar` | 7.5.22 | 20 | high | 7.5.24 for one, 8.0.0 for 18, 8.0.2 for one | `app-builder-lib` (`^7.5.7`), `node-gyp` (`^7.5.4`) |
| `minimatch` | 9.0.9 and 10.2.6 | 2 | medium | 11.0.1 and 11.0.8 | `@electron/universal` (`^9.0.3`), `app-builder-lib` (`^10.2.5`) |
| `glob` | 7.2.3 | 1 | medium | 14.0.6 | `@electron/asar` (`^7.1.6`), `rimraf` (`^7.1.3`) |

The lockfile also has `minimatch` 3.1.5 and 5.1.9. The two alerts begin at 7.0.0 and at 7.4.0 and
do not concern them.

## Why none of it reaches a release

- Every package in the last column comes with `electron-builder`, a development dependency of
  `apps/desktop`. Asked for the four names among the production dependencies of all five
  packages of the workspace, `pnpm why -r --prod` finds nothing.
- The same by the lockfile itself, for every alert and not by name alone: walked from the direct
  dependencies of each of the five packages through all 675 packages of the lockfile, the one
  direct dependency from which any version of the four is reached is `electron-builder`. From
  the production dependencies, those of the workspace packages they link to included, none is
  reached.
- The packaged app holds `out/**` and `package.json` and no `node_modules`
  (`apps/desktop/electron-builder.yml`); `out` is built from the production dependencies. The
  migrator is one file built the same way.
- Looked at in a build of 2026-12-06: the archive of the packaged app has 11 entries, which are
  `out` and `package.json`, and there is no folder `node_modules` anywhere in the bundle. The
  built code of the main process and of the preload script loads nothing from outside itself
  but modules of Node.js and `electron`, and the migrator file nothing but modules of Node.js.
  It starts `gh` with `node:child_process`, not with `cross-spawn`.
- The audit of the project, `pnpm deps:audit`, looks at the production dependencies, as
  [spec section 17](../spec.md#17-dependency-policy) asks, and so does not report these. GitHub
  gives all 26 the scope `runtime`; for this repository that is not so.

What the alerts are about, and where the tool uses the packages (read in the installed code of
`app-builder-lib` 26.18.0):

- `tar`: an archive that is made to harm the one who unpacks it, by writing outside the folder
  it is unpacked into or by using up memory. The tool unpacks the archives it downloads itself,
  which are its own helper programs and Electron. It also writes one when a target is such an
  archive, which none of the targets of napkid is.
- `cross-spawn`: how the arguments of a program are quoted on Windows. The tool starts its
  helper programs with it, with arguments from the configuration of the project.
- `minimatch` and `glob`: patterns for file names. The patterns are those of the configuration
  of the project.

So each of them needs input from somebody who means harm, and the input here is the project's
own configuration and what the tool downloads from where it always does. What is at risk is the
machine that packages, which is the development machine or a runner of CI, and not somebody who
uses napkid.

## What the alerts do not look at

An alert is about a package of the lockfile. The runtime is not in it: Electron has Node.js
inside, and Node.js 24.22.2 carries a copy of `minimatch` of its own, for `fs.glob` and
`path.matchesGlob`. No alert is about that copy, and which version it is was not looked up.
napkid calls neither of the two, in its own code or in what is built into it, so no pattern
reaches that copy. It changes with the version of Electron and with nothing in this repository.

## What was changed

```text
pnpm update --recursive --depth Infinity cross-spawn tar
```

`cross-spawn` went from 7.0.6 to 7.1.2 and `tar` from 7.5.22 to 7.5.24: ten lines of the
lockfile, and nothing else in it moved. Both are inside the ranges the tools ask for, so the
tools run with versions they allow. That takes away four alerts: the three of `cross-spawn`,
with the critical one, and the one of `tar` that is fixed in 7.5.24.

## What is left

22 alerts, none of which a version inside the asked ranges takes away:

- `tar`, 19: fixed in 8.0.0 and 8.0.2. `app-builder-lib` and `node-gyp` ask for 7.
- `minimatch`, 2: fixed in 11. The lines 9 and 10 have no release with the fix; 9.0.9 and 10.2.6
  are their last.
- `glob`, 1: fixed in 14.0.6. `@electron/asar` 3.4.1 is written for `glob` 7, which is used in
  another way than 14, and `app-builder-lib` asks for exactly that version of it.

What electron-builder itself does, by the registry on 2026-12-06: 26.18.0 is its latest release
and the one in use. 26.18.1, which carries the tag `v26`, asks for the same versions. Its next
major version, 27.0.0-alpha.17, asks for `tar` `^8.0.0`, `minimatch` `^11.0.1`, and
`@electron/asar` `^4.3.2`, which in turn asks for `glob` `^14.0.2`. So all 22 go away with
electron-builder 27, which is not released yet.

Until then there are three ways, and they can be combined:

1. Leave the 22 open and take electron-builder 27 when it is released.
2. Force `tar` 8 and `minimatch` 11 under electron-builder 26, with `overrides` of pnpm. That
   takes away 21; the one of `glob` stays whatever is done. The tool then runs with major
   versions it was not released with, on the build of the first release. It can be tried:
   `pnpm package` and the packaged smoke test here, and the `package` job on the three systems.
3. Dismiss them on GitHub with the reason. That is the owner's to do: nothing here writes to
   GitHub.

The owner's word of 2026-12-06 is the first: the 22 stay until electron-builder 27 is released,
and nothing is forced. Whether they are dismissed on GitHub meanwhile is the owner's to do.

## How it was tried

On macOS, with the two newer versions in place: `pnpm check` (2963 tests passed, the 3
Windows-only ones skipped), `pnpm package`, `pnpm smoke:packaged`, and `pnpm test:e2e` (68
passed). The packaging is what uses the two packages, and it built every target of macOS as
before.

Not run: anything on Windows or Linux. The fix in `cross-spawn` is about Windows, so the
`package` job on Windows is what shows that the tool still packages there.
