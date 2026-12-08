# Dependencies

The policy is [spec section 17](../_internal/spec.md#17-dependency-policy). Versions are not
repeated here: the manifests pin them exactly and the lockfile records the rest.

## Production dependencies

Everything the packaged app contains besides its own code. All of it is bundled into the build output.

| Package | Used by | Purpose | License |
|---|---|---|---|
| `electron` | The app as a whole | Desktop runtime. A development dependency in the manifest, because the packaging tool supplies it, but it is what ships. | MIT |
| `zod` | contracts, core, main | Runtime validation of IPC requests and responses, of the configuration, and of the files the app keeps for itself (preferences, `state.json`, lock, journal). | MIT |
| `yaml` | core | Parses YAML 1.2 with source positions: the frontmatter of issue files and `config.yaml` ([ADR 0006](../_internal/adr/0006-frontmatter-edits-by-source-range.md)). Pure JavaScript, no dependencies of its own. | ISC |
| `react`, `react-dom` | renderer | User interface. | MIT |
| `zustand` | renderer | Renderer state. | MIT |
| `radix-ui` | renderer | Accessible primitives behind the shadcn/ui components (the toggle and the toggle group). | MIT |
| `class-variance-authority` | renderer | Variant class names in shadcn/ui components. | Apache-2.0 |
| `clsx` | renderer | Conditional class names (the `cn` helper). | MIT |
| `tailwind-merge` | renderer | Resolves conflicting Tailwind classes (the `cn` helper). | MIT |
| `lucide-react` | renderer | Icons. | ISC |
| `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` | renderer | Dragging cards with the pointer and the keyboard ([ADR 0012](../_internal/adr/0012-drag-and-drop.md)). | MIT |
| `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/language`, `@codemirror/lang-markdown`, `@lezer/highlight` | renderer | The Markdown editor ([ADR 0015](../_internal/adr/0015-editor-in-a-shadow-tree.md)): CodeMirror 6, taken as its parts and not as the `codemirror` package, which also switches on search, completion, and linting. The packages for completion and linting are installed all the same, through `@codemirror/lang-markdown`; the editor uses neither. `@lezer/highlight` names the syntax elements that the editor's theme styles. | MIT |
| `@codemirror/merge` | renderer | The difference between two revisions, read-only, in the editor that is already there ([ADR 0019](../_internal/adr/0019-difference-view.md)). The spec names it for this. It brings no package that the editor had not brought. | MIT |
| `react-markdown`, `remark-gfm` | renderer | Rendering a description as GitHub-flavored Markdown. It builds elements and never parses HTML from the text ([ADR 0016](../_internal/adr/0016-external-links-are-confirmed-in-the-main-process.md)). | MIT |

The four packages after `zustand` are the runtime side of shadcn/ui, which the spec names but which
is copied source and not a package. They are added as components need them.

### Transitive dependencies

`pnpm deps:licenses` lists all of them. As of 2026-11-20, with the editor, the Markdown renderer,
and the difference view: 214 packages; 209 MIT, 3 ISC, 1 Apache-2.0, 1 0BSD. Most of the growth is
the Markdown renderer, which is built from many small packages of one family (unified, remark,
micromark, mdast, hast).

Licenses outside the list of spec section 17 need a note here:

- `tslib`, 0BSD, reached through `radix-ui` and the dnd-kit packages. 0BSD is a permissive license
  without an attribution requirement; it places no condition on distributing the app.

### Checks before adoption

On 2026-11-20 `pnpm deps:audit` reported no known vulnerabilities. All direct dependencies are
maintained projects with a release in the past year, except `class-variance-authority` and `clsx`,
which are small, finished utilities with no open security reports. `yaml` 2.9.1 was released on
2026-09-11; the package is the YAML library most widely used from JavaScript and is maintained. The
dnd-kit packages had their last releases in 2023 and 2024: they are finished and widely used, and the
project's newer work goes into a separate package that is still before 1.0. CodeMirror and the
unified family behind react-markdown are maintained, with releases in 2026. The audit was run again
after they were added, and again after `@codemirror/merge`, and reported nothing.

## Build-time and development tools

Not part of the packaged app. Tailwind CSS is the exception in spirit: its generated stylesheet ships.

| Tool | Purpose | License |
|---|---|---|
| `electron-vite`, `vite`, `@vitejs/plugin-react` | Build and development server | MIT |
| `tailwindcss`, `@tailwindcss/vite` | Styling; generates the stylesheet | MIT |
| `electron-builder` | Packaging | MIT |
| `typescript` | Type-checking | Apache-2.0 |
| `@biomejs/biome` | Formatting and linting | MIT OR Apache-2.0 |
| `vitest`, `@vitest/coverage-v8`, `fast-check` | Unit, component, and property-based tests | MIT |
| `@testing-library/*`, `jsdom` | Component tests | MIT |
| `@playwright/test` | End-to-end tests | Apache-2.0 |
| `@types/*` | Type declarations | MIT |

`pnpm deps:audit` looks at the production dependencies and not at these tools. GitHub lists a
known vulnerability in any package of the lockfile: on 2026-12-06 it had 26 alerts, all of them
for four packages that come with `electron-builder`, none of which is in a release
([note](../_internal/notes/2026-12-06-the-alerts-of-dependabot.md)).

## The GitHub migrator

`apps/migrator` is a program of its own and no part of the packaged app
([its specification](../_internal/github-migrator-spec.md#51-technology)). At runtime it uses the
core, the contracts, `zod`, and `yaml`, in the versions the app uses, and the GitHub CLI that the
user installed. It brings no package that the app does not have. It is built into one file with
`vite`. The third-party notices of the app list the production dependencies of the whole workspace;
the migrator adds none to them.

The file of the migrator that a release holds carries its own notices, because it is handed out by
itself: `pnpm package:migrator` appends, as comment lines, the license of napkid and an entry for
each package that is built into the file, which are `yaml` and `zod`. The entries are made as those
of the app are, from the inventory of the production dependencies of `@napkid/migrator` alone, and
a license that the policy has no note for stops the script. The smoke test of the migrator fails
when the notices are not in the file.

## Third-party notices

Release artifacts carry the license notices of all bundled code (spec 16.3). The Electron runtime
brings its own (`LICENSE.electron.txt`, `LICENSES.chromium.html`). For the packages that are bundled
into the app, `pnpm notices` writes `apps/desktop/build/THIRD-PARTY-NOTICES.txt`, which is not
committed: `pnpm package` makes it anew before every packaging, so it always says what that build
holds. The file and the license of napkid itself (`LICENSE.napkid.txt`) are in the resources folder
of every build, and the packaged smoke test fails without them.

- The list of packages is the one `pnpm deps:licenses` prints: every production dependency, direct
  and transitive. A package that is installed in two versions has an entry for each, which makes
  215 entries for the 214 packages above.
- An entry gives the name, the version, the license, and the text of the license file that the
  package ships. For a package that ships none, the entry names the license and says so.
- The script fails, and with it the packaging, when a package is under a license that spec section
  17 does not accept and that has no note above. Such a package is named in `NOTED_LICENSES` of
  `scripts/notices.ts` with the license its note is for, so a new kind of license is read by a
  person before a build carries it.
