import { join } from "node:path"
import {
  appCalls,
  err,
  IPC_EVENTS,
  type IpcCall,
  ok,
  type Preferences,
  type ThemeChangedEvent,
  type ThemePreference,
} from "@napkid/contracts"
import { app, type BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, session } from "electron"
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

function reportInternalError(context: string, error: unknown): void {
  console.error(`[napkid] ${context}:`, error)
}

function showMenu(store: PreferencesStore): void {
  const template = buildMenuTemplate({
    platform: process.platform,
    isDevelopment,
    theme: store.current().theme,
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
  registerCalls(store)
  showMenu(store)

  mainWindow = createMainWindow({
    preloadPath: join(import.meta.dirname, "../preload/index.cjs"),
    isDevelopment,
    useDarkColors: nativeTheme.shouldUseDarkColors,
  })
  mainWindow.on("closed", () => {
    mainWindow = null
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

start().catch((error: unknown) => {
  reportInternalError("startup", error)
  dialog.showErrorBox("napkid could not start", String(error))
  app.exit(1)
})
