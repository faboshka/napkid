# Phase 0 findings (2026-11-12)

Things that behaved differently from what was expected while setting up the foundation, so that
nobody has to find them again. Each is a fact about a tool at the versions pinned on this date.

## pnpm

- A version published very recently is held back by pnpm's minimum release age. When the exact
  version is requested anyway, pnpm does not fail: it adds the package, and every platform variant of
  it, to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`. That happened with the newest Biome
  release. The entries were removed and the previous release was pinned instead.
- `savePrefix: ""` pins what `pnpm add name@1.2.3` writes, but `pnpm add name@24` still writes a
  range. Name the full version.
- pnpm installs the dependencies again before running a script when a manifest has changed. Combined
  with the next point, a broken manifest is acted on at once.
- pnpm wants an `allowBuilds` decision for the `electron` package although the package has no install
  script. Allowing it runs nothing: with the runtime removed, neither `pnpm install` nor
  `pnpm rebuild electron` brought it back. The entry is therefore `false`.

## Electron

- The package fetches its runtime on first use (`require("electron")`), not at install time. The
  build tool's development command does not go through that path and fails with "Electron uninstall"
  on a fresh install. `pnpm electron:install` fetches the runtime; `pnpm dev` and `pnpm test:e2e` run
  it first.
- The installer reads `electron_config_cache` for its download directory; the packaging tool reads
  `ELECTRON_CACHE`. CI sets both.
- `--user-data-dir=<path>` is honored without any code in the app. Tests use it to isolate
  preferences.
- A promise returned by `loadURL` rejects when a reload replaces a load that is still running. The
  app first treated that as a failed start and showed a blocking error box; it now reports real load
  failures from the `did-fail-load` event and ignores the aborted one. There is a regression test.

## TypeScript 7

- The `typescript` package exposes no compiler API to JavaScript. It is a type-checker and nothing
  else here.
- `types` defaults to an empty list, so every project names the global types it wants. That is what
  makes "the renderer must not see Node.js types" enforceable.
- Zod's declaration files mention the global `URL`, which exists neither in the plain ECMAScript
  library nor without DOM or Node.js types. Hence `skipLibCheck`.

## Biome

- Its Markdown formatter is on by default and re-pads tables. It is switched off.
- `linter.rules.recommended` is deprecated in favor of `linter.rules.preset`.
- The promise rules are in the `nursery` group and have to be switched on by name.
- CSS with Tailwind directives needs `css.parser.tailwindDirectives`.
- A rule override for a directory applies to the tests in it too. A test that reads a stylesheet with
  `node:fs` cannot live in the renderer directory; it lives next to the main-process code it guards.

## Vitest 5 and Testing Library

- Without test globals, Testing Library cannot register its cleanup; the setup file does it.
- The coverage `include` patterns must name code files only. A pattern that also matches the HTML
  entry or a stylesheet makes the coverage provider fail to parse them.
- The text coverage report leaves out files that are fully covered.

## Playwright with Electron

- The default color scheme emulation is light. It overrides the native theme until the launch option
  `colorScheme: null` is passed.
- After the app cancels a navigation, locators wait for that navigation indefinitely.
- `page.close()` does not close the window, so the app does not quit.
- A request stopped by the Content Security Policy still appears in the request events, as failed with
  the reason `csp`. "Nothing left the machine" has to be asserted on outcomes, not on the absence of
  events.

## Radix toggle group

- With one selectable value it renders a `radiogroup` with `radio` items, and pressing the selected
  item reports an empty value. The theme switcher ignores that, since a theme is always selected.

## An accident worth knowing about

While inspecting a packaged archive, `asar extract-file ... package.json` was run in the repository
root. It wrote the packaged manifest over the root `package.json`, and the next pnpm command
reinstalled against it, which also removed the Electron runtime. The root manifest was rewritten by
hand and the install repeated; nothing else was affected. Inspect archives from a scratch directory.
