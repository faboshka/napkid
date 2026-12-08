# Development

## Setup

- Node.js: the version in `.nvmrc`. It is the version the pinned Electron embeds, so the core is
  tested on the runtime it ships on. Any 24.x from 24.15 on satisfies `engines`.
- pnpm: the version in the `packageManager` field of `package.json`. A different installed pnpm
  switches to it by itself.

```sh
pnpm install
pnpm dev
```

`pnpm install` does not download the Electron runtime: the Electron package has no install script and
fetches the runtime on first use. `pnpm dev` and `pnpm test:e2e` fetch it first; `pnpm electron:install`
does only that.

## Scripts

All scripts run from the repository root and work the same on Windows, macOS, and Linux. A script that
is more than one command is a small Node.js program in `scripts/`, so that no shell syntax is needed.

| Script | Does |
|---|---|
| `pnpm dev` | Run the app in development mode, with hot reload. |
| `pnpm build` | Build main, preload, and renderer into `apps/desktop/out`. |
| `pnpm check` | The gate before a change is called done: format check, lint, docs checks, type-check, tests. |
| `pnpm format` / `pnpm format:check` | Format / verify formatting (Biome). |
| `pnpm lint` | Lint (Biome); warnings fail. |
| `pnpm typecheck` | Type-check every project (see below). |
| `pnpm test` | Unit, component, and tooling tests (Vitest). |
| `pnpm test:coverage` | The same, with a coverage report in `coverage/`. |
| `pnpm test:e2e` | Build, then run the end-to-end tests against the built app (Playwright). |
| `pnpm check:deps` | The tests of the tooling (`scripts/*.test.ts`), among them the architecture test of the package boundaries and of the offline rule. Part of `pnpm test`. |
| `pnpm check:docs` | Fail on a non-ASCII character in `README.md`, `SECURITY.md`, or `docs/`, on a path under `docs/` that a file names and that is not there ([below](#links-and-paths-of-the-documents)), and on a wrapped paragraph in the notes of a release ([Conventions](#conventions)). |
| `pnpm check:links` | Follow every link between the documents, with lychee ([below](#links-and-paths-of-the-documents)). It needs lychee installed and is not part of `pnpm check`. |
| `pnpm package` | Build, write the third-party notices, create the distributable artifacts for the current OS in `apps/desktop/release`, then make the file of the migrator as `pnpm package:migrator` does. |
| `pnpm smoke:packaged` | Run the packaged build for this machine through the [packaged smoke test](testing.md#packaged-smoke-test). |
| `pnpm migrator:build` | Build the GitHub migrator into one file, `apps/migrator/dist/cli.js`. |
| `pnpm package:migrator` | Build the migrator and write the file a release holds, `apps/migrator/release/napkid-migrate-<version>.js`: the built file with its license and the notices of what is built into it. |
| `pnpm smoke:migrator` | Start that file away from the repository, through the [smoke test of the migrator](testing.md#smoke-test-of-the-migrator). |
| `pnpm notices` | Write `apps/desktop/build/THIRD-PARTY-NOTICES.txt` from the installed production dependencies ([dependencies.md](dependencies.md#third-party-notices)). Part of `pnpm package`. |
| `pnpm icons` | Render the icon pictures from `apps/desktop/build/icon.svg`. Run it after the drawing changed, and commit the pictures. |
| `pnpm perf` | Build, then run the [performance smoke test](testing.md#performance-smoke-test). It reports and gates nothing. |
| `pnpm pictures` | Build, then take [the two pictures of the README](#the-pictures-of-the-readme) anew. On a Mac only; it gates nothing. |
| `pnpm deps:audit` / `pnpm deps:licenses` | Vulnerability audit / license list of production dependencies. |

More on the tests in [testing.md](testing.md), on packaging in
[ADR 0002](../_internal/adr/0002-packaging-and-bundling.md).

The migrator is run from its built file, because Node.js cannot run the source of the core as it
is. It needs the GitHub CLI, installed and signed in:

```text
pnpm migrator:build
node apps/migrator/dist/cli.js github --project https://github.com/orgs/NAME/projects/NUMBER --output ../my-workspace --dry-run
```

`--dry-run` reads and maps everything and writes nothing. Without it the folder is created; it must
not exist. `node apps/migrator/dist/cli.js --help` lists the arguments. A run against a real project
is started by a person, never by a test or a script (CLAUDE.md). More in the
[README of the migrator](../../apps/migrator/README.md); what a user reads is
[user/migrating-from-github.md](../user/migrating-from-github.md).

On macOS, `pnpm dev` and the end-to-end tests show "Electron" as the name of the application menu,
and the icon of Electron in the Dock. macOS takes both from the bundle that is running, which in
both cases is the Electron runtime in `node_modules`, and the code of the app cannot change the
name. The packaged app is its own bundle, named by `productName` in `apps/desktop/package.json`,
and the packaging step is what gives it the icon of napkid. Windows and Linux show the icon of
Electron during development and in the tests for the same reason. To see the app with its own icon,
run `pnpm package` and start the build in `apps/desktop/release`.

### The pictures of the README

The README shows one picture of the app, in a light and in a dark version
([spec 20.1](../_internal/spec.md#201-readme),
[ADR 0035](../_internal/adr/0035-a-readme-that-shows-the-app.md)). The two files are
`.github/images/board-light.png` and `.github/images/board-dark.png`, and `pnpm pictures` writes
both: it builds the app, starts it as the end-to-end tests do, opens a made-up workspace with eleven
issues, opens one of them beside the board, and takes the picture in each theme
(`apps/desktop/pictures/readme.pictures.ts`).

- Run it when the board or the view of an issue looks different, at the latest before a release, look
  at both pictures, and commit them.
- Run it on a Mac with a display of two pixels for each point, as the pictures in the repository
  were taken. It stops on any other display, so that a picture never comes out at half the
  sharpness. Text is drawn a little differently on Windows and on Linux, so a picture from there
  would differ in every letter.
- It is not part of `pnpm check` or of any workflow, and it tests nothing.
- The texts and the times of the issues are fixed, and the times are shown in UTC, so a picture
  changes only when the app does. Two things are left to the machine. The form of the due date
  follows the region that is set on the Mac. And the dark picture comes out in one of two versions
  from run to run, which differ in two pixels of one icon by a step that no eye sees: a file that
  git shows as changed after a run is not yet a picture that looks different. The light picture is
  the one to go by: it comes out the same, byte for byte, as long as the app looks the same.

For Claude Code the repository holds a skill, `.claude/skills/update-readme/SKILL.md`: the shape of
the README, what may change in it without a change to the specification, and the steps for a change,
the pictures included. Where it differs from the specification or from this page, they win and the
skill is corrected.

### Links and paths of the documents

Two checks keep the documents pointing at each other
([spec 20.3](../_internal/spec.md#203-rules),
[ADR 0037](../_internal/adr/0037-links-and-named-paths-are-checked.md)):

- `pnpm check:links` runs [lychee](https://lychee.cli.rs/) over `README.md`, `SECURITY.md`,
  `CLAUDE.md`, the README of the migrator, the skills under `.claude/`, and `docs/`. A link to
  another document has to lead to a file that is there, and a link to a heading to a heading that
  is there, by the name GitHub gives it. Links to the network are not followed (`lychee.toml`),
  so it needs no network. lychee is a program of its own: `brew install lychee` on a Mac, and its
  page lists the ways for other systems. Where it is missing the script fails; nothing is skipped.
  The `static` job of `ci` runs the same script ([ci.md](ci.md#ci)).
- `pnpm check:docs` reads code, tests, scripts, workflows, configuration, `CLAUDE.md`, and the
  documents, and fails on a path under `docs/` that one of them names in plain text and that is
  not there, letter for letter. A comment that points to a note is such a path. A decision record
  may be named by its number alone (`adr/0002`). The decision records, the notes, and the progress
  file are not read: they name a file by the path it had when they were written.

After a document was moved or renamed, or a heading that is linked to was reworded, run both. In a
test or a comment, a made-up path under `docs/` is put together from its parts, or a real one is
named: the second check reads tests and comments too (`scripts/doc-paths.test.ts`).

## TypeScript

The compiler is the native TypeScript 7 line. It is used for type-checking only; Vite builds the
code. Tools that need the older compiler API do not work with it and are not used.

`tsconfig.base.json` holds the options of spec 4.6 plus `erasableSyntaxOnly` (no enums, namespaces, or
parameter properties) and `noUncheckedSideEffectImports`. One option is looser than the default:

- `skipLibCheck: true`. Declaration files of dependencies are not checked. The reason: the `contracts`
  project deliberately has neither DOM nor Node.js types, and Zod's declaration files mention the
  global `URL`. The project's own code is checked in full either way.

Each area has its own project, so that it sees only the environment it runs in:

| Project | Environment |
|---|---|
| `packages/contracts/tsconfig.json` | Plain ECMAScript. No DOM, no Node.js. |
| `packages/core/tsconfig.json` | Node.js. No DOM. |
| `apps/desktop/tsconfig.main.json` | Node.js and Electron. No DOM. |
| `apps/desktop/tsconfig.preload.json` | DOM and Electron. |
| `apps/desktop/tsconfig.renderer.json` | DOM only. `src/renderer/no-node-types.check.ts` fails the type-check if Node.js types ever leak in. |
| `apps/migrator/tsconfig.json` | Node.js. No DOM. Files are imported with their extension, as in `scripts/`. |
| `*/tsconfig.test.json`, `apps/desktop/tsconfig.tools.json`, `scripts/tsconfig.json` | Tests, configuration files, and scripts, with Node.js types. The one of the migrator also holds its spike and the configuration of its build. |

`pnpm typecheck` finds the projects by name, so a new one is picked up without being registered.

## Conventions

- Code comments say why, not what ([spec 20.6](../_internal/spec.md#206-comments-in-code)).
  Decisions go to [adr/](../_internal/adr/README.md), problems and investigations to
  [notes/](../_internal/notes/).
- The documents are sorted by reader ([index](../README.md)). A page for users or for developers
  names no person; where it needs a role, it says "the maintainer"
  ([spec 20.3](../_internal/spec.md#203-rules)).
- No `any`. A type assertion or a lint suppression carries its reason on the line above.
- Optional fields: see [ADR 0003](../_internal/adr/0003-optional-fields.md).
- Errors are values with a stable code ([spec 13.4](../_internal/spec.md#134-error-codes)); nothing
  throws across IPC.
- Formatting is Biome's, with line width 120 and no semicolons. Markdown is not formatted by a tool
  ([ADR 0001](../_internal/adr/0001-lint-and-format-with-biome.md)); wrap prose at about 100 columns.
- The notes of a release, `docs/releases/<version>.md`, are the exception: one line for each
  paragraph and each item of a list, however long. GitHub shows the text of a release with every
  line break of the file, so wrapped notes come out as short lines there. `pnpm check:docs` fails
  on a line that goes on with the one before it; a line break that is meant is written with a
  backslash at the end of the line. Code goes into a fenced block, and each row of a table begins
  with a pipe ([ADR 0038](../_internal/adr/0038-notes-of-a-release-one-line-for-each-paragraph.md)).
- Everything must work on Windows: `node:path` for paths, no assumption about case sensitivity, no
  shell syntax in scripts.
- In the core, paths inside a workspace are relative strings with forward slashes, and only
  `persistence/node-file-system.ts` and `workspace/node-workspace.ts` turn them into paths of the
  machine. Nothing else in the core imports `node:fs` or `node:path`.
- `packages/core/fixtures/` is test data and is excluded from formatting, linting, and line-ending
  conversion ([testing.md](testing.md#fixture-corpus)).
- Control and separator characters in source are written as escapes or built from code points, never
  typed raw: a raw line separator inside a regular expression ends the line for the parser.

## Dependencies

The policy is [spec section 17](../_internal/spec.md#17-dependency-policy); the inventory is
[dependencies.md](dependencies.md).

- Versions are exact (`savePrefix` is empty in `pnpm-workspace.yaml`). Name the exact version when
  adding: `pnpm --filter @napkid/desktop add some-package@1.2.3`.
- pnpm holds back versions that were published very recently. If such a version is named exactly,
  pnpm adds it to an exclusion list in `pnpm-workspace.yaml` instead of failing. Do not keep such an
  entry: choose the previous release.
- A dependency with an install script needs an explicit decision in `allowBuilds`.
- A package that the app imports at runtime goes into `dependencies` of `apps/desktop`, even though
  everything is bundled: the audit and the license inventory read that field.

### Adding a shadcn/ui component

`apps/desktop/components.json` configures the shadcn CLI for the renderer directory. Components are
copied into `src/renderer/components/ui` and then treated as project code: formatted, type-checked,
with `cn` imported from `@/lib/utils`. Record any runtime package a component needs in
[dependencies.md](dependencies.md).
