import { mkdtemp, readdir, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { expect, type RunningApp, test as base } from "./app"

// What the tests of a workspace on disk share: a folder of their own, and the first steps in the app.

export const test = base.extend<{ folder: string }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires an object pattern as the first parameter.
  folder: async ({}, use) => {
    const directory = await mkdtemp(join(tmpdir(), "napkid-board-"))
    await use(directory)
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  },

  // The app is closed before its workspace is removed. Fixtures are taken down in the reverse order of
  // their set-up, and what a fixture names is set up before it, so naming the folder here puts it
  // first. Without this the folder of a test that asks for `launch` first is deleted under the running
  // app: a change that is still being written fails, the app holds on to the text, as it should, and
  // asks before it closes.
  launch: async ({ folder: _workspace, launch }, use) => {
    await use(launch)
  },
})

/** Makes the system's folder dialog answer with a folder, since a test cannot click in it. */
export async function folderDialogReturns(app: RunningApp, path: string): Promise<void> {
  await app.electron.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] })
  }, path)
}

export async function createWorkspace(app: RunningApp, folder: string, name: string): Promise<void> {
  await folderDialogReturns(app, folder)
  await app.page.getByRole("button", { name: "Create workspace" }).click()
  const dialog = app.page.getByRole("dialog", { name: "Create workspace" })
  await dialog.getByLabel("Name").fill(name)
  await dialog.getByRole("button", { name: "Create" }).click()
  await expect(app.page.getByRole("tab", { name: "Board" })).toBeVisible()
}

export async function createIssue(page: Page, title: string, column?: string, description?: string): Promise<void> {
  await page.getByRole("button", { name: column === undefined ? "New issue" : `Add issue to ${column}` }).click()
  const dialog = page.getByRole("dialog", { name: "New issue" })
  await dialog.getByLabel("Title").fill(title)
  if (description !== undefined) {
    await dialog.getByLabel("Description").fill(description)
  }
  await dialog.getByRole("button", { name: "Create issue" }).click()
  await expect(dialog).toBeHidden()
}

export const column = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true })
export const cards = (page: Page, name: string): Locator =>
  column(page, name).getByRole("button", { name: /^Issue \d+:/ })
export const titles = async (page: Page, name: string): Promise<string[]> =>
  (
    await cards(page, name).evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label")))
  ).map((label) => (label ?? "").replace(/^Issue \d+: /, ""))

export function issueFile(id: number, title: string, extra = ""): string {
  return `---\nid: ${id}\ntitle: ${title}\nstatus: todo\n${extra}---\n\nWritten in another editor.\n`
}

/** Every file of the workspace with its content, to compare before and after. */
export async function contents(directory: string, prefix = ""): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      Object.assign(files, await contents(directory, path))
    } else if (path !== ".napkid/lock") {
      files[path] = await readFile(join(directory, path), "utf8")
    }
  }
  return files
}
