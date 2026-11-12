# Dependencies

The policy is [spec section 17](spec.md#17-dependency-policy). Versions are not repeated here: the
manifests pin them exactly and the lockfile records the rest.

## Production dependencies

Everything the packaged app contains besides its own code. All of it is bundled into the build output.

| Package | Used by | Purpose | License |
|---|---|---|---|
| `electron` | The app as a whole | Desktop runtime. A development dependency in the manifest, because the packaging tool supplies it, but it is what ships. | MIT |
| `zod` | contracts, main | Runtime validation of IPC requests and responses and of the preferences file. | MIT |
| `react`, `react-dom` | renderer | User interface. | MIT |
| `zustand` | renderer | Renderer state. | MIT |
| `radix-ui` | renderer | Accessible primitives behind the shadcn/ui components (currently the toggle group). | MIT |
| `class-variance-authority` | renderer | Variant class names in shadcn/ui components. | Apache-2.0 |
| `clsx` | renderer | Conditional class names (the `cn` helper). | MIT |
| `tailwind-merge` | renderer | Resolves conflicting Tailwind classes (the `cn` helper). | MIT |
| `lucide-react` | renderer | Icons. | ISC |

The four packages after `zustand` are the runtime side of shadcn/ui, which the spec names but which
is copied source and not a package. The owner approved adding them as components need them.

### Transitive dependencies

`pnpm deps:licenses` lists all of them. As of 2026-11-12: 83 packages; 80 MIT, 1 Apache-2.0, 1 ISC,
1 0BSD.

Licenses outside the list of spec section 17 need a note here:

- `tslib`, 0BSD, reached through `radix-ui`. 0BSD is a permissive license without an attribution
  requirement; it places no condition on distributing the app.

### Checks before adoption

On 2026-11-12 `pnpm deps:audit` reported no known vulnerabilities. All direct dependencies are
maintained projects with a release in the past year, except `class-variance-authority` and `clsx`,
which are small, finished utilities with no open security reports.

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

## Third-party notices

Release artifacts must carry the license notices of all bundled code (spec 16.3). The Electron
runtime brings its own (`LICENSE.electron.txt`, `LICENSES.chromium.html`). Generating the notices for
the bundled packages from the inventory above is part of the release work in Phase 7.
