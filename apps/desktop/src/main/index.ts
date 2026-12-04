import { mkdirSync } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import {
  type AppCommand,
  appCalls,
  attachmentCalls,
  configHistoryCalls,
  err,
  historyCalls,
  IPC_EVENTS,
  type IpcCall,
  issueCalls,
  lifecycleCalls,
  ok,
  type OpenRecentRequestedEvent,
  type Preferences,
  recoveryCalls,
  tagCalls,
  type ThemeChangedEvent,
  type ThemePreference,
  type WorkspaceState,
  workspaceCalls,
} from "@napkid/contracts"
import { createNodeEnvironment, workspaceDirectory } from "@napkid/core"
import {
  app,
  type BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  type OpenDialogOptions,
  protocol,
  screen,
  session,
  shell,
} from "electron"
import { APP_ENTRY_URL, APP_SCHEME, isAppContentUrl } from "./app-origin"
import { createAppProtocolHandler } from "./app-protocol"
import { createAttachmentProtocolHandler, isAttachmentUrl } from "./attachment-protocol"
import { createCloseGuard } from "./close-guard"
import { type ExternalLinkDependencies, openExternalLink } from "./external-links"
import { createIpcHandler, type IpcHandlerOptions, isTrustedSender } from "./ipc/ipc-handler"
import { createLogFile, type LogFile } from "./log-file"
import { buildMenuTemplate } from "./menu"
import { pageFailureEntry } from "./page-failure"
import { openPreferencesStore, type PreferencesStore, type WindowState } from "./preferences-store"
import { buildContentSecurityPolicy } from "./security/content-security-policy"
import { hardenSession, hardenWebContents } from "./security/harden"
import { runSmokeTest } from "./smoke-test"
import { windowBackground } from "./theme"
import { createMainWindow } from "./window"
import { placeWindow } from "./window-state"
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

/** How long the window has to keep still before its place is written down. */
const WINDOW_STATE_DELAY_MS = 500

// The error code of a load that was replaced by another one before it finished.
const LOAD_ABORTED = -3

let mainWindow: BrowserWindow | null = null
let controller: WorkspaceController | null = null

// Closing waits for the window's answer while it has unsaved content (spec 12.9).
const closeGuard = createCloseGuard({
  requestClose: () => send(IPC_EVENTS.appCloseRequested),
  closeWindow: () => mainWindow?.close(),
})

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

let logFile: LogFile | null = null

/** The log of the main process (spec 12.13). It holds paths and error details, and no content of an issue. */
function logs(): LogFile {
  logFile ??= createLogFile({
    directory: join(app.getPath("userData"), "logs"),
    onFailure: (error) => console.error("[napkid] The log file cannot be written:", error),
  })
  return logFile
}

function log(level: "info" | "warn" | "error", message: string): void {
  logs().write(level, message)
  if (level !== "info") {
    console.error(`[napkid] ${level}: ${message}`)
  }
}

function reportInternalError(context: string, error: unknown): void {
  log("error", `${context}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
}

// The releases page is the one place on the web that the app knows, and it never goes there itself:
// the Help menu asks first, like a link in an issue, and hands the address to the browser (spec 14.6).
const RELEASES_URL = "https://github.com/faboshka/napkid/releases"

const linkDependencies: ExternalLinkDependencies = {
  ask: async (question) => {
    const options = {
      type: "question" as const,
      message: question.message,
      detail: question.detail,
      buttons: [...question.buttons],
      defaultId: question.cancel,
      cancelId: question.cancel,
      noLink: true,
    }
    const answer =
      mainWindow === null ? await dialog.showMessageBox(options) : await dialog.showMessageBox(mainWindow, options)
    return answer.response
  },
  open: (url) => shell.openExternal(url),
  copy: (text) => clipboard.writeText(text),
}

function openLogFolder(): void {
  // The folder is made with the first entry; it is there for certain once it has been asked for.
  const { directory } = logs()
  mkdirSync(directory, { recursive: true })
  shell.openPath(directory).then(
    (trouble) => {
      if (trouble !== "") {
        log("warn", `The log folder could not be shown: ${trouble}`)
      }
    },
    (error: unknown) => reportInternalError("open log folder", error),
  )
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
    onOpenLogFolder: openLogFolder,
    onOpenReleases: () => {
      openExternalLink(RELEASES_URL, linkDependencies).catch((error: unknown) =>
        reportInternalError("open releases page", error),
      )
    },
    // The window opens it, so that it can ask about unsaved text first and show what goes wrong.
    onOpenRecent: (key) => send(IPC_EVENTS.workspaceOpenRecentRequested, { key } satisfies OpenRecentRequestedEvent),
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
  registerCall(workspaceCalls.retryPending, () => workspaces.retryPending())
  registerCall(workspaceCalls.openProblem, (request) => workspaces.openProblem(request.path))
  registerCall(workspaceCalls.revealProblem, (request) => workspaces.revealProblem(request.path))
  registerCall(workspaceCalls.getProblems, () => workspaces.getProblems())
  registerCall(workspaceCalls.chooseStatus, (request) => workspaces.chooseStatus(request))
  registerCall(workspaceCalls.forgetRecent, (request) => workspaces.forgetRecent(request.key))
  registerCall(workspaceCalls.getConfigUsage, () => workspaces.getConfigUsage())
  registerCall(workspaceCalls.updateConfig, (request) => workspaces.updateConfig(request))
  registerCall(configHistoryCalls.list, () => workspaces.listConfigRevisions())
  registerCall(configHistoryCalls.get, (request) => workspaces.getConfigRevision(request))
  registerCall(configHistoryCalls.restore, (request) => workspaces.restoreConfigRevision(request))
  registerCall(tagCalls.list, () => workspaces.listTags())
  registerCall(tagCalls.rename, (request) => workspaces.renameTag(request))
  registerCall(tagCalls.merge, (request) => workspaces.mergeTags(request))
  registerCall(issueCalls.listActive, () => workspaces.listActive())
  registerCall(issueCalls.get, (request) => workspaces.getIssue(request.id))
  registerCall(issueCalls.create, (request) => workspaces.createIssue(request))
  registerCall(issueCalls.applyChange, (request) => workspaces.applyChange(request))
  registerCall(issueCalls.move, (request) => workspaces.moveIssue(request))
  registerCall(issueCalls.reveal, (request) => workspaces.revealIssue(request.id))
  registerCall(issueCalls.copyPath, (request) => workspaces.copyIssuePath(request.id))
  registerCall(attachmentCalls.list, (request) => workspaces.listAttachments(request.id))
  registerCall(attachmentCalls.choose, (request) => workspaces.chooseAttachments(request.id))
  registerCall(attachmentCalls.import, (request) => workspaces.importAttachments(request))
  registerCall(attachmentCalls.delete, (request) => workspaces.deleteAttachment(request))
  registerCall(attachmentCalls.reveal, (request) => workspaces.revealAttachment(request))
  registerCall(historyCalls.listRevisions, (request) => workspaces.listRevisions(request.id))
  registerCall(historyCalls.getRevision, (request) => workspaces.getRevision(request))
  registerCall(historyCalls.restoreRevision, (request) => workspaces.restoreRevision(request))
  registerCall(lifecycleCalls.archive, (request) => workspaces.archiveIssue(request.id))
  registerCall(lifecycleCalls.unarchive, (request) => workspaces.unarchiveIssue(request))
  registerCall(lifecycleCalls.trash, (request) => workspaces.trashIssue(request))
  registerCall(lifecycleCalls.restoreFromTrash, (request) => workspaces.restoreFromTrash(request))
  registerCall(lifecycleCalls.deletePermanently, (request) => workspaces.deletePermanently(request.id))
  registerCall(lifecycleCalls.emptyTrash, () => workspaces.emptyTrash())
  registerCall(lifecycleCalls.listArchived, () => workspaces.listStored("archive"))
  registerCall(lifecycleCalls.listTrashed, () => workspaces.listStored("trash"))
  registerCall(lifecycleCalls.get, (request) => workspaces.getStored(request))
  registerCall(lifecycleCalls.getTrashUsage, () => workspaces.getTrashUsage())
  registerCall(lifecycleCalls.archiveCompleted, (request) => workspaces.archiveCompleted(request))
  registerCall(recoveryCalls.listDrafts, () => workspaces.listDrafts())
  registerCall(recoveryCalls.saveDraft, (request) => workspaces.saveDraft(request))
  registerCall(recoveryCalls.discardDraft, (request) => workspaces.discardDraft(request))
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
      if (request.key === "theme") {
        return ok(await setTheme(store, request.value))
      }
      const current = store.current()
      await store.write(
        request.key === "panelWidth"
          ? { ...current, panelWidth: request.value }
          : { ...current, updatesOrder: request.value },
      )
      return ok(store.current())
    } catch (error) {
      reportInternalError("setPreference", error)
      return err("INTERNAL_ERROR", "The preference could not be saved.")
    }
  })
  registerCall(appCalls.openExternalLink, (request) => openExternalLink(request.url, linkDependencies))
  registerCall(appCalls.setCloseGuard, (request) => {
    closeGuard.arm(request.armed)
    return ok(null)
  })
  registerCall(appCalls.answerCloseRequest, (request) => {
    closeGuard.answer(request.proceed)
    return ok(null)
  })
  registerCall(appCalls.reportPageFailure, (request) => {
    log("error", pageFailureEntry(request))
    return ok(null)
  })
}

async function start(): Promise<void> {
  await app.whenReady()
  const smokeTestResultPath = app.commandLine.getSwitchValue("smoke-test")
  const smokeTestFolder = smokeTestResultPath === "" ? "" : app.commandLine.getSwitchValue("smoke-workspace")
  log("info", `${app.getName()} ${app.getVersion()} started on ${process.platform} ${process.arch}`)
  app.setAboutPanelOptions({ applicationName: app.getName(), applicationVersion: app.getVersion() })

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
  const serveApp = createAppProtocolHandler({
    rendererDir: join(import.meta.dirname, "../renderer"),
    contentSecurityPolicy: buildContentSecurityPolicy(null),
  })
  // Attachment images have a host of their own on the app's scheme: another origin than the pages.
  const serveAttachment = createAttachmentProtocolHandler({
    read: (target) => controller?.readAttachment(target) ?? Promise.resolve(null),
  })
  protocol.handle(APP_SCHEME, (request) =>
    isAttachmentUrl(request.url) ? serveAttachment(request) : serveApp(request),
  )
  const environment = createNodeEnvironment({ appVersion: app.getVersion(), log })
  const workspaces = createWorkspaceController({
    environment,
    preferences: store,
    openDirectory: (path) => workspaceDirectory(path, environment),
    chooseFolder: async () => {
      // The packaged smoke test names the folder it would have picked: nobody is there to pick one.
      if (smokeTestFolder !== "") {
        return smokeTestFolder
      }
      const options: OpenDialogOptions = { properties: ["openDirectory", "createDirectory"] }
      const result =
        mainWindow === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(mainWindow, options)
      return result.canceled ? null : (result.filePaths[0] ?? null)
    },
    chooseFiles: async () => {
      const options: OpenDialogOptions = { properties: ["openFile", "multiSelections"] }
      const result =
        mainWindow === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(mainWindow, options)
      return result.canceled ? [] : result.filePaths
    },
    sourceFile: async (path) => {
      const found = await stat(path)
      if (!found.isFile()) {
        throw new Error("Not a regular file.")
      }
      return { size: found.size, read: async () => new Uint8Array(await readFile(path)) }
    },
    confirmLargeFile: async (name, bytes) => {
      const options = {
        type: "question" as const,
        message: `Attach "${name}"?`,
        detail: `The file is ${Math.round(bytes / (1024 * 1024))} MB. It will be copied into the workspace.`,
        buttons: ["Attach", "Skip"],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      }
      const answer =
        mainWindow === null ? await dialog.showMessageBox(options) : await dialog.showMessageBox(mainWindow, options)
      return answer.response === 0
    },
    revealPath: (path) => shell.showItemInFolder(path),
    openPath: (path) => shell.openPath(path),
    copyText: (text) => clipboard.writeText(text),
    onStateChanged: (state) => {
      showTitle(state)
      showMenu(store)
      send(IPC_EVENTS.workspaceChanged, state)
    },
    onIssuesChanged: (event) => send(IPC_EVENTS.issuesChanged, event),
    onProblemsChanged: () => send(IPC_EVENTS.workspaceProblemsChanged),
    onAttachmentsChanged: (event) => send(IPC_EVENTS.attachmentsChanged, event),
    onLifecycleChanged: (event) => send(IPC_EVENTS.lifecycleChanged, event),
    onBulkProgress: (event) => send(IPC_EVENTS.workspaceBulkProgress, event),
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
    placement: placeWindow(
      store.windowState(),
      screen.getAllDisplays().map((display) => display.workArea),
    ),
    // Windows and macOS take the icon from the app itself. A build that is not packaged has none to give.
    iconPath: process.platform === "linux" && app.isPackaged ? join(process.resourcesPath, "icon.png") : null,
  })
  mainWindow.on("closed", () => {
    mainWindow = null
  })
  // Where the window is and how large is kept for the next start (spec 12.13): a moment after the
  // user stopped moving it, and once more when it closes.
  let rememberSoon: NodeJS.Timeout | undefined
  const rememberWindow = async (window: BrowserWindow): Promise<void> => {
    const bounds = window.getNormalBounds()
    const now: WindowState = {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      maximized: window.isMaximized(),
    }
    if (JSON.stringify(now) !== JSON.stringify(store.windowState())) {
      await store.writeWindowState(now).catch((error: unknown) => reportInternalError("remember the window", error))
    }
  }
  const windowChanged = (): void => {
    clearTimeout(rememberSoon)
    rememberSoon = setTimeout(() => {
      if (mainWindow !== null && !mainWindow.isDestroyed()) {
        void rememberWindow(mainWindow)
      }
    }, WINDOW_STATE_DELAY_MS)
  }
  mainWindow.on("resize", windowChanged)
  mainWindow.on("move", windowChanged)
  mainWindow.on("maximize", windowChanged)
  mainWindow.on("unmaximize", windowChanged)
  // Other programs may have changed files while the window was in the background (spec 11.3).
  mainWindow.on("focus", () => {
    workspaces.refresh().catch((error: unknown) => reportInternalError("refresh on focus", error))
  })
  // The workspace is closed, and its lock released, before the window goes (spec 10.8).
  let closing = false
  mainWindow.on("close", (event) => {
    if (closing) {
      return
    }
    if (closeGuard.intercept()) {
      event.preventDefault()
      return
    }
    if (mainWindow === null) {
      return
    }
    // The window waits for what has to be on disk before it goes: the workspace is closed, and the
    // place of the window is kept, read now while there still is a window to ask.
    event.preventDefault()
    closing = true
    clearTimeout(rememberSoon)
    // Whatever became of the two, the window goes: it must never be left open with nobody to close it.
    const closeForGood = (): void => {
      mainWindow?.close()
    }
    Promise.all([
      rememberWindow(mainWindow),
      workspaces.state().workspace === null
        ? null
        : workspaces.close().catch((error: unknown) => reportInternalError("close workspace", error)),
    ]).then(closeForGood, closeForGood)
  })
  // A page that loads anew, is gone, or hangs cannot answer a close request, so none is asked of it.
  mainWindow.webContents.on("did-start-loading", () => closeGuard.reset())
  mainWindow.webContents.on("render-process-gone", () => closeGuard.reset())
  mainWindow.on("unresponsive", () => closeGuard.reset())
  const loaded = mainWindow.loadURL(devServerUrl ?? APP_ENTRY_URL)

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

// What ends the main process, or goes unanswered in it, is in the log afterwards. Neither listener
// changes what the runtime does about it.
process.on("uncaughtExceptionMonitor", (error) => {
  logs().write("error", `uncaught: ${error.stack ?? error.message}`)
})
process.on("unhandledRejection", (reason) => reportInternalError("unhandled rejection", reason))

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
