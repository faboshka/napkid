import { join } from "node:path"
import {
  type AppCommand,
  appCalls,
  err,
  IPC_EVENTS,
  type IpcCall,
  issueCalls,
  ok,
  type Preferences,
  type ThemeChangedEvent,
  type ThemePreference,
  type WorkspaceState,
  workspaceCalls,
} from "@napkid/contracts"
import { createNodeEnvironment, workspaceDirectory } from "@napkid/core"
import {
  app,
  type BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  type OpenDialogOptions,
  protocol,
  session,
} from "electron"
import { APP_ENTRY_URL, APP_SCHEME, isAppContentUrl } from "./app-origin"
import { createAppProtocolHandler } from "./app-protocol"
import { createIpcHandler, type IpcHandlerOptions, isTrustedSender } from "./ipc/ipc-handler"
import { buildMenuTemplate } from "./menu"
import { openPreferencesStore, type PreferencesStore } from "./preferences-store"
import { buildContentSecurityPolicy } from "./security/content-security-policy"
import { hardenSession, hardenWebContents } from "./security/harden"
import { runSmokeTest } from "./smoke-test"
import { windowBackground } from "./theme"
import { createMainWindow } from "./window"
import { createWorkspaceController, type WorkspaceController } from "./workspace-controller"

const isDevelopment = import.meta.env.DEV
// Only a development build knows a development server, so only it can relax anything for one.
const devServerUrl = isDevelopment ? (process.env.ELECTRON_RENDERER_URL ?? null) : null

// Background services of the runtime that would contact the network on their own (spec 14.3).
const OFFLINE_SWITCHES = [
  "disable-background-networking",
  "disable-component-update",
  "disable-domain-reliability",
  "no-pings",
]

// The error code of a load that was replaced by another one before it finished.
const LOAD_ABORTED = -3

let mainWindow: BrowserWindow | null = null
let controller: WorkspaceController | null = null

function send(channel: string, payload?: unknown): void {
  mainWindow?.webContents.send(channel, payload)
}

/** The renderer runs the dialogs of these flows, so a menu item asks it to start one. */
function sendCommand(command: AppCommand): void {
  if (command === "refresh") {
    controller?.refresh().catch((error: unknown) => reportInternalError("refresh", error))
    return
  }
  send(IPC_EVENTS.appCommand, command)
}

function reportInternalError(context: string, error: unknown): void {
  console.error(`[napkid] ${context}:`, error)
}

function showMenu(store: PreferencesStore): void {
  const template = buildMenuTemplate({
    platform: process.platform,
    isDevelopment,
    theme: store.current().theme,
    workspaceOpen: (controller?.state().workspace ?? null) !== null,
    recent: (controller?.state().recent ?? []).map((entry) => ({
      key: entry.key,
      label: entry.parent === "" ? entry.name : `${entry.name} (${entry.parent}/${entry.folder})`,
    })),
    onCommand: sendCommand,
    onOpenRecent: (key) => {
      controller?.open({ recentKey: key }).then(
        (result) => {
          if (!result.ok) {
            dialog.showErrorBox("The workspace could not be opened", result.error.message)
          }
        },
        (error: unknown) => reportInternalError("open recent", error),
      )
    },
    onThemeSelected: (theme) => {
      setTheme(store, theme).catch((error: unknown) => {
        reportInternalError("theme menu", error)
        // The menu has already moved its mark; put it back on the theme that is still in effect.
        showMenu(store)
        dialog.showErrorBox("The theme could not be changed", "The preference could not be saved.")
      })
    },
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function applyTheme(store: PreferencesStore): void {
  const { theme } = store.current()
  // The pages style themselves from the color scheme, so this one assignment switches them and the native surfaces.
  nativeTheme.themeSource = theme
  showMenu(store)
  mainWindow?.setBackgroundColor(windowBackground(nativeTheme.shouldUseDarkColors))
  mainWindow?.webContents.send(IPC_EVENTS.appThemeChanged, { theme } satisfies ThemeChangedEvent)
}

async function setTheme(store: PreferencesStore, theme: ThemePreference): Promise<Preferences> {
  await store.write({ ...store.current(), theme })
  applyTheme(store)
  return store.current()
}

function registerCall<Request, Response>(
  call: IpcCall<Request, Response>,
  handle: IpcHandlerOptions<Request, Response>["handle"],
): void {
  const handler = createIpcHandler({ call, handle, reportInternalError })
  ipcMain.handle(call.channel, (event, ...args: unknown[]) => {
    const frame = event.senderFrame
    const sender =
      frame === null
        ? null
        : {
            isMainWindow: event.sender === mainWindow?.webContents,
            isTopFrame: frame.parent === null,
            frameUrl: frame.url,
          }
    return handler(
      isTrustedSender(sender, (url) => isAppContentUrl(url, devServerUrl)),
      args,
    )
  })
}

function showTitle(state: WorkspaceState): void {
  const name = state.workspace?.config.workspace.name
  mainWindow?.setTitle(name === undefined ? app.getName() : `${name} - ${app.getName()}`)
}

function registerWorkspaceCalls(workspaces: WorkspaceController): void {
  registerCall(workspaceCalls.getState, () => ok(workspaces.state()))
  registerCall(workspaceCalls.chooseFolder, () => workspaces.chooseFolder())
  registerCall(workspaceCalls.create, (request) => workspaces.create(request))
  registerCall(workspaceCalls.open, (request) => workspaces.open(request))
  registerCall(workspaceCalls.close, () => workspaces.close())
  registerCall(workspaceCalls.refresh, () => workspaces.refresh())
  registerCall(workspaceCalls.getProblems, () => workspaces.getProblems())
  registerCall(workspaceCalls.chooseStatus, (request) => workspaces.chooseStatus(request))
  registerCall(workspaceCalls.forgetRecent, (request) => workspaces.forgetRecent(request.key))
  registerCall(issueCalls.listActive, () => workspaces.listActive())
  registerCall(issueCalls.get, (request) => workspaces.getIssue(request.id))
  registerCall(issueCalls.create, (request) => workspaces.createIssue(request))
  registerCall(issueCalls.applyChange, (request) => workspaces.applyChange(request))
  registerCall(issueCalls.move, (request) => workspaces.moveIssue(request))
}

function registerCalls(store: PreferencesStore): void {
  registerCall(appCalls.getInfo, () => {
    const { platform } = process
    if (platform !== "win32" && platform !== "darwin" && platform !== "linux") {
      return err("INTERNAL_ERROR", `Unsupported platform: ${platform}`)
    }
    return ok({ name: app.getName(), version: app.getVersion(), platform })
  })
  registerCall(appCalls.getPreferences, () => ok(store.current()))
  registerCall(appCalls.setPreference, async (request) => {
    try {
      return ok(await setTheme(store, request.value))
    } catch (error) {
      reportInternalError("setPreference", error)
      return err("INTERNAL_ERROR", "The preference could not be saved.")
    }
  })
}

async function start(): Promise<void> {
  await app.whenReady()

  const store = await openPreferencesStore(app.getPath("userData"))
  nativeTheme.themeSource = store.current().theme
  nativeTheme.on("updated", () => {
    mainWindow?.setBackgroundColor(windowBackground(nativeTheme.shouldUseDarkColors))
  })

  hardenSession(
    session.defaultSession,
    { devServerUrl, allowDevTools: isDevelopment },
    devServerUrl === null ? null : buildContentSecurityPolicy(devServerUrl),
  )
  protocol.handle(
    APP_SCHEME,
    createAppProtocolHandler({
      rendererDir: join(import.meta.dirname, "../renderer"),
      contentSecurityPolicy: buildContentSecurityPolicy(null),
    }),
  )
  const environment = createNodeEnvironment({
    appVersion: app.getVersion(),
    log: (level, message) => {
      if (level !== "info") {
        console.error(`[napkid] ${level}: ${message}`)
      }
    },
  })
  const workspaces = createWorkspaceController({
    environment,
    preferences: store,
    openDirectory: (path) => workspaceDirectory(path, environment),
    chooseFolder: async () => {
      const options: OpenDialogOptions = { properties: ["openDirectory", "createDirectory"] }
      const result =
        mainWindow === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(mainWindow, options)
      return result.canceled ? null : (result.filePaths[0] ?? null)
    },
    onStateChanged: (state) => {
      showTitle(state)
      showMenu(store)
      send(IPC_EVENTS.workspaceChanged, state)
    },
    onIssuesChanged: (event) => send(IPC_EVENTS.issuesChanged, event),
    onProblemsChanged: () => send(IPC_EVENTS.workspaceProblemsChanged),
    onStopped: (event) => send(IPC_EVENTS.workspaceStopped, event),
  })
  controller = workspaces
  registerCalls(store)
  registerWorkspaceCalls(workspaces)
  showMenu(store)

  mainWindow = createMainWindow({
    preloadPath: join(import.meta.dirname, "../preload/index.cjs"),
    isDevelopment,
    useDarkColors: nativeTheme.shouldUseDarkColors,
  })
  mainWindow.on("closed", () => {
    mainWindow = null
  })
  // Other programs may have changed files while the window was in the background (spec 11.3).
  mainWindow.on("focus", () => {
    workspaces.refresh().catch((error: unknown) => reportInternalError("refresh on focus", error))
  })
  // The workspace is closed, and its lock released, before the window goes (spec 10.8).
  let closing = false
  mainWindow.on("close", (event) => {
    if (closing || workspaces.state().workspace === null) {
      return
    }
    event.preventDefault()
    closing = true
    workspaces
      .close()
      .catch((error: unknown) => reportInternalError("close workspace", error))
      .finally(() => mainWindow?.close())
  })
  const loaded = mainWindow.loadURL(devServerUrl ?? APP_ENTRY_URL)

  const smokeTestResultPath = app.commandLine.getSwitchValue("smoke-test")
  if (smokeTestResultPath !== "") {
    runSmokeTest(app, mainWindow, loaded, smokeTestResultPath)
    return
  }
  // A load that fails is reported by the event below. The promise also rejects when a reload replaces
  // a load that is still running, which is not a failure.
  loaded.catch(() => undefined)
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, _url, isMainFrame) => {
    if (isMainFrame && errorCode !== LOAD_ABORTED) {
      reportInternalError("page load", `${errorCode} ${errorDescription}`)
      dialog.showErrorBox("napkid could not show its window", errorDescription)
    }
  })
}

// Must happen before the app is ready: the scheme behaves like https, with a real origin for the policy to name.
protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { standard: true, secure: true } }])
app.enableSandbox()
for (const name of OFFLINE_SWITCHES) {
  app.commandLine.appendSwitch(name)
}
hardenWebContents(app, devServerUrl)
// One window; closing it quits the app on every platform (spec 12.1).
app.on("window-all-closed", () => app.quit())

// One instance per user (spec 10.8): a second start hands over to the first and ends.
if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    if (mainWindow !== null) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore()
      }
      mainWindow.focus()
    }
  })
  start().catch((error: unknown) => {
    reportInternalError("startup", error)
    dialog.showErrorBox("napkid could not start", String(error))
    app.exit(1)
  })
} else {
  app.quit()
}
