import { writeFileSync } from "node:fs"
import type { App, BrowserWindow } from "electron"

const TIMEOUT_MS = 60_000
/** A build that has not quit by then is ended, and that counts as a failure. */
const QUIT_TIMEOUT_MS = 20_000

// Runs in the page. It waits for the first render, reports what the page can see and reach, and then
// does what a first use does: makes a workspace in the folder it is given, makes an issue, finds the
// issue on the board, and closes the workspace (spec 18.2).
const PROBE = `(async () => {
  const until = async (found) => {
    for (let attempt = 0; attempt < 200 && !found(); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
  await until(() => document.querySelector("h1") !== null)
  const start = {
    info: await window.napkid.app.getInfo(),
    apiKeys: Object.keys(window.napkid),
    nodeGlobals: ["require", "process", "module", "Buffer", "global", "__dirname"].filter(
      (name) => typeof globalThis[name] !== "undefined",
    ),
    heading: document.querySelector("h1")?.textContent ?? null,
  }
  const use = async () => {
    const choice = await window.napkid.workspace.chooseFolder()
    if (!choice.ok || choice.data === null) {
      return { step: "choose the folder", answer: choice }
    }
    const created = await window.napkid.workspace.create({ token: choice.data.token, name: "Smoke test" })
    if (!created.ok) {
      return { step: "create the workspace", answer: created }
    }
    const issue = await window.napkid.issues.create({ title: "Made by the packaged build" })
    if (!issue.ok) {
      return { step: "create the issue", answer: issue }
    }
    const card = () => document.querySelector('li[aria-label^="Issue "]')
    await until(() => card() !== null)
    const shown = card()?.getAttribute("aria-label") ?? null
    const closed = await window.napkid.workspace.close()
    return { step: "done", id: issue.data.id, card: shown, closed: closed.ok && closed.data.workspace === null }
  }
  return { ...start, use: await use() }
})()`

/**
 * The packaged smoke test (spec 18.2). A release build forbids the inspector, so a test runner cannot
 * drive it from outside; instead the app checks itself when started with `--smoke-test=<result file>`,
 * writes what it found to that file, and quits the way a user quits it. See docs/_internal/adr/0002.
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
    if (!completed) {
      app.exit(1)
      return
    }
    // Quitting is part of what is checked: the window closes, and what it holds is let go of.
    setTimeout(() => app.exit(1), QUIT_TIMEOUT_MS).unref()
    app.quit()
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
