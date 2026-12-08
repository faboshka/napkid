# Architecture

How the code is organized today. The target design is
[spec section 4](../_internal/spec.md#4-architecture); this page describes what exists and where to
find it. Decisions and their reasons are in [adr/](../_internal/adr/README.md).

## Packages

```mermaid
flowchart TD
  main["apps/desktop: main"] --> core["packages/core"]
  main --> contracts["packages/contracts"]
  preload["apps/desktop: preload"] --> contracts
  renderer["apps/desktop: renderer"] --> contracts
  core --> contracts
  migrator["apps/migrator"] --> core
  migrator --> contracts
```

| Package | Holds today |
|---|---|
| `packages/contracts` | Error codes, the result envelope, channel names, the schemas of the calls of every group, the type of the preload API; the value rules of the issue fields, the schema of the configuration, and the shapes of issues, changes, Problems, Warnings, attachments, revisions, archived and trashed issues, and drafts. Depends on Zod only. |
| `packages/core` | The storage core: reading and editing issue files, configuration, transactions, lock, workspace session. See [below](#the-storage-core-packagescore). The app uses its durable write for the preferences file. |
| `apps/desktop` | The Electron app: `src/main`, `src/preload`, `src/renderer`, end-to-end tests in `e2e`. |
| `apps/migrator` | The GitHub migrator, a program of its own ([specification](../_internal/github-migrator-spec.md)). It reads a GitHub Project through the GitHub CLI and has the core write the workspace. See [below](#the-migrator-appsmigrator). Depends on the core, the contracts, Zod, and `yaml`. |

Workspace packages are consumed as TypeScript source; nothing is built before it is imported.

### Boundaries

The forbidden directions of spec 4.3 are enforced in three ways, so that a mistake fails early and
a missed configuration cannot hide one. The architecture test sees every direction; the manifests
and the lint rules catch most of them sooner:

| Mechanism | Where | Catches |
|---|---|---|
| Manifests | `package.json` of each package and of each app | `contracts` and `core` do not list Electron or React, and an import of an undeclared package is a lint error. |
| Lint rules | `biome.json` | Restricted imports per area, Node.js built-ins in the renderer and in `contracts`. Reported while editing. |
| Architecture test | `scripts/dependency-rules.ts` and its test | Every import statement in every source file, and the manifests. Fails `pnpm test` and the CI `static` job. |

The offline rule of spec 14.1 is kept by the same two checks. Outside tests, the architecture test
refuses the built-in modules that start a program or open a connection (`child_process`, `cluster`,
`dgram`, `dns`, `http`, `http2`, `https`, `net`, `tls`) in the app, the core, and the contracts. The
linter refuses `fetch`, `XMLHttpRequest`, `WebSocket`, and `EventSource` in the same places. What
the running app does about requests is under [Security baseline](#security-baseline).

The migrator is the one area that may reach out. In return, the same three mechanisms keep it away
from the rest: the app, the core, and the contracts may neither import `@napkid/migrator` nor list
it in a manifest, and the migrator may not import Electron, React, or the desktop app.

In addition, each area is type-checked against only the environment it runs in (see
[development.md](development.md#typescript)), so the renderer cannot even name a Node.js global.

## The storage core: `packages/core`

Runs under plain Node.js. It has no module-level state: everything hangs off a `WorkspaceSession`, and
everything it needs from outside is handed in (spec 4.4): a `FileSystem`, and an `Environment` with
the clock, random IDs, the identity of the host and of the process, whether another process is
alive, the version of the app, timers, and a log function.

```mermaid
flowchart TD
  api["workspace/workspace.ts: create, open"] --> session["workspace/session.ts: queue, create, change"]
  api --> lock["workspace/lock.ts"]
  api --> scan["workspace/scan.ts: index, Problems, Warnings"]
  api --> recovery["persistence/transaction.ts: journal, recovery"]
  session --> scan
  session --> file["issues/issue-file.ts: parse, edit, self-check"]
  session --> history["history/revisions.ts"]
  session --> lifecycle["workspace/lifecycle.ts: archive, trash, delete"]
  session --> configuration["workspace/configuration.ts: save, bulk changes, tags, versions"]
  configuration --> edit["workspace/config-edit.ts: config.yaml in place"]
  configuration --> versions["workspace/config-history.ts: snapshots"]
  configuration --> stored
  edit --> frontmatter
  lifecycle --> stored["workspace/stored.ts: the archive and trash folders"]
  lifecycle --> file
  stored --> scan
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
| `issues/` | File name and ID rules, frontmatter reading and editing, the issue file as a whole with its updates, classification against the configuration, rank generation, the names and references of attachments, and the rule for when a completed issue is archived automatically. |
| `history/` | Revision files and their metadata: writing, listing, and reading with the hash verified. |
| `workspace/` | Paths, configuration loading, `state.json`, lock, scan, session, create and open, the attachment folders, the emergency drafts, and archive and trash: `stored.ts` reads the two folders and plans the steps that move or delete what is in them, `lifecycle.ts` holds the transitions and uses the session through a narrow interface. The configuration is three modules: `config-edit.ts` turns the text of `config.yaml` into the text of another configuration, in place; `config-history.ts` reads the snapshots and plans the steps that add and remove them; `configuration.ts` holds the operations (saving, the changes to issues that go with it, tags, restoring a version, and what another program did to the file) and uses the session through an interface of its own. `populate.ts` writes a whole workspace in one go from a description of it, for a program that brings issues from elsewhere ([ADR 0029](../_internal/adr/0029-a-workspace-written-in-one-go.md)). |
| `testing/` | What other packages may import for their tests: the in-memory and the fault-plan filesystem. |
| `test-support/` | Helpers of the core's own tests. Not exported. |

The formats are described in [workspace-format.md](../workspace-format.md).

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
- An emergency draft (spec 10.7) is a file of its own below `.napkid/recovery/drafts/`, replaced
  with a durable write. It is no change to the workspace: no journal, no revision, and a waiting
  operation does not stand in its way. Saving a description or an update removes its draft.
- An update is added, edited, deleted, or restored by the same path as a field: one change, one
  transaction, one revision. Restoring a revision is such a change too, and its event names the
  revision it came from.
- An attachment takes another path, because it is no part of an issue file and has no history: the
  bytes are written with one exclusive, durable write into `attachments/<id>/`, under a name chosen
  against everything that is there, and a deletion is one removal. Neither goes through the journal.
  A crash leaves the file there whole or not at all
  ([ADR 0018](../_internal/adr/0018-attachments-protocol-and-import.md)).
- A lifecycle transition (spec 8.7) is one transaction, like every change: the issue file is written
  at its new place with its lifecycle times, removed at the old one, its attachment folder is moved,
  and a revision is added. The new file is in place before the old one goes. A permanent deletion is
  one transaction of removals, with the issue file last, and Empty Trash is one transaction for all
  of it ([ADR 0021](../_internal/adr/0021-lifecycle-transactions.md)).
- The archive and the trash are not in the index. They are read when a list or an issue of them is
  asked for, and judged then (spec 5.1, 11.1). The session tells its listeners which of the two
  changed.
- Automatic archiving (spec 8.9) is a call like any other. The rule is a pure function of the file
  and the configuration; the run archives what is due, one ordinary archive operation per issue,
  and leaves out the issues it is told are being edited and those with an emergency draft on disk.
- The configuration in effect belongs to the session and can change while the workspace is open
  (spec 7.7, 7.10). Saving one is a transaction like every change: the issue files it rewrites
  with their revisions, then `config.yaml`, then the snapshot. `config.yaml` is edited in place and
  the result is read again before it is written. Afterwards every active issue is read and judged
  again, because Problems and Warnings depend on the configuration.
- `.napkid/` is watched like the root; only `config.yaml` makes the session look. Every look at
  the root looks at the file as well and judges it when its hash is a new one. A valid file is
  adopted; one that is not is kept out, listed among the Problems, and blocks changes to the
  configuration until it is put right ([ADR 0023](../_internal/adr/0023-configuration-changes.md)).
- A watcher is a hint and can end by itself (spec 11.3). The session then looks once, and starts
  the watcher again with the next look that the user causes, never with the look its own end
  caused. A file system that has no watcher to give is no failure: the workspace opens, and the log
  says so.
- Every look first asks whether the workspace folder is still there. A folder that is gone closes
  the session with `WORKSPACE_NOT_FOUND`, also when the missing lock is what finds it gone. A
  folder that is there and cannot be looked at closes nothing.
- A folder that went away keeps the lock, which could not be removed. So that the app is not
  refused by its own lock when the folder is back, the main process keeps one set of the lock IDs
  it has let go of and hands it to every opening; a lock adds its ID when it is released, and a
  lock that is found with one of them, naming this host and this process, is taken back
  (spec 10.8). The core itself still holds no state between sessions.
- A change whose journal is written and whose steps cannot all run, because a file is in the way,
  waits (spec 10.4). The session refuses every other change meanwhile, tells its listeners when a
  change starts or stops waiting, and finishes it when asked to try again. The state of the
  workspace that goes to the window says what waits, for which file, and why.
- Decisions: [0006](../_internal/adr/0006-frontmatter-edits-by-source-range.md) (editing),
  [0007](../_internal/adr/0007-durable-writes.md) (durable writes),
  [0008](../_internal/adr/0008-redo-journal.md) (journal),
  [0009](../_internal/adr/0009-workspace-lock.md) (lock),
  [0010](../_internal/adr/0010-reading-hand-written-files.md) (reading rules),
  [0011](../_internal/adr/0011-rank-generation.md) (ranks),
  [0020](../_internal/adr/0020-updates-and-restoring-a-revision.md) (updates and restoring),
  [0021](../_internal/adr/0021-lifecycle-transactions.md) (archive and trash),
  [0023](../_internal/adr/0023-configuration-changes.md) (configuration).

## The migrator: `apps/migrator`

A command-line program that turns a GitHub Project into a new workspace
([its specification](../_internal/github-migrator-spec.md)). It runs from first check to report in
one pass:

```mermaid
flowchart TD
  main["main.ts: arguments, exit code"] --> migrate["migration/migrate.ts: the run"]
  migrate --> github["github/: read the project through gh"]
  migrate --> mapping["mapping/: fields, configuration"]
  migrate --> issues["migration/issues.ts, text.ts: the issues napkid gets"]
  migrate --> attachments["attachments/: find uploads, fetch them, rewrite references"]
  migrate --> generate["migration/generate.ts: claim, write, validate, undo"]
  migrate --> report["reporting/report.ts"]
  generate --> core["@napkid/core: populateWorkspace, openWorkspace"]
```

The reading side, in `src/github`:

| Module | Does |
|---|---|
| `project-url.ts` | Reads the address of a project: github.com over https, a user or an organization, a number. |
| `gh.ts` | Starts the GitHub CLI as a process without a shell, and is the only place that does. It can start three things: the version, the status of the session, and a GraphQL query. A document is a query made by `defineQuery`, which refuses anything that could write. |
| `graphql.ts` | Reads an answer: the data in the form a query asks for, the errors beside it, and what a refusal means. Sends a request again after a failure that passes, a bounded number of times. |
| `queries.ts` | Every query the migrator has, as constants, each with the form of its answer. |
| `extract.ts` | Reads a project: fields, items whether archived or not, and for each issue its field values, labels, and comments, every connection to its end, counted against what GitHub counts. |
| `history.ts` | Reads the changes of status of every issue, in requests of its own after the project is read, and keeps those of this project. What fails here is named and never ends a run ([ADR 0032](../_internal/adr/0032-historical-activity-open-points.md)). |
| `connection.ts` | What the two readings share: a connection read to its end, a thing that comes twice kept once, and the requests counted. |
| `types.ts` | What was read, in the one form the rest works with. |

What makes a workspace of it:

| Module | Does |
|---|---|
| `mapping/mapping-file.ts` | Reads the optional mapping file: YAML, with every unknown key refused. |
| `mapping/fields.ts` | Settles which fields of the project are the status, the priority, and the due date: what the mapping file names, else what is found by name and type. Several plausible status fields stop the run. |
| `mapping/configuration.ts` | The configuration of the new workspace: statuses with their categories and the default, priorities from the lowest to the highest, the modes of the fields, automatic archiving off. |
| `mapping/names.ts` | What napkid asks of a name, an ID, a tag, and a color, and how something from GitHub is made to fit. |
| `migration/text.ts` | The four changes that make a text one that napkid can store: line endings, a code fence that is never closed, a line that is a marker, a character no file can hold. |
| `migration/issues.ts` | The items as the issues napkid gets: IDs in the order of creation, status, priority, due date, tags, comments as updates with their author, the source identity, the time of completion from a change of status where GitHub has the one that counts, and beside each issue what was changed or filled in. |
| `attachments/references.ts` | Which addresses are an upload of GitHub, the ways a text refers to one, and how a reference is rewritten: to a local file, or away. Code and everything else in a text are left alone. |
| `attachments/download.ts` | Fetches an upload into a file: without credentials, from four named hosts, with every redirect looked at first, within limits of size, time, and redirects. The only place in the repository that opens a connection by itself. |
| `attachments/process.ts` | The three modes: download the uploads of every issue and make them its attachments, leave the references as they are, or take them out. |
| `migration/generate.ts` | Checks and claims the destination, has the core write the workspace, opens it as the app does and compares it with what was meant, and removes exactly what was written when anything fails. |
| `reporting/report.ts` | The report of a migration, as JSON with everything and as Markdown for a person. |
| `migration/migrate.ts` | The run: preflight, extraction, mapping, the history, the dry run or the writing, the report. The program that is started as `gh`, the network, the clock, and the folders are given to it. |
| `main.ts`, `cli.ts` | The arguments and the exit code; and the entry, where the migrator touches the process. The environment that `gh` is started with is read in `github/gh.ts`. |
| `node-version.ts`, `pause.ts`, `console.ts` | What the entry needs of the process: the look at the Node.js it runs under, which is loaded before anything else; a pause that ends with the run; and output that may go unread without ending a migration. |

The migrator writes no file of a workspace itself. It describes the workspace to `populateWorkspace`
of the core ([ADR 0029](../_internal/adr/0029-a-workspace-written-in-one-go.md)) and writes only its
two report files, into `.napkid/import/`. What it downloads waits in a temporary folder outside the
workspace, and each file is read from there when the core writes it. `pnpm migrator:build` makes
the program one file, `apps/migrator/dist/cli.js`, because Node.js cannot run the source of the core
as it is. `pnpm package:migrator` makes of it the file that a release holds, with its notices at its
end ([ADR 0033](../_internal/adr/0033-migrator-hardening-and-distribution-open-points.md)).

`spike/` holds the script of M1 that reads a real project and reports its shapes
([progress](../_internal/progress.md#m1---extraction-and-the-spike)).

Tests replace the process with a function, except those of the process runner, which start Node.js
in the place of `gh`. `src/test-support/fake-github.ts` is a GitHub that answers the queries from
a project a test describes, in pages as small as the test wants.

## Processes

```mermaid
flowchart LR
  subgraph R ["Renderer (sandboxed)"]
    UI["React components"] --> STORE["stores (Zustand)"]
  end
  subgraph P ["Preload"]
    API["window.napkid"]
  end
  subgraph M ["Main process"]
    IPC["IPC: calls answered, events sent"]
    WS["workspace controller"]
    CORE["storage core: one session"]
    PREFS["preferences store"]
    THEME["native color scheme"]
  end
  UI --> API
  STORE --> API
  API --> IPC
  IPC --> WS
  WS --> CORE
  IPC --> PREFS
  IPC --> THEME
  IPC -. events .-> API
```

### Main process: `apps/desktop/src/main`

`index.ts` is the only place where things are wired together. Everything that can be tested without
Electron lives in a module that does not import Electron:

| Module | Role |
|---|---|
| `app-origin.ts` | What counts as the app's own content. |
| `app-protocol.ts` | Serves the built renderer files from `napkid://app/`, confined to one directory. |
| `attachment-protocol.ts` | Answers `napkid://attachments/<workspace>/<issue>/<file>` with an image of the open workspace, and everything else with a refusal: "not found", or "method not allowed" for a request that is no GET ([ADR 0018](../_internal/adr/0018-attachments-protocol-and-import.md)). |
| `security/content-security-policy.ts` | The policy text for release and for development. |
| `security/request-filter.ts` | Which requests of the session may proceed. |
| `security/harden.ts` | Applies the above to the session and to every page (Electron glue). |
| `ipc/ipc-handler.ts` | Wraps an operation for IPC: sender check, request validation, result envelope. |
| `preferences-store.ts` | Application preferences in the user-data directory, written durably: the theme, the recent workspaces, the width of the side panel, the order of updates, and where the window was. Each value is checked on its own when the file is read, so one that makes no sense is dropped and the others stay. |
| `window-state.ts` | Where a window that was closed at a given place opens on the screens there are now: a place that is out of reach is left to the system, and the size is held between the smallest the app allows and the screen. |
| `log-file.ts` | The log in `logs/` of the user-data directory: appended at once, two files of a megabyte at most, never the content of an issue (spec 12.13). A log that cannot be written stops nothing. |
| `page-failure.ts` | The entry of the log for a page that failed while it was drawn, made from what the page reported: the kind of error and two stacks, and never its message (spec 12.15). |
| `workspace-controller.ts` | The one open workspace: opens and closes sessions of the core, keeps the folders the user picked and the recent list, hands the calls of every group to the session, and turns session events into events for the window. It is also the only place that turns an issue ID, the name of an attachment, or the path of a Problem into an absolute path, for Reveal in file manager, Copy file path, and Open in editor, and the only place that asks for a file from outside the workspace to be read, when one is attached. A Problem is opened or revealed only by a path that the list of Problems holds at that moment, and only a regular file is handed to another program (spec 11.6). |
| `external-links.ts` | The whole path of a link from a click to the browser: check, question, hand-over (spec 14.6). |
| `close-guard.ts` | Holds a closing window back while the page has unsaved text, and lets go when the page cannot answer. |
| `menu.ts` | The application menu as a template. Help holds the log folder, the releases page, and About, which on macOS is in the application menu instead; the address of that page is known to `index.ts` alone and goes through `external-links.ts`. |
| `window.ts`, `theme.ts` | The one window and its background color. |
| `smoke-test.ts` | The self-check mode used by the [packaged smoke test](testing.md#packaged-smoke-test). |

`index.ts` also writes what would end the main process to the log before it ends, remembers the
place of the window half a second after it stopped moving and when it closes, and gives the window
its icon on Linux, where a window gets it from a file.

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
| `app` | `getInfo`, `getPreferences`, `setPreference`, `openExternalLink`, `setCloseGuard`, `answerCloseRequest`, `reportPageFailure` | theme changed; a command from the menu; the window is asked to close |
| `workspace` | `getState`, `chooseFolder`, `create`, `open`, `close`, `refresh`, `getProblems`, `chooseStatus`, `forgetRecent`, `getConfigUsage`, `updateConfig`, `retryPending`, `openProblem`, `revealProblem` | state changed, which is also how a new configuration arrives and how the window learns that a change waits for a file; stopped; problems changed; the menu asks for a recent workspace; how far a change that rewrites issues has come |
| `issues` | `listActive`, `get`, `create`, `applyChange`, `move`, `reveal`, `copyPath` | an issue was added, changed, or removed, with the version of its file |
| `attachments` | `list`, `choose`, `importFiles`, `delete`, `reveal` | the files of an issue changed |
| `history` | `listRevisions`, `getRevision`, `restoreRevision` | - |
| `lifecycle` | `archive`, `unarchive`, `trash`, `restoreFromTrash`, `deletePermanently`, `emptyTrash`, `listArchived`, `listTrashed`, `get`, `getTrashUsage`, `archiveCompleted` | the archive or the trash changed |
| `configHistory` | `list`, `get`, `restore` | - |
| `tags` | `list`, `rename`, `merge` | - |
| `recovery` | `listDrafts`, `saveDraft`, `discardDraft` | - |

Two rules shape them:

- No absolute path crosses to the window (spec 14.4). `chooseFolder` shows the system dialog in the
  main process and returns a token with the folder's own name; a recent workspace is named by a key.
  The controller maps both back to paths. `reveal` and `copyPath` name an issue by its ID and are
  carried out in the main process, which answers with nothing. An attachment is named by its issue
  and its file name, and only a name that the list of that issue shows is acted on. A file to attach
  comes from the system dialog, shown in the main process, or as a dropped or pasted file whose path
  the preload script asks Electron for and passes on; the page holds neither.
- An event about issues, attachments, the archive and the trash, or Problems says that something
  changed, not what it is now (spec 13.3). The window asks for the list again, once per burst of
  events. The events for the state of the workspace, the theme, and the progress of a long change
  carry the new value.

A menu item that needs a dialog of the window (New Workspace, Open Workspace, Close Workspace, Open
Recent) is sent to the window and runs the same flow as the button there, because the window may have
to ask about unsaved text first. Refresh is handled in the main process.

Two things the window must not decide alone are decided in the main process:

- A link from a description is checked, shown to the user in a message of the system, and only then
  handed to the browser
  ([ADR 0016](../_internal/adr/0016-external-links-are-confirmed-in-the-main-process.md)).
- Closing the window waits for the window's answer while it has unsaved text, through a guard that a
  page that reloads or hangs cannot keep shut
  ([ADR 0017](../_internal/adr/0017-drafts-and-unsaved-text.md)).

### Security baseline

Spec 14.2 and 14.3, as implemented:

- The window is sandboxed, context-isolated, without Node.js integration, without the `webview` tag,
  with spellcheck off. All renderers are sandboxed (`app.enableSandbox`).
- Every permission request and check is denied. New windows are denied. Navigation is allowed only to
  the app's own content.
- The renderer is served from its own protocol with a strict Content Security Policy sent as a
  response header ([ADR 0004](../_internal/adr/0004-app-protocol-and-content-policy.md)).
- Every request of the session is cancelled unless it targets the app's own content or the
  attachment protocol, which is the app's own scheme with another host. A development build also
  allows its development server and the developer tools; a release build does not contain a
  development server address at all, because it is decided at build time.
- The content policy lets images come from the app and from the attachment protocol, and from nowhere
  else. In development it also allows images from `data:` addresses.
- Background networking of the runtime is switched off by command-line switches.
- Packaged builds have their fuses set ([ADR 0002](../_internal/adr/0002-packaging-and-bundling.md)).

### Themes

The main process pins the native color scheme to the stored preference before the window exists, and
the stylesheet follows `prefers-color-scheme`. No script takes part in choosing the theme, so there
is nothing to flash ([ADR 0005](../_internal/adr/0005-themes-through-the-native-color-scheme.md)).
The tokens are in `apps/desktop/src/renderer/styles/theme.css`. Tailwind's default palette is
removed, so a utility class can only name a token. The control for it is in Settings while a
workspace is open, and in the header while none is.

### Renderer: `apps/desktop/src/renderer`

Organized by feature (`features/`), with shared UI components in `components/ui`: buttons, inputs,
and the toggle group are copied from shadcn/ui; dialogs and list controls are the platform's own
elements ([ADR 0014](../_internal/adr/0014-platform-dialogs-and-controls.md)). The preload API is
passed to `<App>` as a prop, and the stores are created from it, so a test renders the whole app
against a fake API without touching globals.

| Store | Holds |
|---|---|
| `stores/app-store.ts` | The app info, a projection of two preferences (the theme, and the order of updates an issue view starts with), and the last failure. |
| `stores/workspace-store.ts` | The open workspace as the window knows it: configuration, recent list, issue summaries, Problems, the last failure, and the order of the cards while a move is on its way to disk. A projection: the core is authoritative, and the store asks again when told that something changed. |
| `stores/ui-store.ts` | What the window shows and how: the tabs and which one shows, the issue in the side panel and its width, quick find, filters, sort, collapsed columns, the order of updates that was chosen for an open issue, and what is looked for in the Archive and in the Trash. Session-only, and reset when another workspace opens. The width alone outlives the session: `app/panel-width.ts` reads it from the preferences at the start and writes it back half a second after it stopped changing. |
| `stores/issue-store.ts` | The issues that a panel or a tab shows, by ID: the issue as last read, whether its file is still available, one draft per text that is being edited (the description, each update, the update being written), the files and the revisions once a view has asked for them, and the last failure. It decides what a change on disk means for a draft (spec 11.5), writes and removes the emergency drafts, holds the drafts found after a crash, and knows where the cursor was last, so that a reference to an attachment goes there. |
| `stores/lifecycle-store.ts` | Archive and trash: the rows of each list and the storage use of the trash while their tab is on screen, the archived or trashed issues that a view shows in full, the last failure, and the issues that were archived automatically and not yet acknowledged. Nothing is kept for a view that is closed. |
| `stores/settings-store.ts` | The Settings view: the configuration as the form has it while it differs from the one in effect, the version it was started from, the answers for deleted statuses and priorities, the counts of use, the tags, the versions of the configuration, the progress of a change that is being written, and what the last change did. The configuration in effect is not here; it comes with the workspace. |
| `stores/prompt-store.ts` | The question that waits for an answer, with a queue behind it. Code outside React asks through it and gets a promise. |

`app/PageFailure.tsx` stands around the whole page and is what the window shows when anything
inside fails while it is drawn (spec 12.15); it uses no store. It reports where the failure was to
the main process for the log, through a call it is handed, and leaves the message of the error
out of the report.

`app/navigation.ts` ties the stores together for everything that moves between views or could lose
unsaved text: opening an issue in the panel or a tab, closing either, closing the workspace,
archiving or trashing an issue, saving the settings or leaving them unsaved, and the question that
comes first (spec 12.9). No store knows
another. `app/App.tsx` asks for automatic archiving when a workspace has opened and every hour
after that, with the issues that are in Write mode: only the window knows those
([ADR 0021](../_internal/adr/0021-lifecycle-transactions.md)).

| Feature | Holds |
|---|---|
| `features/workspace` | The welcome screen, and the flows for creating and opening a workspace with their dialogs, including the takeover of a lock. `WorkspaceActions.tsx` is what the header holds while a workspace is open: Problems, Archive, Trash, Settings, Refresh, and Close workspace ([ADR 0034](../_internal/adr/0034-interface-before-the-first-release.md)). |
| `features/board` | `model.ts`: the board as pure functions of the summaries (columns, quick find, filters, sorting, overdue). `Board.tsx`: the columns and drag and drop ([ADR 0012](../_internal/adr/0012-drag-and-drop.md)). A column keeps the list of its cards for as long as they are the same, so that a change elsewhere on the board, a drag included, draws neither the column nor its cards again ([note](../_internal/notes/2026-12-03-smoother-dragging-on-a-large-board.md)). Cards, toolbar, and the dialog for a new issue. |
| `features/problems` | The banner and the Problems tab: one entry for a file with everything that is wrong with it, and Retry, Open in editor, Reveal in file manager, and Choose status. |
| `features/theme` | The theme switcher. |
| `features/issue` | The issue view, shown by the side panel and by a tab: title and status, the fields, the description, the updates, the attachments, and the history. `MarkdownRegion.tsx` is one text with Preview and Write, its conflict notice, and Save and Cancel; the description, every update, and the new update are each one. `MarkdownEditor.tsx` is CodeMirror in a shadow tree ([ADR 0015](../_internal/adr/0015-editor-in-a-shadow-tree.md)); `MarkdownPreview.tsx` renders Markdown under the safety rules of spec 14.4 and 14.6 and shows attached images. `History.tsx` has Activity and Versions; `history-model.ts` puts revisions into words; `DiffView.tsx` is the difference between two revisions ([ADR 0019](../_internal/adr/0019-difference-view.md)). |
| `features/lifecycle` | The Archive tab and the Trash tab with their find box (`StoredLists.tsx`), the read-only view of an archived or trashed issue with the way back, the dialog that asks for a replacement status or priority, the confirmation before a permanent deletion (`StoredIssue.tsx`), and the notice after automatic archiving. The issue view shows the read-only view in place of an issue that has left the board for the archive or the trash. |
| `features/settings` | The Settings tab (`SettingsView.tsx`): the form over the configuration with its one Save, the lists of statuses and priorities with the question that a deletion in use needs (`Options.tsx`), tags with rename and merge (`Tags.tsx`), the versions of the configuration with preview and restore (`ConfigHistory.tsx`), and the two preferences of this computer: the theme and the order of updates (`UpdatesOrderSwitcher.tsx`). `model.ts` holds what the view works out for itself: IDs for new options, what a save rewrites, the wording. |
| `features/recovery` | The banner that offers drafts found after a crash, the one that says a change is recorded and waits for a file, with Try again (`PendingChange.tsx`, spec 10.4), and the screen for a change that could not be finished when the workspace was opened (`InterruptedChange.tsx`, spec 10.5). |
| `features/prompts` | The dialog for the question that is waiting. |

Text being edited takes this path:

```mermaid
flowchart LR
  editor["Editor in the panel or the tab"] -->|every change| store["Issue store: one draft per issue and text"]
  store -->|text from elsewhere| editor
  store -->|"2 s after the last change"| draft["recovery.saveDraft: emergency draft on disk"]
  store -->|"Save: text and the hash it started from"| change["issues.applyChange"]
  change -->|saved| file["Issue file and a new revision"]
  change -->|"ISSUE_CONFLICT with the current issue"| store
  watcher["A change on disk"] -->|"issues changed"| store
```
