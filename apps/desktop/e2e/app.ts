import { type ChildProcess, spawnSync } from "node:child_process"
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  test as base,
  _electron as electron,
  type ElectronApplication,
  expect,
  type Page,
  type TestInfo,
} from "@playwright/test"

const appDirectory = join(import.meta.dirname, "..")
// What the runtime loads before the app, so that a test's first call cannot break the app's first page.
const beforeTheApp = join(import.meta.dirname, "before-the-app.cjs")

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
// An app that runs answers a question in a moment. One that has not after this long is not going to.
const ANSWER_TIMEOUT_MS = 30_000

const NO_ANSWER = Symbol("no answer")

/** What the promise resolves to, or `NO_ANSWER` when it has not settled in the time given. */
async function within<T>(milliseconds: number, promise: Promise<T>): Promise<T | typeof NO_ANSWER> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<typeof NO_ANSWER>((resolve) => {
    timer = setTimeout(() => resolve(NO_ANSWER), milliseconds)
  })
  try {
    return await Promise.race([promise, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Resolves when the main process of an app has ended, at once if it already has. */
function ended(main: ChildProcess): Promise<void> {
  return new Promise<void>((resolve) => {
    if (main.exitCode !== null || main.signalCode !== null) {
      resolve()
    } else {
      main.once("exit", () => resolve())
    }
  })
}

/**
 * Ends the app the way a crash or the Task Manager does: at once, with no chance to save or to clean
 * up. On Windows the processes that the app started would outlive it and keep its files open, so the
 * whole tree is ended there.
 */
export async function endAbruptly(app: ElectronApplication): Promise<void> {
  await endTree(app.process())
}

async function endTree(main: ChildProcess): Promise<void> {
  const gone = ended(main)
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(main.pid), "/t", "/f"])
  } else {
    main.kill("SIGKILL")
  }
  await gone
}

/** An address that needs no network: the app's own scheme, or content that the page already holds. */
const LOCAL_ADDRESS = /^(?:napkid|blob|data|about):/

/**
 * Makes the app keep a list of the requests that its session sends on, for the rest of its run. A
 * request that the app's own filter cancels is not sent on and so is not listed, and one that the
 * content policy of the page stops never gets that far (spec 18.6).
 */
async function recordRequests(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ session }) => {
    const sent: string[] = []
    Object.assign(globalThis, { napkidSentRequests: sent })
    session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
      sent.push(details.url)
      callback({})
    })
  })
}

/**
 * The requests that left for somewhere else; `null` when the app is not there to be asked any more,
 * and `NO_ANSWER` when it is there and says nothing. A main process that waits inside a call of the
 * system, as for a box that nobody closes, answers no question, and the test would wait with it
 * until its own time is up (docs/_internal/notes/2026-12-05-an-app-that-showed-nothing-and-did-not-answer.md).
 */
function outboundRequests(app: ElectronApplication): Promise<string[] | null | typeof NO_ANSWER> {
  const asked = app
    .evaluate(() => (globalThis as unknown as { napkidSentRequests?: string[] }).napkidSentRequests ?? [])
    .then(
      (sent) => sent.filter((url) => !LOCAL_ADDRESS.test(url)),
      () => null,
    )
  return within(ANSWER_TIMEOUT_MS, asked)
}

const SILENT_APP =
  `The main process of the app gave no answer for ${ANSWER_TIMEOUT_MS / 1000} seconds when the test ended, ` +
  "and was ended. Its log and what it wrote to its output are kept with the test."

/**
 * Keeps with a test that failed what the app itself said: its log, which would go with the profile
 * folder, and what its processes wrote to their output while the test had them. The app writes its
 * own errors to both (spec 12.13).
 */
async function keepWhatTheAppSaid(testInfo: TestInfo, userDataDirectory: string, output: string): Promise<void> {
  const log = join(userDataDirectory, "logs", "napkid.log")
  const isThere = await stat(log).then(
    () => true,
    () => false,
  )
  if (isThere) {
    await testInfo.attach("napkid.log", { path: log, contentType: "text/plain" })
  }
  if (output !== "") {
    // Written to a file first: only an attachment that is a file is kept in the output folder.
    const file = join(userDataDirectory, "app-output.txt")
    await writeFile(file, output, "utf8")
    await testInfo.attach("app-output.txt", { path: file, contentType: "text/plain" })
  }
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

  launch: async ({ userDataDirectory }, use, testInfo) => {
    // The process is kept from the start: an app that has closed cannot be asked for it any more.
    const started: Array<{ app: ElectronApplication; main: ChildProcess }> = []
    const output: string[] = []
    const start = async (options: LaunchOptions): Promise<RunningApp> => {
      const app = await electron.launch({
        args: ["-r", beforeTheApp, appDirectory, `--user-data-dir=${userDataDirectory}`],
        // Playwright emulates a light scheme unless told not to; the app has to decide the scheme itself.
        colorScheme: null,
      })
      const main = app.process()
      started.push({ app, main })
      for (const stream of [main.stdout, main.stderr]) {
        stream?.on("data", (chunk: Buffer | string) => output.push(chunk.toString()))
      }
      await recordRequests(app)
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
    let leftOpen = false
    let silent = false
    const outbound: string[] = []
    for (const { app, main } of started) {
      // INV-11, for every test and not for one: whatever the test did, nothing went anywhere else.
      const sent = await outboundRequests(app)
      if (sent === NO_ANSWER) {
        // It is not asked to close: that request would wait as the question did.
        await endTree(main)
        silent = true
        continue
      }
      outbound.push(...(sent ?? []))
      // An app with unsaved text asks before it closes, and a test may end right there. It gets a
      // moment to close on request, and is ended if it does not. Only the end of the process counts:
      // a close that fails says nothing about it.
      app.close().catch(() => undefined)
      if ((await within(CLOSE_TIMEOUT_MS, ended(main))) === NO_ANSWER) {
        // The whole tree, as after a crash. On Windows what the app started would keep the profile
        // open, and removing the profile would then wait until the test has run out of time.
        await endTree(main)
        leftOpen = true
      }
    }
    const passed = testInfo.status === testInfo.expectedStatus
    if (!passed || silent || leftOpen || outbound.length > 0) {
      await keepWhatTheAppSaid(testInfo, userDataDirectory, output.join(""))
    }
    if (outbound.length > 0 && passed) {
      throw new Error(`INV-11: the app sent requests to somewhere else during this test: ${outbound.join(", ")}`)
    }
    if (silent) {
      // A test that failed keeps its own reason, and this one is put beside it.
      if (passed) {
        throw new Error(SILENT_APP)
      }
      await testInfo.attach("main process", { body: SILENT_APP, contentType: "text/plain" })
    }
    // A test that failed keeps its own reason. One that passed has left the app in a state it did not
    // mean to, and waiting ten seconds in silence would hide that.
    if (leftOpen && passed) {
      throw new Error(
        `The app was still open ${CLOSE_TIMEOUT_MS / 1000} seconds after the test asked it to close, and was ended. ` +
          "It asks before it closes over text that is not saved: end the test with everything saved or " +
          "discarded, and with nothing still being written.",
      )
    }
  },
})

export { expect } from "@playwright/test"
