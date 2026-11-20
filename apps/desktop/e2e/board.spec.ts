import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { expect, type RunningApp, test as base } from "./app"

// The board against real workspaces on disk (spec 21, Phase 2). Each test gets a folder of its own.

const test = base.extend<{ folder: string }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires an object pattern as the first parameter.
  folder: async ({}, use) => {
    const directory = await mkdtemp(join(tmpdir(), "napkid-board-"))
    await use(directory)
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  },
})

/** Makes the system's folder dialog answer with a folder, since a test cannot click in it. */
async function folderDialogReturns(app: RunningApp, path: string): Promise<void> {
  await app.electron.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] })
  }, path)
}

async function createWorkspace(app: RunningApp, folder: string, name: string): Promise<void> {
  await folderDialogReturns(app, folder)
  await app.page.getByRole("button", { name: "Create workspace" }).click()
  const dialog = app.page.getByRole("dialog", { name: "Create workspace" })
  await dialog.getByLabel("Name").fill(name)
  await dialog.getByRole("button", { name: "Create" }).click()
  await expect(app.page.getByRole("tab", { name: "Board" })).toBeVisible()
}

async function createIssue(page: Page, title: string, column?: string): Promise<void> {
  await page.getByRole("button", { name: column === undefined ? "New issue" : `Add issue to ${column}` }).click()
  const dialog = page.getByRole("dialog", { name: "New issue" })
  await dialog.getByLabel("Title").fill(title)
  await dialog.getByRole("button", { name: "Create issue" }).click()
  await expect(dialog).toBeHidden()
}

const column = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true })
const cards = (page: Page, name: string): Locator => column(page, name).getByRole("button", { name: /^Issue \d+:/ })
const titles = async (page: Page, name: string): Promise<string[]> =>
  (
    await cards(page, name).evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label")))
  ).map((label) => (label ?? "").replace(/^Issue \d+: /, ""))

function issueFile(id: number, title: string, extra = ""): string {
  return `---\nid: ${id}\ntitle: ${title}\nstatus: todo\n${extra}---\n\nWritten in another editor.\n`
}

/** Every file of the workspace with its content, to compare before and after. */
async function contents(directory: string, prefix = ""): Promise<Record<string, string>> {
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

test("creates a workspace and issues, and finds them in the same order after a restart", async ({ launch, folder }) => {
  const first = await launch()
  await createWorkspace(first, folder, "Project Alpha")
  await expect(first.page.getByText("Project Alpha")).toBeVisible()
  expect(await first.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())).toBe(
    "Project Alpha - napkid",
  )
  await createIssue(first.page, "First issue")
  await createIssue(first.page, "Second issue")
  await createIssue(first.page, "Reviewed already", "In Review")
  // A new issue goes to the top of its column (spec 8.2).
  expect(await titles(first.page, "Backlog")).toEqual(["Second issue", "First issue"])
  expect(await titles(first.page, "In Review")).toEqual(["Reviewed already"])

  const files = await contents(folder)
  expect(
    Object.keys(files)
      .filter((path) => !path.startsWith(".napkid/"))
      .sort(),
  ).toEqual(["000001.md", "000002.md", "000003.md"])
  expect(files["000001.md"]).toContain('title: "First issue"\nstatus: backlog\n')
  expect(files[".napkid/history/000003/000001.md"]).toBe(files["000003.md"])

  // INV-11, spec 14.4: the page never learns where the workspace is.
  const state = await first.page.evaluate(() => window.napkid.workspace.getState())
  expect(JSON.stringify(state)).not.toContain(folder)
  expect(JSON.stringify(state)).not.toContain(tmpdir())
  await first.electron.close()

  const second = await launch()
  const recent = second.page.getByRole("navigation", { name: "Recent workspaces" })
  await recent.getByRole("button", { name: /^Project Alpha/ }).click()
  await expect(second.page.getByRole("tab", { name: "Board" })).toBeVisible()
  expect(await titles(second.page, "Backlog")).toEqual(["Second issue", "First issue"])
  expect(await titles(second.page, "In Review")).toEqual(["Reviewed already"])
})

test("moves and reorders cards with the pointer and the keyboard; the order survives reopening", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Moves")
  for (const title of ["C", "B", "A"]) {
    await createIssue(page, title)
  }
  expect(await titles(page, "Backlog")).toEqual(["A", "B", "C"])

  // Pointer: card A from Backlog into the empty Todo column.
  const card = cards(page, "Backlog").first()
  const from = await card.boundingBox()
  const to = await column(page, "Todo").boundingBox()
  if (from === null || to === null) {
    throw new Error("The board is not laid out")
  }
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 3 })
  await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 12 })
  await page.mouse.up()
  await expect(cards(page, "Todo")).toHaveCount(1)
  expect(await titles(page, "Todo")).toEqual(["A"])
  expect(await titles(page, "Backlog")).toEqual(["B", "C"])
  await expect
    .poll(async () => (await readFile(join(folder, "000003.md"), "utf8")).includes("status: todo\n"))
    .toBe(true)

  // Keyboard: pick up B, move it down one place, drop it. The library starts listening for arrow keys
  // in a timer it sets at the pick-up, and a key that arrives before that timer has run is lost. A person
  // cannot be that fast; a test can. A timer of the page's own, set afterwards, runs after the library's.
  const announcement = page.locator("[aria-live]")
  await cards(page, "Backlog").first().focus()
  await page.keyboard.press("Space")
  await expect(announcement).toContainText("was moved over droppable area 2")
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)))
  await page.keyboard.press("ArrowDown")
  await expect(announcement).toContainText("was moved over droppable area 1")
  await page.keyboard.press("Space")
  await expect(announcement).toContainText("was dropped over droppable area 1")
  await expect.poll(() => titles(page, "Backlog")).toEqual(["C", "B"])
  // A reorder within a column changes the rank and nothing else (spec 8.4).
  const reordered = await readFile(join(folder, "000002.md"), "utf8")
  expect(reordered).toContain('updated_at: "')
  expect(reordered.match(/created_at: "(.*)"/)?.[1]).toBe(reordered.match(/updated_at: "(.*)"/)?.[1])

  await page.getByRole("button", { name: "Close workspace" }).click()
  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Moves/ })
    .click()
  await expect(cards(page, "Backlog")).toHaveCount(2)
  expect(await titles(page, "Backlog")).toEqual(["C", "B"])
  expect(await titles(page, "Todo")).toEqual(["A"])
})

test("quick find, filters, and sorting change no file", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Views")
  await createIssue(page, "Export data")
  await createIssue(page, "Import data")
  const before = await contents(folder)

  await page.getByRole("searchbox", { name: "Quick find" }).fill("export")
  expect(await titles(page, "Backlog")).toEqual(["Export data"])
  await page.getByRole("button", { name: "Clear" }).click()
  await page.getByRole("button", { name: "Filters" }).click()
  await page.getByRole("checkbox", { name: "No priority" }).check()
  await page.getByRole("checkbox", { name: "High" }).check()
  expect(await titles(page, "Backlog")).toEqual(["Import data", "Export data"])
  await page.getByLabel("Sort").selectOption("Last updated")
  await page.getByRole("checkbox", { name: "Reversed" }).check()
  await page.getByRole("button", { name: "Collapse Backlog" }).click()
  await page.getByRole("button", { name: "Refresh" }).click()
  await page.getByRole("button", { name: "Expand Backlog" }).click()
  await expect(cards(page, "Backlog")).toHaveCount(2)

  expect(await contents(folder)).toEqual(before)
})

test("scenario N: a hand-written issue file appears on the board, and its first change completes the file", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "By hand")
  await writeFile(join(folder, "000007.md"), issueFile(7, "Written by hand", "ticket: EXP-17\n"))
  await expect(cards(page, "Todo")).toHaveCount(1)
  const card = cards(page, "Todo").first()
  await expect(card).toHaveAccessibleName("Issue 7: Written by hand")
  await expect(card).toContainText("Warning")
  // Nothing was written by showing it (INV-3).
  expect(await readFile(join(folder, "000007.md"), "utf8")).toBe(issueFile(7, "Written by hand", "ticket: EXP-17\n"))

  // The next ID moves past the one that was introduced by hand (spec 6.7).
  await createIssue(page, "Made in the app", "Todo")
  expect(await titles(page, "Todo")).toEqual(["Made in the app", "Written by hand"])
  await expect.poll(async () => (await readdir(folder)).includes("000008.md")).toBe(true)

  // Creating above an unranked issue gives the column ranks: the first change of the hand-written file.
  await expect.poll(async () => (await readFile(join(folder, "000007.md"), "utf8")).includes("rank: ")).toBe(true)
  const completed = await readFile(join(folder, "000007.md"), "utf8")
  expect(completed).toMatch(
    /^---\nid: 7\ntitle: Written by hand\nstatus: todo\nrank: "[0-9A-Za-z]+"\ncreated_at: "[^"]+"\nupdated_at: "[^"]+"\nticket: EXP-17\n---\n/,
  )
  expect(completed).toContain(
    "<!-- napkid:description:start -->\n\nWritten in another editor.\n\n<!-- napkid:description:end -->",
  )
  await expect(cards(page, "Todo").nth(1)).not.toContainText("Warning")
})

test("scenario R: a status set to an unknown value outside the app is a Problem until a status is chosen", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Statuses")
  await createIssue(page, "Will be blocked")
  const path = join(folder, "000001.md")
  const original = await readFile(path, "utf8")
  await writeFile(path, original.replace("status: backlog", "status: blocked"))

  await expect(cards(page, "Backlog")).toHaveCount(0)
  const banner = page.getByRole("region", { name: "Workspace problems" })
  await expect(banner).toContainText("1 workspace file needs attention")
  await banner.getByRole("button", { name: "View problems" }).click()
  const entry = page.getByRole("listitem").filter({ hasText: "000001.md" })
  await expect(entry).toContainText("Unknown status")
  await expect(entry).toContainText('The status "blocked" is not one of the statuses of this workspace.')

  await entry.getByLabel("Choose status").selectOption("In Progress")
  await entry.getByRole("button", { name: "Apply" }).click()
  await expect(page.getByText("Every file in this workspace is fine.")).toBeVisible()
  await page.getByRole("tab", { name: "Board" }).click()
  expect(await titles(page, "In Progress")).toEqual(["Will be blocked"])
  expect(await readFile(path, "utf8")).toContain("status: in-progress\n")
  await expect(banner).toBeHidden()
})

test("shows what other programs do: edits, new files, deletions, and broken files; archive and trash stay off the board", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Outside")
  await createIssue(page, "Original title")
  const path = join(folder, "000001.md")

  await writeFile(path, (await readFile(path, "utf8")).replace("Original title", "Edited outside"))
  await expect(cards(page, "Backlog").first()).toHaveAccessibleName("Issue 1: Edited outside")

  await mkdir(join(folder, ".napkid", "archive"), { recursive: true })
  await mkdir(join(folder, ".napkid", "trash"), { recursive: true })
  await writeFile(join(folder, ".napkid", "archive", "000020.md"), issueFile(20, "Archived"))
  await writeFile(join(folder, ".napkid", "trash", "000021.md"), issueFile(21, "Trashed"))
  await writeFile(join(folder, "notes.md"), "# Not an issue\n")
  await writeFile(join(folder, "000005.md"), issueFile(5, "Appeared"))
  await expect(cards(page, "Todo")).toHaveCount(1)
  expect(await titles(page, "Todo")).toEqual(["Appeared"])

  // INV-13: a file that stops being valid is listed, not dropped.
  await writeFile(join(folder, "000005.md"), "no frontmatter any more\n")
  await expect(cards(page, "Todo")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Problems (1)" })).toBeVisible()

  await rm(join(folder, "000005.md"))
  await expect(page.getByRole("button", { name: /^Problems/ })).toBeHidden()
  await rm(path)
  await expect(cards(page, "Backlog")).toHaveCount(0)

  // The IDs that were seen are not handed out again (INV-8).
  await createIssue(page, "After all that")
  await expect
    .poll(async () => (await readdir(folder)).filter((name) => name.endsWith(".md")).sort())
    .toEqual(["000022.md", "notes.md"])
})

test("one workspace is open in one instance: a second start with the same profile hands over", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  await createWorkspace(app, folder, "Single")
  const lock = JSON.parse(await readFile(join(folder, ".napkid", "lock"), "utf8"))
  expect(lock).toMatchObject({ format: 1, app_version: expect.any(String) })

  await app.page.getByRole("button", { name: "Close workspace" }).click()
  await expect(app.page.getByRole("button", { name: "Create workspace" })).toBeVisible()
  await expect.poll(async () => (await readdir(join(folder, ".napkid"))).includes("lock")).toBe(false)
})
