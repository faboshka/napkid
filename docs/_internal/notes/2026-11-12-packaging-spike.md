# Packaging spike (2026-11-12)

Result of spike P6. The decisions taken from it are in
[ADR 0002](../adr/0002-packaging-and-bundling.md). Everything here was run on an Apple silicon Mac;
nothing was run on Windows or Linux.

## What was verified

| Check | Result |
|---|---|
| `pnpm package` on macOS | Produces a DMG and a ZIP for arm64 and for x64 (about 115 to 125 MB each), in under three minutes. |
| Contents of the packaged archive | Eleven entries: the build output and `package.json`. No `node_modules`. The same for the arm64 and x64 builds. |
| Launch of the packaged arm64 app | `pnpm smoke:packaged` passes: the app starts from the archive, the IPC round trip answers with the right name, version, and platform, the page sees no Node.js globals, the preload API has exactly the `app` group, and the page logs no error, so the Content Security Policy is satisfied. |
| Fuses, read back from the packaged app | run-as-Node off, Node.js options from the environment off, inspector arguments off, load only from the archive on, extra `file://` privileges off. |
| Code signature | `codesign --verify --deep --strict` accepts the ad-hoc signed app. |

## Findings

### The packaging tool copies dependencies unless told not to

With only the build output listed in `files`, the archive still contained every production dependency
of the app manifest and their dependencies: 6,753 entries and 47 MB, including the source of the
workspace package. Adding `"!node_modules"` to `files` removes them. The tool still walks the
dependency tree on every run and logs duplicate references; the result of that walk is unused.

Started directly, the tool falls back to npm for the walk; started through a pnpm script it detects
pnpm. Both end in the same archive once `node_modules` is excluded.

### Apple silicon needs at least an ad-hoc signature

This answers the question of spec 16.2. With signing skipped (`identity: null`) and the fuses set, the
packaged app was killed at launch (exit code 137), and `codesign` reported a signature that no longer
matches the bundle. Setting the fuses rewrites the binary that the runtime's own ad-hoc signature
covered. With `identity: "-"` the tool signs ad hoc after setting the fuses, and the app starts.

The default of the tool is to look for a certificate in the keychain and to skip signing when there
is none, so builds would differ between machines. The identity is therefore set explicitly.

The hardened runtime is switched off: combined with an ad-hoc signature it needs an extra entitlement,
and it only matters for notarized builds.

### Cross-building the unpacked app

`electron-builder --linux dir` and `--win dir` run on macOS and produce `linux-unpacked/napkid` and
`win-unpacked/napkid.exe` with the same eleven-entry archive. This confirms the configuration and the
names, not that the apps start. The installers and packages (NSIS, Debian package, AppImage) were not
built here.

## Open points of spec 16.2

| Point | State |
|---|---|
| macOS: does an Apple silicon build need a signature to launch | Yes, at least ad hoc. Verified. |
| macOS: Gatekeeper steps for a downloaded, not notarized build | Not verified: it needs a build downloaded through a browser. Expected: the first launch is refused, and the user allows the app once under Privacy and Security in System Settings. To be confirmed and written up for the user documentation. |
| macOS: Intel build | Built, not launched (no Intel machine, and Rosetta was not used). |
| Windows: installer without administrator rights, portable ZIP | Configured (one-click NSIS installs per user). Not built into an installer and not launched. Needs the workflow run and a hands-on check. |
| Windows: SmartScreen and managed machines | Not verified. Expected: a warning for the unsigned installer, possibly a block on managed machines. |
| Linux: Debian package | Configured. Not built, not installed. |
| Linux: AppImage and the Chromium sandbox | Not verified. On distributions that restrict unprivileged user namespaces the AppImage is expected not to start with the sandbox on; the sandbox is not to be disabled, so the limitation gets documented. |
| Signing certificates | An owner decision (spec Appendix B). |

## How to repeat

```sh
pnpm package
pnpm smoke:packaged
```

To inspect an archive, use the `asar` tool that comes with the packaging tool (`asar list <file>`).
Run it from a scratch directory: its `extract-file` command writes into the current directory and
overwrites a file of the same name there.
