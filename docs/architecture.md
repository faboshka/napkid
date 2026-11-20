# Architecture

How the code is organized today. The target design is [spec section 4](spec.md#4-architecture); this
page describes what exists and where to find it. Decisions and their reasons are in [adr/](adr/README.md).

## Packages

```mermaid
flowchart TD
  main["apps/desktop: main"] --> core["packages/core"]
  main --> contracts["packages/contracts"]
  preload["apps/desktop: preload"] --> contracts
  renderer["apps/desktop: renderer"] --> contracts
  core --> contracts
```

| Package | Holds today |
|---|---|
| `packages/contracts` | Error codes, the result envelope, channel names, the schemas of the `app` calls, the type of the preload API; the value rules of the issue fields, the schema of the configuration, and the shapes of issues, changes, Problems, and Warnings. Depends on Zod only. |
| `packages/core` | The storage core: reading and editing issue files, configuration, transactions, lock, workspace session. See [below](#the-storage-core-packagescore). The app uses its durable write for the preferences file; the session is wired to IPC in Phase 2. |
| `apps/desktop` | The Electron app: `src/main`, `src/preload`, `src/renderer`, end-to-end tests in `e2e`. |

Workspace packages are consumed as TypeScript source; nothing is built before it is imported.

### Boundaries

The forbidden directions of spec 4.3 are enforced three times, so that a mistake fails early and a
missed configuration cannot hide one:

| Mechanism | Where | Catches |
|---|---|---|
| Manifests | `packages/*/package.json` | `contracts` and `core` do not list Electron or React, and an import of an undeclared package is a lint error. |
| Lint rules | `biome.json` | Restricted imports per area, Node.js built-ins in the renderer and in `contracts`. Reported while editing. |
| Architecture test | `scripts/dependency-rules.ts` and its test | Every import statement in every source file, and the manifests. Fails `pnpm test` and the CI `static` job. |

In addition, each area is type-checked against only the environment it runs in (see
[development.md](development.md#typescript)), so the renderer cannot even name a Node.js global.

## The storage core: `packages/core`

Runs under plain Node.js. It has no module-level state: everything hangs off a `WorkspaceSession`, and
everything it needs from outside is handed in (spec 4.4): a `FileSystem`, and an `Environment` with
the clock, random IDs, host and process identity, a repeating timer, and a log function.

```mermaid
flowchart TD
  api["workspace/workspace.ts: create, open"] --> session["workspace/session.ts: queue, create, change"]
  api --> lock["workspace/lock.ts"]
  api --> scan["workspace/scan.ts: index, Problems, Warnings"]
  api --> recovery["persistence/transaction.ts: journal, recovery"]
  session --> scan
  session --> file["issues/issue-file.ts: parse, edit, self-check"]
  session --> history["history/revisions.ts"]
  session --> recovery
  scan --> file
  file --> frontmatter["issues/frontmatter.ts: YAML ranges"]
  file --> body["markdown/body.ts: fences, markers, regions"]
  recovery --> fs["persistence/file-system.ts: FileSystem"]
  lock --> fs
  fs --> node["node-file-system.ts"]
  fs --> memory["memory-file-system.ts (tests)"]
  fs --> fault["fault-file-system.ts (tests)"]
```

| Directory | Holds |
|---|---|
| `errors/` | `CoreError`: a stable code (spec 13.4) and a message that is safe to show. |
| `persistence/` | The `FileSystem` interface with its path rules (INV-10) and three adapters; the durable single-file write; hashing; the redo journal with recovery. |
| `markdown/` | Line splitting, code fences, markers, the regions of a body, the content check W4. |
| `issues/` | File name and ID rules, frontmatter reading and editing, the issue file as a whole, classification against the configuration, rank generation. |
| `history/` | Revision files and their metadata. |
| `workspace/` | Paths, configuration loading, `state.json`, lock, scan, session, create and open. |
| `testing/` | What other packages may import for their tests: the in-memory and the fault-plan filesystem. |
| `test-support/` | Helpers of the core's own tests. Not exported. |

The formats are described in [workspace-format.md](workspace-format.md).

### How a change reaches the disk

```mermaid
sequenceDiagram
  participant C as Caller
  participant S as Session queue
  participant F as Issue file
  participant T as Transaction
  participant D as Disk
  C->>S: applyChange(id, intent)
  S->>D: read the issue file as it is now
  S->>S: compare the intent with what is there (conflict?)
  S->>F: edit the text in place, parse it again (W2, W3, W4)
  S->>T: plan: external revision if needed, issue file, new revision
  T->>D: stage the new contents
  T->>D: check every target, verify the lock
  T->>D: journal appears (commit point)
  T->>D: apply the steps, remove journal and staging
  S->>C: result envelope with the issue as it is now
```

- Every public method that can fail returns the result envelope of `contracts`; nothing is thrown at
  the caller. Operations run strictly one after the other.
- The index of active issues holds summaries only. A change reads the file again, so it is applied
  to what is on disk at that moment (spec 8.1).
- A step that another program blocks leaves the session with a pending operation: later writes are
  refused with `OPERATION_PENDING` until `retryPendingOperation()` succeeds. A lost lock or a target
  that changed under a committed transaction ends the session.
- Decisions: [0006](adr/0006-frontmatter-edits-by-source-range.md) (editing),
  [0007](adr/0007-durable-writes.md) (durable writes), [0008](adr/0008-redo-journal.md) (journal),
  [0009](adr/0009-workspace-lock.md) (lock), [0010](adr/0010-reading-hand-written-files.md) (reading
  rules), [0011](adr/0011-rank-generation.md) (ranks).

## Processes

```mermaid
flowchart LR
  subgraph R ["Renderer (sandboxed)"]
    UI["React components"] --> STORE["app store (Zustand)"]
  end
  subgraph P ["Preload"]
    API["window.napkid"]
  end
  subgraph M ["Main process"]
    IPC["IPC handlers"]
    PREFS["preferences store"]
    THEME["native color scheme"]
  end
  STORE --> API
  API --> IPC
  IPC --> PREFS
  IPC --> THEME
  IPC -. theme changed .-> API
```

### Main process: `apps/desktop/src/main`

`index.ts` is the only place where things are wired together. Everything that can be tested without
Electron lives in a module that does not import Electron:

| Module | Role |
|---|---|
| `app-origin.ts` | What counts as the app's own content. |
| `app-protocol.ts` | Serves the built renderer files from `napkid://app/`, confined to one directory. |
| `security/content-security-policy.ts` | The policy text for release and for development. |
| `security/request-filter.ts` | Which requests of the session may proceed. |
| `security/harden.ts` | Applies the above to the session and to every page (Electron glue). |
| `ipc/ipc-handler.ts` | Wraps an operation for IPC: sender check, request validation, result envelope. |
| `preferences-store.ts` | Application preferences in the user-data directory, written durably: the theme and the recent workspaces. |
| `workspace-controller.ts` | The one open workspace: opens and closes sessions of the core, keeps the folders the user picked and the recent list, and turns session events into events for the window. |
| `menu.ts` | The application menu as a template. |
| `window.ts`, `theme.ts` | The one window and its background color. |
| `smoke-test.ts` | The self-check mode used by the packaged smoke test. |

### IPC

Every call follows spec 13.1:

1. The renderer calls a named function on `window.napkid`. The preload script forwards it on a fixed
   channel. It exposes nothing else: no `ipcRenderer`, no generic call.
2. The main process checks the sender: the top frame of the main window, showing the app's own
   content. Anything else is answered with `PERMISSION_DENIED`.
3. The request is validated against its schema from `contracts`. A request that does not match is
   answered with `VALIDATION_ERROR` and never reaches the handler.
4. The handler runs. A thrown error becomes `INTERNAL_ERROR` with a fixed message; the real error is
   reported in the main process only.
5. The response is validated against its schema as well, so a handler cannot send the renderer a
   field the contract does not name (for example an absolute path).

A call is added by describing it in `contracts` (channel, request schema, response schema), adding it
to the preload API, and registering a handler with `registerCall` in `index.ts`.

The groups so far (`packages/contracts/src/app.ts` and `calls.ts`):

| Group | Calls | Events |
|---|---|---|
| `app` | `getInfo`, `getPreferences`, `setPreference` | theme changed; a command from the menu |
| `workspace` | `getState`, `chooseFolder`, `create`, `open`, `close`, `refresh`, `getProblems`, `chooseStatus`, `forgetRecent` | state changed; stopped; problems changed |
| `issues` | `listActive`, `get`, `create`, `applyChange`, `move` | an issue was added, changed, or removed |

Two rules shape them:

- No absolute path crosses to the window (spec 14.4). `chooseFolder` shows the system dialog in the
  main process and returns a token with the folder's own name; a recent workspace is named by a key.
  The controller maps both back to paths.
- An event says that something changed, not what (spec 13.3). The window asks for the list again,
  once per burst of events.

A menu item that needs a dialog of the window (New Workspace, Open Workspace, Close Workspace) is
sent to the window as a command and runs the same flow as the button there. Refresh and Open Recent
are handled in the main process.

### Security baseline

Spec 14.2 and 14.3, as implemented:

- The window is sandboxed, context-isolated, without Node.js integration, without the `webview` tag,
  with spellcheck off. All renderers are sandboxed (`app.enableSandbox`).
- Every permission request and check is denied. New windows are denied. Navigation is allowed only to
  the app's own content.
- The renderer is served from its own protocol with a strict Content Security Policy sent as a
  response header ([ADR 0004](adr/0004-app-protocol-and-content-policy.md)).
- Every request of the session is cancelled unless it targets the app's own content. A development
  build also allows its development server and the developer tools; a release build does not contain
  a development server address at all, because it is decided at build time.
- Background networking of the runtime is switched off by command-line switches.
- Packaged builds have their fuses set ([ADR 0002](adr/0002-packaging-and-bundling.md)).

### Themes

The main process pins the native color scheme to the stored preference before the window exists, and
the stylesheet follows `prefers-color-scheme`. No script takes part in choosing the theme, so there is
nothing to flash ([ADR 0005](adr/0005-themes-through-the-native-color-scheme.md)). The tokens are in
`apps/desktop/src/renderer/styles/theme.css`. Tailwind's default palette is removed, so a utility
class can only name a token.

### Renderer: `apps/desktop/src/renderer`

Organized by feature (`features/`), with shared UI components in `components/ui`: buttons, inputs,
and the toggle group are copied from shadcn/ui; dialogs and list controls are the platform's own
elements ([ADR 0014](adr/0014-platform-dialogs-and-controls.md)). The preload API is passed to `<App>`
as a prop, and the stores are created from it, so a test renders the whole app against a fake API
without touching globals.

| Store | Holds |
|---|---|
| `stores/app-store.ts` | The app info and a projection of the theme preference. |
| `stores/workspace-store.ts` | The open workspace as the window knows it: configuration, recent list, issue summaries, Problems, the last failure, and the order of the cards while a move is on its way to disk. A projection: the core is authoritative, and the store asks again when told that something changed. |
| `stores/ui-store.ts` | What the window shows and how: active tab, quick find, filters, sort, collapsed columns. Session-only, and reset when another workspace opens. |

| Feature | Holds |
|---|---|
| `features/workspace` | The welcome screen, and the flows for creating and opening a workspace with their dialogs, including the takeover of a lock and an interrupted change. |
| `features/board` | `model.ts`: the board as pure functions of the summaries (columns, quick find, filters, sorting, overdue). `Board.tsx`: the columns and drag and drop ([ADR 0012](adr/0012-drag-and-drop.md)). Cards, toolbar, and the dialog for a new issue. |
| `features/problems` | The banner and the Problems tab, with Retry and Choose status. |
| `features/theme` | The theme switcher. |

A click on a card does nothing yet: the side panel and the issue view are Phase 3.
