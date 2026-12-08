# 0001. Lint and format with Biome

Status: Accepted

Date: 2026-11-12

## Context

Spec 19.1 proposes Biome for both formatting and linting, provisionally (P11). The concern was whether
it can catch unhandled promises, which matters most in the core: a dropped promise there is a write
whose failure nobody sees. The usual tool for that, typed ESLint rules, depends on the TypeScript
compiler API, which the native TypeScript 7 line does not expose.

## Decision

Biome does formatting and linting. Configuration: `biome.json`.

- Formatting: line width 120, LF, two spaces, no semicolons unless needed; otherwise Biome's defaults.
- Linting: the recommended preset, plus
  - `noFloatingPromises` and `noMisusedPromises` as errors;
  - `noUndeclaredDependencies` as an error, so a package can import only what its manifest lists;
  - per-area import restrictions for the boundaries of spec 4.3, and `noNodejsModules` in the renderer
    and in `contracts`.
- Warnings fail: `pnpm lint` runs with `--error-on-warnings`.
- Markdown is not formatted by Biome. Its Markdown formatter is on by default and re-pads every table,
  which would rewrite the specification and turn one changed cell into a diff of the whole table.
- `pnpm check` runs the docs ASCII check in addition to the four steps the spec named. Spec 19.2 was
  updated to say so.

### What the spike verified

On deliberately wrong samples, later removed, the promise rules reported: a dropped promise from a
local function, from a function imported from another file, and from a method of an interface (the
shape the filesystem adapter will have); a promise used as a condition; and an async callback passed
where no return value is expected. The import restrictions reported the renderer importing the core,
Electron, a Node.js built-in, and main-process code.

## Alternatives considered

- ESLint with typed rules: not usable until it supports the TypeScript line in use.
- A second, older TypeScript installation only for ESLint: two compilers that can disagree, for one
  rule family.
- Formatting Markdown with Biome and excluding only the spec: the table re-padding remains for every
  other document.

## Consequences

- The promise rules are still in Biome's `nursery` group. A Biome upgrade can change or move them:
  after an upgrade, check that both are still configured and still fire.
- Biome's type inference is its own, not the compiler's. It handled the shapes tried here; if a case
  turns up that it misses, record it in a note. Revisit typed ESLint once it supports the TypeScript
  line in use.
- Files copied from shadcn/ui are linted like everything else for now. The spec allows a more lenient
  setting for them; none was needed.
