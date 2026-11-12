import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test as base, _electron as electron, type ElectronApplication, type Page } from "@playwright/test"

const appDirectory = join(import.meta.dirname, "..")

export interface RunningApp {
  readonly electron: ElectronApplication
  readonly page: Page
}

interface Fixtures {
  /** A fresh user-data directory, so no test sees the preferences of another or of the developer. */
  userDataDirectory: string
  /** Starts the built app on the test's user-data directory. Every instance is closed when the test ends. */
  launch: () => Promise<RunningApp>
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
    await use(async () => {
      const app = await electron.launch({
        args: [appDirectory, `--user-data-dir=${userDataDirectory}`],
        // Playwright emulates a light scheme unless told not to; the app has to decide the scheme itself.
        colorScheme: null,
      })
      started.push(app)
      return { electron: app, page: await app.firstWindow() }
    })
    for (const app of started) {
      await app.close().catch(() => undefined)
    }
  },
})

export { expect } from "@playwright/test"
