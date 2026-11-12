# Testing

The strategy is [spec section 18](spec.md#18-testing-strategy). This page describes the tests that
exist and how they are written.

## Levels

| Level | Where | Run with |
|---|---|---|
| Unit: contracts and core | `packages/*/src/**/*.test.ts` | `pnpm test` |
| Unit and integration: main process | `apps/desktop/src/main/**/*.test.ts` | `pnpm test` |
| Component: renderer | `apps/desktop/src/renderer/**/*.test.tsx` | `pnpm test` |
| Tooling and architecture | `scripts/*.test.ts` | `pnpm test`, `pnpm check:deps` |
| End-to-end | `apps/desktop/e2e/*.spec.ts` | `pnpm test:e2e` |
| Packaged smoke | `scripts/smoke-packaged.ts` | `pnpm package`, then `pnpm smoke:packaged` |

Integration, fault-injection, and scenario tests of the storage core arrive with Phase 1.

One test or one file: `pnpm exec vitest run <path> -t "<part of the title>"`. For end-to-end tests,
build first, then `pnpm --filter @napkid/desktop exec playwright test -g "<part of the title>"`.

## How the tests are written

- A test of an invariant carries its ID in the title (`INV-11: ...`), and a scenario of spec 18.5 its
  letter (`scenario S: ...`). Search for the ID to find the tests.
- Tests are deterministic: no sleeps, no shared state, no dependence on the order of tests.
- Tests that touch the filesystem use a real temporary directory of their own and remove it.
- The main process is tested without Electron. Logic lives in modules that do not import Electron, and
  the Electron glue is thin enough to be covered by the end-to-end tests.
- Component tests render the whole `<App>` against `createFakeApi()`
  (`apps/desktop/src/renderer/test/fake-api.ts`), which behaves like the main process: it stores the
  preference and sends the theme event. They find elements by role and name, like a user would.
- A safety check has been seen failing before it was trusted. For each of these the implementation
  was broken on purpose once and the test caught it: path confinement of the app protocol, the request
  filter, the Node.js type guard of the renderer, the promise and import lint rules.
- A defect that was fixed has a regression test that names it.

## End-to-end tests

Playwright starts the built app from `apps/desktop` with a fresh user-data directory per test
(`e2e/app.ts`). The tests run one at a time and are not retried.

Things to know when writing one:

- Playwright emulates a light color scheme unless told otherwise. The fixture passes
  `colorScheme: null`, because the app decides the scheme.
- After the app cancels a navigation, Playwright keeps waiting for it. Assert a blocked navigation
  from the main process (`electron.evaluate`) and do it last in the test.
- Closing the page through Playwright does not close the window. Close the window from the main
  process.
- Linux needs a display: `xvfb-run --auto-servernum pnpm test:e2e`.

## Packaged smoke test

A release build forbids the inspector, so Playwright cannot drive it. Instead the app has a self-check
mode: started with `--smoke-test=<file>` it loads its window, asks the page what it can see and reach,
writes the answer to the file, and exits. `scripts/smoke-packaged.ts` starts the unpacked build for
the current machine this way and judges the answer (`scripts/smoke-result.ts`, which has its own
tests). The reasons are in [ADR 0002](adr/0002-packaging-and-bundling.md).

## Coverage

`pnpm test:coverage` measures all source files of the packages and the app. The thresholds of
[spec 18.4](spec.md#184-coverage) are enforced from the phases that own them (core and contracts from
Phase 1, renderer from Phase 3).

The Electron glue (`main/index.ts`, `window.ts`, `security/harden.ts`, `smoke-test.ts`, and the
preload script) shows as uncovered there: it runs only inside Electron and is exercised by the
end-to-end and packaged smoke tests, which this measurement does not include.
