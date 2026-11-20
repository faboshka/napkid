import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test as base, _electron as electron, type ElectronApplication, type Page } from "@playwright/test"

const appDirectory = join(import.meta.dirname, "..")

export interface RunningApp {
  readonly electron: ElectronApplication
  readonly page: Page
}

export interface LaunchOptions {
  /** Pass false to get the page while it may still be loading. Defaults to waiting for the first content. */
  readonly waitForContent?: boolean
}

interface Fixtures {
  /** A fresh user-data directory, so no test sees the preferences of another or of the developer. */
  userDataDirectory: string
  /** Starts the built app on the test's user-data directory. Every instance is closed when the test ends. */
  launch: (options?: LaunchOptions) => Promise<RunningApp>
}

const STARTUP_TIMEOUT_MS = 30_000
const CLOSE_TIMEOUT_MS = 10_000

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
    await use(async (options = {}) => {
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
