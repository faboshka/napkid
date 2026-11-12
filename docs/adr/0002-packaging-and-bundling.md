# 0002. Packaging and bundling

Status: Accepted for macOS. Windows and Linux are configured and pending the first run of the
`package` workflow and the owner's hands-on check on Windows.

Date: 2026-11-12

## Context

Spec 4.7 wants main, preload, and renderer fully bundled, so that the packaged app ships without
`node_modules` and packaging does not depend on pnpm's directory layout. Spec 16.2 lists the artifacts
per system, spec 14.2 the fuses of a release build. P6 asks for a spike that builds and launches a
real packaged app in Phase 0. Results of the spike: [the packaging note](../notes/2026-11-12-packaging-spike.md).

## Decision

### Build: electron-vite

- electron-vite builds the three targets. The spec named major version 5; the current stable major at
  install time was 6, which is what is used. The spec table was updated.
- `externalizeDeps: false` for main and preload, so every dependency is bundled. This is not the
  tool's default.
- The preload script is built as one CommonJS file (`isolatedEntries`, output format `cjs`), which a
  sandboxed preload requires. Its only `require` is `electron`.
- Workspace packages are consumed as source and end up inside the bundles.

### Package: electron-builder

Configuration: `apps/desktop/electron-builder.yml`.

- `files` lists the build output and `package.json` and excludes `node_modules`. Without the
  exclusion the tool copies every production dependency into the archive a second time (47 MB
  instead of 1 MB), found through pnpm's layout. With it, the archive holds eleven entries.
- Runtime packages stay in `dependencies` of the app's manifest although they are bundled, because
  the audit and the license inventory read that field.
- Fuses: no run-as-Node, no Node.js options from the environment, no inspector arguments, load only
  from the archive, and no extra privileges for `file://`.
- macOS: DMG and ZIP for Apple silicon and Intel, with an ad-hoc signature (`identity: "-"`) and
  without the hardened runtime. Setting the fuses changes the binary, and Apple silicon kills a
  process whose signature no longer matches; an ad-hoc signature needs no certificate and fixes that.
- Windows: a one-click NSIS installer, which installs for the current user without administrator
  rights, and a ZIP as the portable build. Unsigned.
- Linux: a Debian package and an AppImage.
- Names: the package name carries a scope, so the executable, the Debian package name, and the
  artifact names are set from the product name explicitly.
- `publish: null`, and the script passes `--publish never`: a packaging run never uploads anything.

### Packaged smoke test: a self-check mode

Playwright drives Electron through the inspector, which a build with these fuses refuses. The app
therefore checks itself: started with `--smoke-test=<file>`, it loads its window, evaluates a probe
in the page (the result of `app.getInfo`, the keys of the preload API, which Node.js globals are
visible, whether the page rendered), collects console errors, writes the report to the file, and
exits. `pnpm smoke:packaged` starts the unpacked build that way and judges the report.

The switch only makes the app report on itself and quit; it grants nothing.

### The Electron runtime

The Electron package has no install script and fetches its runtime when first used. `pnpm dev` and
`pnpm test:e2e` fetch it explicitly first (`pnpm electron:install`), because the build tool looks for
the runtime without triggering the download.

## Alternatives considered

- Moving the runtime packages to `devDependencies` so that the packaging tool finds nothing to copy:
  common, but it hides what ships from `pnpm audit --prod` and from the license inventory.
- A staged application directory with a generated minimal manifest: robust, but one more script; the
  `files` exclusion achieves the same and is verified by listing the archive.
- A hoisted `node_modules` layout: not needed, since nothing is read from `node_modules` at runtime.
- Leaving the fuses for Phase 7: the packaged smoke test and the signing question both depend on them,
  so deciding late would have invalidated the spike.
- Driving the packaged build with Playwright by leaving the inspector fuse on in a test variant: it
  would test a build that is not the one that ships.

## Consequences

- After changing the build or packaging configuration, list the archive of an unpacked build and check
  that it holds only `out/` and `package.json`.
- The self-check mode is production code. It has to keep working, and a new part of the preload API
  must be added to what `scripts/smoke-result.ts` expects.
- macOS builds are not notarized. A downloaded build is quarantined, and Gatekeeper refuses it until
  the user allows it; the steps belong in the user documentation (Phase 7).
- Unsigned Windows builds trigger a SmartScreen warning and may be blocked on managed machines; only
  a code-signing certificate changes that (spec 16.1).
- No application icon is set yet; builds carry the default Electron icon.
