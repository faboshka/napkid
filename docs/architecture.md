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
| `packages/contracts` | Error codes, the result envelope, channel names, the schemas of the `app` calls, the type of the preload API. Depends on Zod only. |
| `packages/core` | Issue ID and file name rules (spec 5.2). The storage core arrives in Phase 1. Nothing imports it yet. |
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
| `preferences-store.ts` | Application preferences in the user-data directory, written durably. |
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

Organized by feature (`features/`), with shared UI components copied from shadcn/ui in
`components/ui`. The preload API is passed to `<App>` as a prop, and the store is created from it, so
a test renders the whole app against a fake API without touching globals.

The only store so far is the app store (`stores/app-store.ts`): the app info and a projection of the
theme preference. The UI store and the issue store of spec 12.14 arrive with the board.
