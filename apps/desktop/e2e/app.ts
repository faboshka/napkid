import { spawnSync } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test as base, _electron as electron, type ElectronApplication, expect, type Page } from "@playwright/test"

const appDirectory = join(import.meta.dirname, "..")

export interface RunningApp {
  readonly electron: ElectronApplication
  readonly page: Page
}

export interface LaunchOptions {
  /** Pass false to get the page while it may still be loading. Defaults to waiting for the first content. */
  readonly waitForContent?: boolean
  /**
   * For a start right after another instance on the same profile was ended. The app allows one
   * instance per profile, and what tells a new one that the old one is gone is freed a moment after
   * the old process ends. Until then a new instance leaves again at once. With this option the app is
   * started until it stays.
   */
  readonly afterAnotherInstance?: boolean
}

interface Fixtures {
  /** A fresh user-data directory, so no test sees the preferences of another or of the developer. */
  userDataDirectory: string
  /** Starts the built app on the test's user-data directory. Every instance is closed when the test ends. */
  launch: (options?: LaunchOptions) => Promise<RunningApp>
}

const STARTUP_TIMEOUT_MS = 30_000
const CLOSE_TIMEOUT_MS = 10_000
const RESTART_TIMEOUT_MS = 30_000

/**
 * Ends the app the way a crash or the Task Manager does: at once, with no chance to save or to clean
 * up. On Windows the processes that the app started would outlive it and keep its files open, so the
 * whole tree is ended there.
 */
export async function endAbruptly(app: ElectronApplication): Promise<void> {
  const main = app.process()
  const ended = new Promise<void>((resolve) => {
    main.once("exit", () => resolve())
  })
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(main.pid), "/t", "/f"])
  } else {
    main.kill("SIGKILL")
  }
  await ended
}

/**
 * Waits until the app has put something on the page.
 *
 * The first start on a CI machine can take many seconds (cold caches, a virus scanner reading the
 * runtime), several times longer than an assertion waits. How fast the app starts is not what these
 * tests check, so starting has its own limit here and the assertions keep theirs.
 */
export async function contentShown(page: Page): Promise<void> {
  await page.locator("#root > *").first().waitFor({ state: "visible", timeout: STARTUP_TIMEOUT_MS })
}

export const test = base.extend<Fixtures>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires an object pattern as the first parameter.
  userDataDirectory: async ({}, use) => {
    const directory = await mkdtemp(join(tmpdir(), "napkid-e2e-"))
    await use(directory)
    // On Windows the runtime can hold files for a moment after it exits.
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  },

  launch: async ({ userDataDirectory }, use) => {
    const started: ElectronApplication[] = []
    const start = async (options: LaunchOptions): Promise<RunningApp> => {
      const app = await electron.launch({
        args: [appDirectory, `--user-data-dir=${userDataDirectory}`],
        // Playwright emulates a light scheme unless told not to; the app has to decide the scheme itself.
        colorScheme: null,
      })
      started.push(app)
      const page = await app.firstWindow()
      if (options.waitForContent !== false) {
        await contentShown(page)
      }
      return { electron: app, page }
    }
    await use(async (options = {}) => {
      if (options.afterAnotherInstance !== true) {
        return start(options)
      }
      let running: RunningApp | undefined
      await expect(async () => {
        running = await start(options)
      }).toPass({ timeout: RESTART_TIMEOUT_MS })
      if (running === undefined) {
        throw new Error("The app did not start.")
      }
      return running
    })
    for (const app of started) {
      // An app with unsaved text asks before it closes, and a test may end right there. It gets a
      // moment to close on request, and is ended if it does not.
      let timer: NodeJS.Timeout | undefined
      const closed = app.close().then(
        () => true,
        () => true,
      )
      const waited = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), CLOSE_TIMEOUT_MS)
      })
      if (!(await Promise.race([closed, waited]))) {
        app.process().kill()
      }
      clearTimeout(timer)
    }
  },
})

export { expect } from "@playwright/test"
