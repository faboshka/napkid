import { writeFileSync } from "node:fs"
import type { App, BrowserWindow } from "electron"

const TIMEOUT_MS = 30_000

// Runs in the page. It waits for the first render, then reports what the page can see and reach.
const PROBE = `(async () => {
  for (let attempt = 0; attempt < 200 && document.querySelector("h1") === null; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return {
    info: await window.napkid.app.getInfo(),
    apiKeys: Object.keys(window.napkid),
    nodeGlobals: ["require", "process", "module", "Buffer", "global", "__dirname"].filter(
      (name) => typeof globalThis[name] !== "undefined",
    ),
    heading: document.querySelector("h1")?.textContent ?? null,
  }
})()`

/**
 * The packaged smoke test (spec 18.2). A release build forbids the inspector, so a test runner cannot
 * drive it from outside; instead the app checks itself when started with `--smoke-test=<result file>`,
 * writes what it found to that file, and exits. See docs/adr/0002.
 */
export function runSmokeTest(app: App, window: BrowserWindow, loaded: Promise<void>, resultPath: string): void {
  const consoleErrors: string[] = []
  window.webContents.on("console-message", (event) => {
    if (event.level === "error") {
      consoleErrors.push(event.message)
    }
  })

  const finish = (completed: boolean, detail: Record<string, unknown>): void => {
    writeFileSync(resultPath, `${JSON.stringify({ completed, ...detail, consoleErrors }, null, 2)}\n`, "utf8")
    app.exit(completed ? 0 : 1)
  }
  const timeout = setTimeout(() => finish(false, { error: "Timed out." }), TIMEOUT_MS)

  loaded
    .then(() => window.webContents.executeJavaScript(PROBE))
    .then((probe: unknown) => {
      clearTimeout(timeout)
      finish(true, { probe })
    })
    .catch((error: unknown) => {
      clearTimeout(timeout)
      finish(false, { error: String(error) })
    })
}
