# Testing

The strategy is [spec section 18](spec.md#18-testing-strategy). This page describes the tests that
exist and how they are written.

## Levels

| Level | Where | Run with |
|---|---|---|
| Unit: contracts and core | `packages/*/src/**/*.test.ts` | `pnpm test` |
| Fault injection: core | `packages/core/src/**/*.test.ts`, against the in-memory and fault-plan filesystems | `pnpm test` |
| Integration: core on real directories | `packages/core/src/integration/*.test.ts` | `pnpm test` |
| Unit and integration: main process | `apps/desktop/src/main/**/*.test.ts` | `pnpm test` |
| Component: renderer | `apps/desktop/src/renderer/**/*.test.tsx` | `pnpm test` |
| Tooling and architecture | `scripts/*.test.ts` | `pnpm test`, `pnpm check:deps` |
| End-to-end | `apps/desktop/e2e/*.spec.ts` | `pnpm test:e2e` |
| Packaged smoke | `scripts/smoke-packaged.ts` | `pnpm package`, then `pnpm smoke:packaged` |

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
  preference and sends the theme event, holds a workspace with issues and Problems, answers the
  workspace and issue calls, and can be told to fail the next call of a name. They find elements by
  role and name, like a user would.
- The test DOM has no layout and no modal dialogs. Dragging is therefore tested end to end, and the
  test setup gives the `dialog` element its open state.
- A safety check has been seen failing before it was trusted. For each of these the implementation
  was broken on purpose once and the test caught it: path confinement of the app protocol, the request
  filter, the Node.js type guard of the renderer, the promise and import lint rules.
- A defect that was fixed has a regression test that names it.

## Tests of the storage core

### Fixture corpus

`packages/core/fixtures/issues/` holds issue files in many styles (spec 18.3). The name of a file is
its expectation: `valid--<case>.md`, `warning-<code>--<case>.md`, `problem-<code>--<case>.md`, with
the codes of `packages/contracts/src/issues.ts`. `corpus.test.ts` runs over all of them: each is
classified as its name says, each parses and writes back to identical bytes (W1, scenario P), and
sixteen kinds of edit are applied to every readable one with checks on the bytes around the change
(W2, W3). A new case is a new file; no test needs to be touched.

The bytes of these files matter: CRLF, byte-order marks, missing final newlines, invalid UTF-8.
`.gitattributes` exempts the directory from line-ending conversion, `.editorconfig` tells editors to
leave it alone, and Biome does not read it. Change such a file with a tool that shows bytes. One test
checks that the files still hold the bytes they were written with.

### Filesystem adapters and fault plans

- `createMemoryFileSystem()` is a workspace in memory, with the same rules and failures as the
  Node.js adapter. `test-support/file-system-contract.ts` is one suite that runs against both and
  keeps them alike.
- `createFaultFileSystem(inner, plan)` wraps either. A plan can fail matching calls with a chosen
  reason (`disk-full`, `busy`, `permission-denied`, `not-found`), stop the "process" at the n-th
  mutating call (`before`, `partial`, or `after` it), and run a function before each call, which is
  how a test edits a file at an exact moment the way another program would.
- Both are exported from `@napkid/core/testing` for tests in other packages.

### Crash-point enumeration

`workspace/crash.test.ts` and `persistence/transaction.test.ts` run an operation once to count its
mutating filesystem calls, then once for every call and every way a crash can cut it short. After
each crash a new "process" opens the workspace, and the result must be the complete old state or the
complete new one, byte for byte, with nothing left in `recovery/`, the newest revision equal to the
issue file, and the next issue ID unused. The runs use the same seed for generated IDs, so the new
state of a crashed run can be compared with that of the complete run.

The complete sweep runs in memory. `integration/real-directory.test.ts` repeats it for creating an
issue on a real directory, with one state per call, because every flush waits for the drive.

### Determinism

`test-support/workspace.ts` supplies `testEnvironment()`: a clock that moves only when told to,
counted IDs, a set of "running" process IDs, and repeating timers that fire when the test calls
`tick()`. A killed app is a session that is never closed, followed by an environment with another
process ID.

### What runs only on one system

Two tests in `integration/real-directory.test.ts` hold a file open from a second process to check
the retries of a blocked rename. They need the Windows sharing rules and run only there. A link to a
file needs a privilege on Windows that not every account has; that test skips itself there when the
link cannot be created, and the same rule is tested through a directory junction, which needs none.

## End-to-end tests

Playwright starts the built app from `apps/desktop` with a fresh user-data directory per test
(`e2e/app.ts`). The tests run one at a time and are not retried.

Things to know when writing one:

- `launch()` returns once the app has put something on the page, and allows 30 seconds for that. The
  first start on a CI machine can take many seconds, several times longer than an assertion waits, and
  how fast the app starts is not what these tests check. A test that needs the page while it is still
  loading passes `{ waitForContent: false }` and calls `contentShown(page)` when it wants to go on.
- Playwright emulates a light color scheme unless told otherwise. The fixture passes
  `colorScheme: null`, because the app decides the scheme.
- After the app cancels a navigation, Playwright keeps waiting for it. Assert a blocked navigation
  from the main process (`electron.evaluate`) and do it last in the test.
- Closing the page through Playwright does not close the window. Close the window from the main
  process.
- Linux needs a display: `xvfb-run --auto-servernum pnpm test:e2e`.
- The system's folder dialog cannot be clicked. `e2e/board.spec.ts` replaces `dialog.showOpenDialog` in
  the main process with a function that returns the folder of the test.
- Each board test gets a temporary folder as its workspace and changes files in it the way another
  program would: with `writeFile` and `rm`, while the app is running. What the watcher makes of that
  is awaited with assertions that retry, never with a pause.
- The drag library starts listening for arrow keys in a timer it sets when a card is picked up. A key
  sent before that timer has run is lost. After the pick-up the test waits for one timer of the
  page's own, which runs after the library's.

## Packaged smoke test

A release build forbids the inspector, so Playwright cannot drive it. Instead the app has a self-check
mode: started with `--smoke-test=<file>` it loads its window, asks the page what it can see and reach,
writes the answer to the file, and exits. `scripts/smoke-packaged.ts` starts the unpacked build for
the current machine this way and judges the answer (`scripts/smoke-result.ts`, which has its own
tests). The reasons are in [ADR 0002](adr/0002-packaging-and-bundling.md).

## Coverage

`pnpm test:coverage` measures all source files of the packages and the app and fails when
`packages/core` or `packages/contracts` falls below 90% of lines or of branches
([spec 18.4](spec.md#184-coverage)). The floors are in `vitest.config.ts`; CI checks them in the
Linux `test` job. The renderer gets its floor in Phase 3. `pnpm check` runs the tests without
measuring, to stay quick.

The Electron glue (`main/index.ts`, `window.ts`, `security/harden.ts`, `smoke-test.ts`, and the
preload script) shows as uncovered there: it runs only inside Electron and is exercised by the
end-to-end and packaged smoke tests, which this measurement does not include.
