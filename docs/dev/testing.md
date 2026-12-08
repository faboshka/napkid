# Testing

The strategy is [spec section 18](../_internal/spec.md#18-testing-strategy). This page describes the
tests that exist and how they are written.

## Levels

| Level | Where | Run with |
|---|---|---|
| Unit: contracts and core | `packages/*/src/**/*.test.ts` | `pnpm test` |
| Fault injection: core | `packages/core/src/**/*.test.ts`, against the in-memory and fault-plan filesystems | `pnpm test` |
| Integration: core on real directories | `packages/core/src/integration/*.test.ts` | `pnpm test` |
| Unit and integration: main process | `apps/desktop/src/main/**/*.test.ts` | `pnpm test` |
| Unit and component: renderer | `apps/desktop/src/renderer/**/*.test.{ts,tsx}` | `pnpm test` |
| Unit: migrator | `apps/migrator/src/**/*.test.ts`, `apps/migrator/spike/*.test.ts`. Nothing reaches GitHub: the process is replaced by a function, except in the tests of the process runner, where the Node.js executable stands in for `gh`. The GitHub of the tests (`src/test-support/fake-github.ts`) behaves as GitHub was seen to: it leaves archived items out of a list and of its count unless the query asks for them. A whole migration is tested from the command line to the folder (`src/main.test.ts`): the folders are real temporary ones, written through the core, and opened again through the core as the app would | `pnpm test` |
| Tooling and architecture | `scripts/*.test.ts` | `pnpm test`, `pnpm check:deps` |
| End-to-end | `apps/desktop/e2e/*.spec.ts` | `pnpm test:e2e` |
| Packaged smoke | `scripts/smoke-packaged.ts` | `pnpm package`, then `pnpm smoke:packaged` |
| Smoke of the migrator | `scripts/smoke-migrator.ts` | `pnpm package:migrator`, then `pnpm smoke:migrator` |
| Performance smoke | `apps/desktop/perf/*.perf.ts` | `pnpm perf` |

One test or one file: `pnpm exec vitest run <path> -t "<part of the title>"`. For end-to-end tests,
build first, then `pnpm --filter @napkid/desktop exec playwright test -g "<part of the title>"`.

## How the tests are written

- A test of an invariant carries its ID in the title (`INV-11: ...`), and a scenario of spec 18.5 its
  letter (`scenario S: ...`). Search for the ID to find the tests. A scenario of the migrator is
  `MIG-A` to `MIG-M`, and `MIG read-only` marks the tests that it never writes to GitHub
  ([migrator spec 28.5, 33](../_internal/github-migrator-spec.md#33-required-acceptance-scenarios)).
- Tests are deterministic: no shared state, no dependence on the order of tests, and no sleep to
  let something finish. A test waits a fixed, short time in two cases only: to show that something
  does not happen (a script that must not run, a window that must not open), and to see the real
  timer of the core fire (`environment.test.ts`).
- Tests that touch the filesystem use a real temporary directory of their own and remove it.
- The main process is tested without Electron. Logic lives in modules that do not import Electron, and
  the Electron glue is thin enough to be covered by the end-to-end tests.
- Component tests render the whole `<App>` against `createFakeApi()`, except those of a part with
  behavior of its own, which render that part alone: the editor, the preview, the difference view,
  the menu, and the screen of a page that failed. The fake API is
  `apps/desktop/src/renderer/test/fake-api.ts`, which behaves like the main process: it stores the
  preference and sends the theme event, holds a workspace with issues, descriptions, updates,
  attachments, revisions, drafts, and Problems, answers the calls, and can be told to fail or to
  hold back the next call of a name. It applies a change the way the core does: against the value,
  the description, or the update the caller saw, with `ISSUE_CONFLICT` and the current issue when
  that is out of date. Every change it stores adds a revision, and a restore asks for a replacement
  of a status or a priority that the workspace does not have. A test changes, deletes, breaks, and
  repairs an issue "from outside" through it, and the window is told as the watcher would tell it.
  They find elements by role and name, like a user would.
- The stores and the navigation layer are also tested without React, against the same fake API. The
  two-second delay of the emergency draft is tested there with a clock the test moves.
- The Markdown editor lives in a shadow tree, where queries by role do not look.
  `test/editor.ts` finds it from its host element and reads, types, and presses keys through
  CodeMirror itself. Typing with real keys is covered end to end. The difference view is read the
  same way, from its host element.
- A dropped or pasted file is an event with the files in it. In a component test the test hands them
  over with the event; what the preload script and the main process make of real files is covered
  end to end.
- The test DOM has no layout and no modal dialogs. Dragging is therefore tested end to end, and the
  test setup gives the `dialog` element its open state. The setup also names Chromium's vendor, the
  only engine the app runs on, so the editor does not take a workaround for another browser.
- One component test drives a drag all the same: `Board.test.tsx` picks a card up with the keyboard
  and moves it to the next column, over a layout the test makes up, and counts which columns and
  cards are drawn again and which lists the drag library is handed. It says nothing of whether the
  drag does the right thing; that stays with the end-to-end tests.
- A safety check has been seen failing before it was trusted. For each of these the implementation
  was broken on purpose once and the test caught it: path confinement of the app protocol, the request
  filter, the Node.js type guard of the renderer, the promise and import lint rules, the rules for
  links, the close guard, conflict detection for drafts, the questions about unsaved text, and the
  preview creating no image and no link address. For updates, attachments, and history: the conflict
  rules of an update and of a restore, the tombstone, the check of a snapshot's hash, a damaged
  revision not being restored, the name rules that keep an attachment from being replaced, the
  confinement of the attachment protocol and of the calls that name a file, the content policy for
  images, the question before a large file is copied, and the questions before an update, an
  attachment, or the current state of an issue is given up.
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

The sweep covers creating an issue, changing a field, saving a description, a change over an
external edit, the first change of a hand-written file, a move that rebalances a column, adding,
editing, deleting, and restoring an update, restoring a revision, and adding and deleting an
attachment, where the issue file must stay as it is.

`workspace/lifecycle-crash.test.ts` does the same for archive and trash, with a sweep of its own:
there the whole workspace is compared, attachments, history, archive, and trash included, each issue
must be in one place only, and drafts of other issues must survive. It covers archiving with
attachments (scenario F), archiving over an external edit, unarchiving, coming back to a column
that has to be given new ranks, moving to the trash from the board and from the archive, restoring,
a permanent deletion, Empty Trash, and an automatic archive. Two more tests stop the process right
after the commit point of an archive: one shows that the next opening finishes it, the other that
the workspace stays closed for editing when it cannot be finished, with nothing lost.

`workspace/config-crash.test.ts` does the same for the configuration: deleting a status and a
priority that issues on the board and in the archive carry, changing the category of a status, a
change that writes no issue file but removes an old snapshot, restoring a version, renaming a tag,
and the snapshot that an opening records for a file another program changed. The whole workspace
is compared, the trash must be the same in both states, and the session that opens afterwards must
know no status that its issues do not have. These are the longest sweeps, because such a change
rewrites every issue it concerns: three of them cut 49 calls short in three ways each, which is
147 runs of the operation and as many openings. The two longest take a second and a half each on
the development machine with coverage, and ran into the five seconds a test has by default on a
runner of CI, in two runs of three. The tests of this file have 30 seconds each. How long a sweep
takes is not what it checks. The sweeps of the two other files stay below a second there and keep
the default.

The complete sweep runs in memory. `integration/real-directory.test.ts` repeats it for creating an
issue on a real directory, with one state per call, because every flush waits for the drive.

### The system's watcher in tests

`integration/real-directory.test.ts` has two tests that change a file the way another program would
and wait for the session to notice through the system's watcher. A change made within milliseconds
of opening a workspace is now and then not reported at all (about one start in forty on macOS),
which is what "a hint" means in spec 11.2. The first change of such a test is therefore made with
`untilNoticed`, which makes it again every second; every later change is made once.

### Determinism

`test-support/workspace.ts` supplies `testEnvironment()`: a clock that moves only when told to,
counted IDs, a set of "running" process IDs, and repeating timers that fire when the test calls
`tick()`. A killed app is a session that is never closed, followed by an environment with another
process ID.

### The portable workspace (scenario L)

`integration/portable.test.ts` makes one workspace with one of everything in it, with a fixed clock
and fixed IDs, on the real file system. It has to come out as the same bytes on every system, so
the list of its files with their hashes is kept in `fixtures/portable-workspace.json`, and each
system of CI compares what it made with that list. The same test then copies the workspace and
opens and uses the copy as another machine. A workspace that one system makes is therefore one
that the others open.

The list also changes whenever the app writes a file differently, which makes the test a guard
against a change of the format that nobody meant. After a change that was meant, write the list
anew and commit it with the change:

```sh
NAPKID_PORTABLE_WRITE=1 pnpm exec vitest run packages/core/src/integration/portable.test.ts
```

On Windows set the variable first (`$env:NAPKID_PORTABLE_WRITE = "1"` in PowerShell). The manual
half of the scenario, a folder that is really carried from one system to another, is done by hand,
once for each release ([progress.md](../_internal/progress.md)).

### A workspace folder that goes away

The tests that take the folder of an open workspace away, one of the core on a real directory and
one end to end, do not rename it. The workspace is opened through a link in the path above it (a
junction on Windows, which needs no privilege), and the link is removed: the path then leads
nowhere, as after a rename or with a drive that was pulled out, and what the link led to is still
there to compare. Making the link anew brings the folder back with the lock that could not be
removed from it, which is how the tests show that the app takes its own lock back (spec 10.8).
Windows renames no folder while a program holds something inside it open, and the app watches
`.napkid`, so a test that renamed the folder was expected to fail there. That expectation, and that
a junction can be removed under an open workspace, are not confirmed: neither was run on Windows.

### What runs only on one system

Two tests in `integration/real-directory.test.ts` hold a file open from a second process to check
the retries of a blocked rename. They need the Windows sharing rules and run only there. A link to a
file needs a privilege on Windows that not every account has; that test skips itself there when the
link cannot be created, and the same rule is tested through a directory junction, which needs none.
The test of links in an attachment folder is built the same way: the folder as a junction on every
system, a linked file where the account may create one. A third Windows-only test holds an attached
file open while its issue is archived: the folder cannot be renamed, the move waits as a pending
operation, and Retry finishes it once the file is free.

## End-to-end tests

Playwright starts the built app from `apps/desktop` with a fresh user-data directory per test
(`e2e/app.ts`). The tests run one at a time and are not retried.

An assertion waits up to 20 seconds for its result, and a test has two minutes
(`playwright.config.ts`). A change is acknowledged only when it is on disk, and the disk of a CI
machine can take seconds over the first writes of a run: the first issue of a run once took more
than five seconds to create on macOS, and the ones after it a fraction of a second. How fast a
change is saved is not what these tests check.

Things to know when writing one:

- `launch()` returns once the app has put something on the page, and allows 30 seconds for that. The
  first start on a CI machine can take many seconds, several times longer than an assertion waits, and
  how fast the app starts is not what these tests check. A test that needs the page while it is still
  loading passes `{ waitForContent: false }` and calls `contentShown(page)` when it wants to go on.
- Playwright emulates a light color scheme unless told otherwise. The fixture passes
  `colorScheme: null`, because the app decides the scheme.
- The fixture has the runtime load `e2e/before-the-app.cjs` before the app. Playwright drives the
  main process over the debugger and reads `performance` there at the first call of a test. When
  that read came while the app served its first page, the page failed to load, in one start of
  some dozens on a runner and almost never on the development machine. The file reads the name
  first, which settles it. Whoever starts the app through Playwright some other way needs the
  file as well ([note](../_internal/notes/2026-12-05-an-app-that-showed-nothing-and-did-not-answer.md)).
- After the app cancels a navigation, Playwright keeps waiting for it. Assert a blocked navigation
  from the main process (`electron.evaluate`) and do it last in the test.
- Closing the page through Playwright does not close the window. Close the window from the main
  process.
- Linux needs a display: `xvfb-run --auto-servernum pnpm test:e2e`.
- The system's folder dialog cannot be clicked. `e2e/workspace.ts` replaces `dialog.showOpenDialog` in
  the main process with a function that returns the folder of the test, and holds the other steps the
  workspace tests share. `e2e/issue.spec.ts` does the same for the link question
  (`dialog.showMessageBox`), the hand-over to the browser (`shell.openExternal`), and the file
  manager (`shell.showItemInFolder`): none of them is ever really called in a test.
  `e2e/attachments.spec.ts` makes the same dialog return files, and answers the question about a
  large file.
- `e2e/issue-view.ts` holds what the tests of the issue view share: where things are on screen and
  on disk, the collector of page errors, and a valid image of one pixel.
- `e2e/waiting.spec.ts` needs a file that cannot be written now and can be later. It takes the
  write permission from a folder of the workspace and gives it back, which blocks a file on macOS
  and Linux and not on Windows, so the test skips itself there. On Windows a file is blocked by a
  program that holds it open; a test of the core does that there with a real process.
- `e2e/settings.spec.ts` writes `config.yaml` with the file calls of Node.js while the app is open,
  the way another program would, and waits for the app to show that it noticed. Nothing in the test
  tells the app to look.
- A text that holds the time it was made at is made once and kept. A test that builds it a second
  time to compare with gets another second now and then, and fails one run in four.
- A role with a name matches every element whose name contains it, whatever the case. `Issue 1`
  also finds `Issue 1, archived`, and a name with the tag `release` also finds the one with
  `Release`; say `exact: true` where that matters.
- A text field with a list of suggestions has the role `combobox`, not `textbox`.
- A dialog opens with the focus on its first control. A button further down that asks for the focus
  does not get it; expect the focus where the dialog puts it.
- A dropped file has to have a path, and a test cannot make one in the page. `dropFromDisk` in
  `e2e/attachments.spec.ts` puts real files into a file input of its own with Playwright and drops
  those. A pasted image is made in the page and has no path, as a screenshot in the clipboard has
  none. The drag of the operating system and its clipboard are not driven by any test.
- An event made by a test does not leave a shadow tree unless it says so (`composed: true`). A real
  paste does.
- The editor and the difference view draw only the lines that are on screen. Scroll to a line before
  expecting its text.
- A field of the issue view is best found by its role and name. `getByLabel("Title")` also matches
  every revision in the Versions list whose summary has the word in it.
- The editor is addressed by its role and name; Playwright looks into its shadow tree. An assertion
  on text "in the panel" also matches text in the editor, so wait for the mode to be Preview before
  reading a file that a save should have changed.
- The app is closed before its workspace folder is removed: `launch` in `e2e/workspace.ts` names
  `folder`, so the folder is set up first and taken down last. A folder that goes while the app has
  it open makes a change that is still being written fail, and the app then holds on to the text and
  asks before it closes
  ([note](../_internal/notes/2026-11-21-workspace-removed-under-the-running-app.md)).
- An app with unsaved text asks before it closes. The fixture gives an app ten seconds to close on
  request when a test ends and then ends it with everything it started, as after a crash. A test
  that had failed keeps its own reason; one that had passed fails with this one. So a test ends
  with everything saved or discarded, and one that saves text as its last step waits for the window
  to show it, not only for the file.
- An app whose main process gives no answer when a test ends is ended after 30 seconds, and the
  test fails with that unless it had failed already. A main process that waits for a box of the
  system to be closed is such an app.
- With a test that failed, the fixture keeps the log of the app and what its processes wrote to
  their output, in the output folder of the test under `attachments`. Nothing is kept of a test
  that passed ([note](../_internal/notes/2026-12-05-an-app-that-showed-nothing-and-did-not-answer.md)).
- A crash is `endAbruptly(app)`, followed by `launch({ afterAnotherInstance: true })` on the same
  user-data directory. On Windows, ending one process leaves the processes it started, which keep
  files of the profile open, so `endAbruptly` ends the whole tree there. And the app allows one
  instance per profile: for a moment after the old one is gone, a new one still leaves at once. The
  option starts the app until it stays.
- A key goes to the element that has the focus, and an element that a click has just hidden keeps
  the focus until the window has drawn again. A shortcut pressed right after such a click can arrive
  at the hidden element, so nothing on the way from there to the window may stop it
  ([note](../_internal/notes/2026-11-21-shortcut-lost-on-the-button-of-a-card.md)). In a component
  test the focus leaves a hidden element at once; a test that needs the key there sends it there
  with `fireEvent`.
- A key name is not a key press. `Shift+z` holds Shift and sends the key of an unshifted `z`, which
  no keyboard does; the editor reads that as Ctrl+Z. Write the key that the keyboard would send:
  `Shift+Z`.
- What depends on the styles is tested here and nowhere else: the component tests apply no styles,
  so there a hidden button shows and every box is at 0, 0. `e2e/interface.spec.ts` reads sizes,
  places, and colors of the built app: the arrow of a list inside its box, a tab and its close
  button as one box, the title of an issue as text until it is pointed at.
- The pointer stays where the last click left it, and what is under it looks the way it does under a
  pointer. A test that reads a color, or whether something shows, takes the pointer to a corner of
  the window first.
- The page has no way to the clipboard. Text is pasted by the main process: `clipboard.writeText`
  and then `webContents.paste()`, through `electron.evaluate`.
- Each board test gets a temporary folder as its workspace and changes files in it the way another
  program would: with `writeFile` and `rm`, while the app is running. What the watcher makes of that
  is awaited with assertions that retry, never with a pause.
- The drag library starts listening for arrow keys in a timer it sets when a card is picked up. A key
  sent before that timer has run is lost. After the pick-up the test waits for one timer of the
  page's own, which runs after the library's.

## Security and offline tests

What [spec 18.6](../_internal/spec.md#186-security-tests) asks for, and where it is tested:

| Point | Tests |
|---|---|
| The renderer cannot reach Node.js or Electron internals | `e2e/smoke.spec.ts`: the page has no Node.js globals and sees exactly the groups and calls of the preload API. The packaged smoke test asks the same of the built app. |
| IPC rejects invalid input and requests that do not come from the app frame | `main/ipc/ipc-handler.test.ts` (sender and frame, before the request is looked at; every call against its schema), `contracts/src/*.test.ts` (the schemas), `e2e/smoke.spec.ts` (through the real preload script). |
| Traversal paths and symbolic links are rejected | `core/src/persistence/node-file-system.test.ts` and `integration/real-directory.test.ts` (paths that leave the root, links at managed paths, junctions on Windows), `core/src/workspace/session-attachments.test.ts` and `session-lifecycle.test.ts`, `main/attachment-protocol.test.ts`, `main/workspace-controller.test.ts` (a Problem that is a link is never handed to another program). |
| Remote images, scripts, styles, and connections are blocked; raw HTML does not execute | `main/security/content-security-policy.test.ts`, `main/security/request-filter.test.ts`, `renderer/features/issue/MarkdownPreview.test.tsx` (raw HTML as text, no image element for a remote address), and in the built app `e2e/smoke.spec.ts`: a script, a style, a frame, a socket, a fetch, and text evaluated as code are each tried from the page and refused, as are every permission, embedded pages, and developer tools. `e2e/attachments.spec.ts` shows an SVG that carries script in every place it can ([ADR 0025](../_internal/adr/0025-svg-attachments-are-shown-as-images.md)). |
| External links require confirmation and only `https` opens | `main/external-links.test.ts`, `e2e/issue.spec.ts`, and for the releases page `main/menu.test.ts` with `e2e/shell.spec.ts`. |
| The request log of an end-to-end session holds no request to a non-local destination | Every end-to-end test: see below. |
| No source file of the app, the core, or the contracts imports a module that starts a program or opens a connection | `scripts/dependency-rules.test.ts`: each such module against the core and the main process, then every source file of the repository. The same test reads from `biome.json` that the linter refuses the functions that open a connection there. |

The last point is checked for every test and not by one. The fixture of `e2e/app.ts` records, in the
main process, each request that the app's own filter let through, from the moment the app is up
until the test ends. A test that passed fails afterwards when one of them went anywhere but to the
app itself, with a message that starts with `INV-11` and lists the addresses. It fails as well when
the app is there and does not say what it sent. The recording sits
behind the filter on purpose: a request that the filter stopped never left, and the tests of the
filter say what it stops. One test of `e2e/smoke.spec.ts` tries the usual ways out by hand and
looks at the same record.

## Performance smoke test

`pnpm perf` builds the app and runs `apps/desktop/perf/reference.perf.ts` with a Playwright
configuration of its own (`playwright.perf.config.ts`). It writes the two workspaces of
[spec section 15](../_internal/spec.md#15-performance) the way another program would, 200 issues and
2,000 with 10,000 archived at about 4 KB each, opens them in the built app, and reports: the time
from opening to the board, the time until a field edit and a card move are on disk, the time from a
key to its paint while typing, and, without a target, quick find over the whole board and how long
the Archive tab and the Settings tab take with the large archive.

- It measures and reports. It fails when the app does not work, never because a number is high.
- The report goes to the output and, as Markdown, into `apps/desktop/test-results/perf-report.md`,
  or into the file that `NAPKID_PERF_REPORT` names. The `perf` workflow puts it into the summary of
  its run. It names the machine: numbers of different machines are not compared.
- The numbers of a run are in the findings note of the phase that took them. The targets are
  changed by an ADR and not here.
- Generating 12,000 files takes most of the run. Nothing of it is part of `pnpm check` or
  `pnpm test:e2e`.

## Packaged smoke test

A release build forbids the inspector, so Playwright cannot drive it. Instead the app has a self-check
mode: started with `--smoke-test=<file>` it loads its window, asks the page what it can see and reach,
has the page do a piece of real work, writes the answer to the file, and quits.
`scripts/smoke-packaged.ts` starts the unpacked build for the current machine this way and judges
the answer (`scripts/smoke-result.ts`, which has its own tests). The reasons are in
[ADR 0002](../_internal/adr/0002-packaging-and-bundling.md).

What it covers ([spec 18.2](../_internal/spec.md#182-levels)):

- The build starts from its archive, and the page has no Node.js globals and exactly the preload
  API.
- Through its own page the build makes a workspace in a folder the script names
  (`--smoke-workspace=<folder>`, honored only together with `--smoke-test`), creates an issue,
  shows its card, and closes the workspace. The script then reads the folder: the issue file with
  its title, the configuration, and no lock left behind.
- It quits by itself, the ordinary way.
- The fuses are read out of the built binary (`scripts/fuses.ts`) and compared with what a release
  must have.
- The build is started with the three things those fuses switch off, set in earnest: an inspector
  argument, `ELECTRON_RUN_AS_NODE`, and a `NODE_OPTIONS` that would load a script which leaves a
  file. The app has to start as the app, and the file must not appear. This is a second look and
  not the proof: a packaged runtime refuses to load a script from `NODE_OPTIONS` whatever that fuse
  says, so it is the reading of the fuses that catches a fuse left on.
- The third-party notices and the license of napkid are in the resources of the build.
- On macOS, the signature of every build that was made, for both processors, holds for the whole
  bundle (`codesign --verify --deep --strict`). The signature is ad hoc, and starting the app does
  not show whether it is whole. A bundle with one file added after signing starts and passes
  everything above. And a build that was never signed after its fuses were set started in CI, where
  it was made, and was ended at once on the Mac that downloaded it
  ([findings](../_internal/notes/2026-11-24-phase-7-findings.md#the-first-download-a-build-that-was-never-signed)).
  Only the build for the processor of the runner is started at all.

## Smoke test of the migrator

The migrator is released as one file that Node.js runs
([migrator spec 30.3](../_internal/github-migrator-spec.md#303-what-is-distributed)).
`scripts/smoke-migrator.ts` takes the file that `pnpm package:migrator` made, copies it into a new
folder outside the repository, with a space and a letter beyond ASCII in its path, and starts it
there with Node.js. What it reads off the file and off each run is judged by
`scripts/migrator-bundle.ts`, which has its own tests.

What it covers:

- The file begins with the line that lets a system start it, and asks its runtime for nothing but
  parts of Node.js: no package, no file beside it, nothing of the repository.
- It carries the license of napkid and an entry for each package that is built into it.
- Asked for its version, it names the version of the app; asked for its help, it shows it.
- It ends with code 2 for no arguments and for an address that is no project, and with code 1,
  before anything is started, for an output folder that exists, which stays empty.
- It starts a real program in the place of `gh`, without a shell: Node.js itself, whose answer is
  not that of the GitHub CLI, and a path with nothing at it. Each ends the run with its message,
  and no folder is left.
- Under a Node.js that is too old it says what it needs and does nothing else. The older one is
  played by the one that runs the test, told another number before the program is loaded.

It asks GitHub nothing. It does not run a whole migration: that needs a program that answers as
`gh` does, and on Windows only an `.exe` can be started without a shell. The whole run is covered
on every system by the tests of the migrator, which drive the same code from the command line down
to real folders, and one of which starts a real process. CI runs the smoke test on the three
systems, in the `package` job ([ci.md](ci.md#package)).

## Coverage

`pnpm test:coverage` measures all source files of the packages and the app and fails when
`packages/core`, `packages/contracts`, or `apps/migrator` falls below 90% of lines or of branches,
or the renderer below 70% of lines ([spec 18.4](../_internal/spec.md#184-coverage),
[migrator spec 31.1](../_internal/github-migrator-spec.md#311-in-general)). The floors are in
`vitest.config.ts`; CI checks them in the Linux `test` job. `pnpm check` runs the tests without
measuring, to stay quick.

The Electron glue (`main/index.ts`, `window.ts`, `security/harden.ts`, `smoke-test.ts`, and the
preload script) shows as uncovered there: it runs only inside Electron and is exercised by the
end-to-end and packaged smoke tests, which this measurement does not include.
