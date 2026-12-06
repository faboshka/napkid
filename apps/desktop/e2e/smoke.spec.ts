import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import packageManifest from "../package.json" with { type: "json" }
import { contentShown, expect, type RunningApp, test } from "./app"

const APP_ORIGIN = "napkid://app/"
const LIGHT_BACKGROUND = "rgb(255, 255, 255)"
const DARK_BACKGROUND = "rgb(15, 17, 21)"

const pageBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const prefersDark = (page: Page) => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches)
const themeSource = (app: RunningApp) => app.electron.evaluate(({ nativeTheme }) => nativeTheme.themeSource)
const windowBackground = async (app: RunningApp) => {
  const color = await app.electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.getBackgroundColor(),
  )
  return color?.toLowerCase()
}

test("INV-11: the page has no Node.js access and sees only the intended API", async ({ launch }) => {
  const { page } = await launch()
  await expect(page.getByRole("heading", { name: "napkid" })).toBeVisible()
  expect(page.url()).toBe(`${APP_ORIGIN}index.html`)

  const globals = await page.evaluate(() => ({
    require: typeof require,
    process: typeof process,
    module: typeof module,
    Buffer: typeof Buffer,
    global: typeof global,
    ipcRenderer: "ipcRenderer" in window,
    electron: "electron" in window,
  }))
  expect(globals).toEqual({
    require: "undefined",
    process: "undefined",
    module: "undefined",
    Buffer: "undefined",
    global: "undefined",
    ipcRenderer: false,
    electron: false,
  })

  // The whole surface, by name: anything that appears here without being added on purpose is a leak.
  const api = await page.evaluate(() => ({
    groups: Object.fromEntries(
      Object.entries(window.napkid).map(([group, members]) => [group, Object.keys(members).sort()]),
    ),
    functionsOnly: Object.values(window.napkid).every((members) =>
      Object.values(members).every((member) => typeof member === "function"),
    ),
    frozen: Object.isFrozen(window.napkid) && Object.values(window.napkid).every((members) => Object.isFrozen(members)),
  }))
  expect(api).toEqual({
    groups: {
      app: [
        "answerCloseRequest",
        "getInfo",
        "getPreferences",
        "onCloseRequested",
        "onCommand",
        "onThemeChanged",
        "openExternalLink",
        "reportPageFailure",
        "setCloseGuard",
        "setPreference",
      ],
      workspace: [
        "chooseFolder",
        "chooseStatus",
        "close",
        "create",
        "forgetRecent",
        "getConfigUsage",
        "getProblems",
        "getState",
        "onBulkProgress",
        "onChanged",
        "onOpenRecentRequested",
        "onProblemsChanged",
        "onStopped",
        "open",
        "openProblem",
        "refresh",
        "retryPending",
        "revealProblem",
        "updateConfig",
      ],
      issues: ["applyChange", "copyPath", "create", "get", "listActive", "move", "onChanged", "reveal"],
      attachments: ["choose", "delete", "importFiles", "list", "onChanged", "reveal"],
      history: ["getRevision", "listRevisions", "restoreRevision"],
      lifecycle: [
        "archive",
        "archiveCompleted",
        "deletePermanently",
        "emptyTrash",
        "get",
        "getTrashUsage",
        "listArchived",
        "listTrashed",
        "onChanged",
        "restoreFromTrash",
        "trash",
        "unarchive",
      ],
      configHistory: ["get", "list", "restore"],
      tags: ["list", "merge", "rename"],
      recovery: ["discardDraft", "listDrafts", "saveDraft"],
    },
    functionsOnly: true,
    frozen: true,
  })
})

test("IPC works through the preload API and rejects invalid input", async ({ launch }) => {
  const { page } = await launch()

  const info = await page.evaluate(() => window.napkid.app.getInfo())
  expect(info).toEqual({
    ok: true,
    data: { name: "napkid", version: packageManifest.version, platform: process.platform },
  })
  await expect(page.getByText(`Version ${packageManifest.version}`)).toBeVisible()

  const invalid = await page.evaluate(() => {
    // The page is untrusted input for the main process; the assertion lets the test send what the types forbid.
    const request = { key: "theme", value: "purple" } as unknown as Parameters<
      typeof window.napkid.app.setPreference
    >[0]
    return window.napkid.app.setPreference(request)
  })
  expect(invalid).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } })
  await expect(page.getByRole("radio", { name: "System" })).toBeChecked()
})

test("INV-11: nothing leaves the machine", async ({ launch }) => {
  const app = await launch()
  const { page } = app
  await expect(page.getByRole("heading", { name: "napkid" })).toBeVisible()
  const requested: string[] = []
  // What became of each request to anywhere but the app itself.
  const outbound = new Map<string, string>()
  page.on("request", (request) => {
    requested.push(request.url())
    if (!request.url().startsWith(APP_ORIGIN)) {
      outbound.set(request.url(), "sent")
    }
  })
  page.on("requestfailed", (request) => {
    if (outbound.has(request.url())) {
      outbound.set(request.url(), request.failure()?.errorText ?? "failed")
    }
  })

  // Loading again with the listener attached records every request the page makes while it starts.
  await page.reload()
  await expect(page.getByRole("heading", { name: "napkid" })).toBeVisible()
  expect(requested.length).toBeGreaterThan(0)
  expect([...outbound]).toEqual([])

  // The address cannot resolve, so even a failure of the test sends nothing anywhere.
  const attempts = await page.evaluate(async () => {
    const blocked: string[] = []
    document.addEventListener("securitypolicyviolation", (event) => blocked.push(event.effectiveDirective))
    const fetched = await fetch("https://napkid.invalid/data").then(
      () => "loaded",
      () => "failed",
    )
    const image = await new Promise<string>((resolve) => {
      const element = new Image()
      element.onload = () => resolve("loaded")
      element.onerror = () => resolve("failed")
      element.src = "https://napkid.invalid/pixel.png"
    })
    const opened = window.open("https://napkid.invalid/") === null ? "denied" : "opened"
    return { fetched, image, opened, blocked: blocked.sort() }
  })
  expect(attempts).toEqual({
    fetched: "failed",
    image: "failed",
    opened: "denied",
    blocked: ["connect-src", "img-src"],
  })
  expect(app.electron.windows()).toHaveLength(1)

  // A request that the page's policy does not cover still stops at the session's request filter.
  const fromMain = await app.electron.evaluate(({ net }) =>
    net.fetch("https://napkid.invalid/").then(
      () => "loaded",
      (error: unknown) => String(error),
    ),
  )
  expect(fromMain).toContain("ERR_BLOCKED_BY_CLIENT")

  // The only trace of the attempts is the image, stopped by the policy before anything was sent.
  await expect.poll(() => [...outbound]).toEqual([["https://napkid.invalid/pixel.png", "csp"]])

  // Last, because the test driver keeps waiting for a navigation that the app has cancelled.
  const navigation = app.electron.evaluate(
    ({ BrowserWindow }) =>
      new Promise<{ url: string; prevented: boolean }>((resolve) => {
        // The app registered its own listener first, so by now it has decided.
        BrowserWindow.getAllWindows()[0]?.webContents.once("will-navigate", (event) =>
          resolve({ url: event.url, prevented: event.defaultPrevented }),
        )
      }),
  )
  await page.evaluate(() => {
    window.location.href = "https://napkid.invalid/"
  })
  expect(await navigation).toEqual({ url: "https://napkid.invalid/", prevented: true })
  const shownUrl = await app.electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.webContents.getURL(),
  )
  expect(shownUrl).toBe(`${APP_ORIGIN}index.html`)
})

test("INV-11: the page can load no script, style, or frame from elsewhere, evaluate no text as code, and open no socket", async ({
  launch,
}) => {
  const app = await launch()
  const { page } = app
  await expect(page.getByRole("heading", { name: "napkid" })).toBeVisible()

  const attempts = await page.evaluate(async () => {
    const blocked: string[] = []
    document.addEventListener("securitypolicyviolation", (event) => blocked.push(event.effectiveDirective))
    const ended = (element: HTMLElement) =>
      new Promise<string>((resolve) => {
        element.addEventListener("load", () => resolve("loaded"))
        element.addEventListener("error", () => resolve("failed"))
        document.head.append(element)
      })

    const script = document.createElement("script")
    script.src = "https://napkid.invalid/code.js"
    const sheet = document.createElement("link")
    sheet.rel = "stylesheet"
    sheet.href = "https://napkid.invalid/look.css"
    const loaded = { script: await ended(script), sheet: await ended(sheet) }

    // Script that is written into the page does not run either, and text is not turned into code.
    const inline = document.createElement("script")
    inline.textContent = "window.napkidRan = true"
    document.head.append(inline)
    let evaluated: string
    try {
      evaluated = String(new Function("return 'ran'")())
    } catch (error) {
      evaluated = error instanceof Error ? error.name : "refused"
    }

    const frame = document.createElement("iframe")
    frame.src = "https://napkid.invalid/page.html"
    document.body.append(frame)
    const socket = await new Promise<string>((resolve) => {
      try {
        const opened = new WebSocket("wss://napkid.invalid/socket")
        opened.addEventListener("open", () => resolve("opened"))
        opened.addEventListener("error", () => resolve("failed"))
      } catch {
        resolve("refused")
      }
    })
    // The policy reports a frame it stopped a moment after it was added.
    await new Promise((resolve) => setTimeout(resolve, 200))
    return { ...loaded, evaluated, ran: "napkidRan" in window, socket, blocked: [...new Set(blocked)].sort() }
  })
  expect(attempts).toEqual({
    script: "failed",
    sheet: "failed",
    evaluated: "EvalError",
    ran: false,
    socket: expect.stringMatching(/^(failed|refused)$/),
    blocked: ["connect-src", "frame-src", "script-src", "script-src-elem", "style-src-elem"],
  })
  // No page came into being for the frame, and no second window.
  expect(await app.electron.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(1)
})

test("INV-11: the page is refused every permission, cannot embed another page, and has no developer tools", async ({
  launch,
}) => {
  const app = await launch()
  const { page } = app
  await expect(page.getByRole("heading", { name: "napkid" })).toBeVisible()

  const permissions = await page.evaluate(async () => {
    const names = ["geolocation", "notifications", "camera", "microphone", "clipboard-read"]
    const states: Record<string, string> = {}
    for (const name of names) {
      // Some of these names are newer than the type that lists them.
      states[name] = (await navigator.permissions.query({ name: name as PermissionName })).state
    }
    return { states, notification: await Notification.requestPermission() }
  })
  expect(permissions).toEqual({
    states: {
      geolocation: "denied",
      notifications: "denied",
      camera: "denied",
      microphone: "denied",
      "clipboard-read": "denied",
    },
    notification: "denied",
  })

  // The tag for an embedded page is switched off: what the page makes of it is an element like any unknown one.
  const embedded = await page.evaluate(async () => {
    const view = document.createElement("webview")
    view.setAttribute("src", "https://napkid.invalid/")
    document.body.append(view)
    await new Promise((resolve) => setTimeout(resolve, 200))
    return "getWebContentsId" in view
  })
  expect(embedded).toBe(false)
  expect(await app.electron.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(1)

  // A release build has no developer tools to open, whoever asks.
  const tools = await app.electron.evaluate(async ({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents
    contents?.openDevTools()
    await new Promise((resolve) => setTimeout(resolve, 300))
    return contents?.isDevToolsOpened()
  })
  expect(tools).toBe(false)
})

test("scenario S: the theme is stored, is in place when the app starts, and follows the system live", async ({
  launch,
  userDataDirectory,
}) => {
  // The file holds more than the theme, such as where the window was. Here it is asked for the theme.
  const storedTheme = async () => {
    const stored: unknown = JSON.parse(await readFile(join(userDataDirectory, "preferences.json"), "utf8"))
    return typeof stored === "object" && stored !== null && "format" in stored && "theme" in stored
      ? { format: stored.format, theme: stored.theme }
      : stored
  }

  const first = await launch()
  await expect(first.page.getByRole("radio", { name: "System" })).toBeChecked()
  expect(await themeSource(first)).toBe("system")

  await first.page.getByRole("radio", { name: "Dark" }).click()
  await expect(first.page.getByRole("radio", { name: "Dark" })).toBeChecked()
  expect(await prefersDark(first.page)).toBe(true)
  expect(await pageBackground(first.page)).toBe(DARK_BACKGROUND)
  expect(await windowBackground(first)).toBe("#0f1115")
  expect(await storedTheme()).toEqual({ format: 1, theme: "dark" })
  await first.electron.close()

  // After a restart the dark scheme is set before the window exists, so the first paint is already dark.
  const second = await launch()
  expect(await themeSource(second)).toBe("dark")
  expect(await windowBackground(second)).toBe("#0f1115")
  expect(await prefersDark(second.page)).toBe(true)
  expect(await pageBackground(second.page)).toBe(DARK_BACKGROUND)
  await expect(second.page.getByRole("radio", { name: "Dark" })).toBeChecked()

  // The View menu changes the same preference, and the page follows.
  await second.electron.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById("theme-light")?.click())
  await expect(second.page.getByRole("radio", { name: "Light" })).toBeChecked()
  expect(await pageBackground(second.page)).toBe(LIGHT_BACKGROUND)
  expect(await storedTheme()).toEqual({ format: 1, theme: "light" })

  // With System chosen the page follows the operating system, here stood in for by the emulated scheme.
  await second.page.getByRole("radio", { name: "System" }).click()
  await expect(second.page.getByRole("radio", { name: "System" })).toBeChecked()
  expect(await themeSource(second)).toBe("system")
  await second.page.emulateMedia({ colorScheme: "dark" })
  expect(await pageBackground(second.page)).toBe(DARK_BACKGROUND)
  await second.page.emulateMedia({ colorScheme: "light" })
  expect(await pageBackground(second.page)).toBe(LIGHT_BACKGROUND)
})

test("closing the window quits the app", async ({ launch }) => {
  const app = await launch()
  await expect(app.page.getByRole("heading", { name: "napkid" })).toBeVisible()
  const closed = app.electron.waitForEvent("close")
  await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await closed
})

test("a reload while the page is still loading does not stop the app", async ({ launch }) => {
  const { page } = await launch({ waitForContent: false })
  // Regression: the interrupted first load used to be treated as a failed start.
  await page.reload()
  await contentShown(page)
  await expect(page.getByRole("heading", { name: "napkid" })).toBeVisible()
  expect(await page.evaluate(() => window.napkid.app.getInfo())).toMatchObject({ ok: true })
})
