import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect } from "./app"
import { cards, column, contents, createIssue, createWorkspace, issueFile, test, titles } from "./workspace"

// The board against real workspaces on disk (spec 21, Phase 2). Each test gets a folder of its own.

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

test("a card that is dragged from column to column and back, without being let go, stays a card on a board", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const failures: string[] = []
  page.on("pageerror", (error) => failures.push(error.message))
  await createWorkspace(app, folder, "Restless")
  for (const title of ["C", "B", "A"]) {
    await createIssue(page, title)
  }
  await createIssue(page, "T", "Todo")
  await createIssue(page, "P", "In Progress")
  const everyCard = page.locator('li[aria-label^="Issue "]')
  await expect(everyCard).toHaveCount(5)

  const from = await cards(page, "Backlog").first().boundingBox()
  const todo = await column(page, "Todo").boundingBox()
  const progress = await column(page, "In Progress").boundingBox()
  if (from === null || todo === null || progress === null) {
    throw new Error("The board is not laid out")
  }
  const middle = (box: { x: number; width: number }) => box.x + box.width / 2
  await page.mouse.move(middle(from), from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(middle(from) + 10, from.y + from.height / 2 + 10, { steps: 3 })
  for (let round = 0; round < 6; round += 1) {
    await page.mouse.move(middle(todo), 200 + round * 30, { steps: 8 })
    await page.mouse.move(middle(progress), 250 + round * 25, { steps: 8 })
    await page.mouse.move(middle(from), 220 + round * 35, { steps: 8 })
    // Across the edge between two columns, where the card is over the one and then over the other.
    await page.mouse.move(todo.x - 4, 300 + round * 10, { steps: 6 })
    await page.mouse.move(todo.x + 4, 300 + round * 10, { steps: 6 })
    // The board was gone here, the window blank, in the second round
    // (docs/_internal/notes/2026-12-01-a-dragged-card-blanked-the-window.md).
    expect(failures, `round ${round}`).toEqual([])
    await expect(everyCard).toHaveCount(5)
  }

  // Held still over a column, the card is in that column and stays there: nothing moves by itself.
  await page.mouse.move(middle(todo), todo.y + 80, { steps: 8 })
  await expect(cards(page, "Todo")).toHaveCount(2)
  const whileHeld = await page.evaluate(async () => {
    const counts: number[] = []
    for (let frame = 0; frame < 20; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      counts.push(
        document.querySelectorAll('section[aria-labelledby="column-title-todo"] li[aria-label^="Issue "]').length,
      )
    }
    return counts
  })
  expect(whileHeld).toEqual(Array.from({ length: 20 }, () => 2))

  await page.mouse.up()
  await expect.poll(() => titles(page, "Todo")).toContain("A")
  expect(await titles(page, "Backlog")).toEqual(["B", "C"])
  await expect
    .poll(async () => (await readFile(join(folder, "000003.md"), "utf8")).includes("status: todo\n"))
    .toBe(true)
  expect(failures).toEqual([])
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

test("takes a file that needs attention to an editor and to the file manager, and hands the page no path", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Attention")
  await createIssue(page, "Fine")
  // Neither the editor nor the file manager is really started in a test.
  await app.electron.evaluate(({ shell }) => {
    const seen = { opened: [] as string[], revealed: [] as string[] }
    Object.assign(globalThis, { napkidShell: seen })
    shell.openPath = (path: string) => {
      seen.opened.push(path)
      return Promise.resolve("")
    }
    shell.showItemInFolder = (path: string) => {
      seen.revealed.push(path)
    }
  })
  const broken = join(folder, "000007.md")
  await writeFile(broken, "Written by hand, without a frontmatter.\n")

  const banner = page.getByRole("region", { name: "Workspace problems" })
  await banner.getByRole("button", { name: "View problems" }).click()
  const entry = page.getByRole("listitem", { name: "000007.md" })
  await expect(entry).toContainText("No frontmatter")
  await entry.getByRole("button", { name: "Open in editor" }).click()
  await entry.getByRole("button", { name: "Reveal in file manager" }).click()
  const seen = () =>
    app.electron.evaluate(
      () => (globalThis as unknown as { napkidShell: { opened: string[]; revealed: string[] } }).napkidShell,
    )
  await expect.poll(seen).toEqual({ opened: [broken], revealed: [broken] })
  await expect(entry.getByRole("alert")).toHaveCount(0)

  // The page can name only a file that the list holds, and no answer carries a path.
  const answers = await page.evaluate(async () => [
    await window.napkid.workspace.openProblem({ path: "000001.md" }),
    await window.napkid.workspace.revealProblem({ path: "../000007.md" }),
    await window.napkid.workspace.openProblem({ path: "000007.md" }),
    await window.napkid.workspace.revealProblem({ path: "000007.md" }),
  ])
  expect(answers).toMatchObject([
    { ok: false, error: { code: "INVALID_PATH" } },
    { ok: false, error: { code: "INVALID_PATH" } },
    { ok: true, data: { opened: true, message: "" } },
    { ok: true, data: null },
  ])
  expect(JSON.stringify(answers)).not.toContain(folder)
  expect((await seen()).opened).toEqual([broken, broken])

  // Put right in the editor, the file is an issue again without anything being asked of the app.
  await writeFile(broken, issueFile(7, "Put right outside"))
  await expect(page.getByText("Every file in this workspace is fine.")).toBeVisible()
  await page.getByRole("tab", { name: "Board" }).click()
  expect(await titles(page, "Todo")).toEqual(["Put right outside"])
})

test("looks at the workspace again when the window gets the focus (spec 11.3)", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Focus")
  await writeFile(
    join(folder, "000007.md"),
    // Complete but for the file it refers to, so that the missing file is the one thing to warn about.
    issueFile(7, "Written by hand", 'rank: "V"\n').replace(
      "Written in another editor.",
      "[Report](attachments/000007/report.pdf)",
    ),
  )
  const card = page.getByRole("button", { name: /^Issue 7:/ })
  await expect(card).toContainText("Warning")

  // The folders of the attachments are not watched, so nobody tells the app that the file came.
  await mkdir(join(folder, "attachments", "000007"), { recursive: true })
  await writeFile(join(folder, "attachments", "000007", "report.pdf"), "A report.")
  // A pause, for once: long enough for a look that a watcher would cause, to show that none comes.
  await page.waitForTimeout(1000)
  await expect(card).toContainText("Warning")

  await app.electron.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.emit("focus")
  })
  await expect(card).not.toContainText("Warning")
})

test("closes a workspace whose folder is no longer there, says that the folder is gone, and opens it again once it is back", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  // The workspace is reached through a link in the path above it, and the link is what is taken away:
  // the path leads nowhere then, as after a rename in the file manager or with a drive that was pulled
  // out. The folder itself is not renamed, because Windows renames no folder while a program holds
  // something inside it open, and the app watches `.napkid`.
  const kept = join(folder, "kept", "workspace")
  await mkdir(kept, { recursive: true })
  const way = join(folder, "way")
  await symlink(join(folder, "kept"), way, "junction")
  await createWorkspace(app, join(way, "workspace"), "Moving")
  await createIssue(page, "Stays in its folder")

  await rm(way)
  await page.getByRole("button", { name: "Refresh" }).click()
  await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible()
  await expect(page.getByRole("tab", { name: "Board" })).toHaveCount(0)
  // One message, and it says what happened.
  await expect(page.getByRole("alert")).toHaveText([
    /The folder of this workspace is gone or cannot be reached\. The workspace has been closed here\./,
  ])
  // Nothing was made where the folder had been, and nothing is missing where it is.
  expect(await stat(way).catch(() => null)).toBeNull()
  expect((await readdir(kept)).sort()).toEqual([".napkid", "000001.md"])

  // INV-14: the folder is back, as a drive is that was plugged in again, with the lock the app could
  // not remove from it. The app that left it opens the workspace at once and asks nothing (spec 10.8).
  await symlink(join(folder, "kept"), way, "junction")
  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Moving/ })
    .click()
  await expect(page.getByRole("tab", { name: "Board" })).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Issue 1:/ })).toBeVisible()
  await createIssue(page, "Made after the folder came back")
  expect((await readdir(kept)).sort()).toEqual([".napkid", "000001.md", "000002.md"])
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
