import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { expect } from "./app"
import {
  attachmentFolder,
  historyFolder,
  issuePath,
  issueText,
  openPanel,
  pageErrors,
  png,
  revisions,
} from "./issue-view"
import { cards, contents, createIssue, createWorkspace, test, titles } from "./workspace"

// Archive and trash against real workspaces on disk (spec 8.7 to 8.11; spec 21, Phase 5).

const padded = (id: number): string => String(id).padStart(6, "0")
const stored = (folder: string, place: "archive" | "trash", id: number): string =>
  join(folder, ".napkid", place, `${padded(id)}.md`)
const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  )
const listOf = (page: Page, name: "Archive" | "Trash"): Locator => page.getByRole("region", { name, exact: true })

/** Chooses an action from the menu of the issue view. */
async function choose(page: Page, view: Locator, item: string): Promise<void> {
  await view.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: item, exact: true }).click()
}

async function openList(page: Page, name: "Archive" | "Trash"): Promise<Locator> {
  await page.getByRole("button", { name, exact: true }).click()
  await expect(page.getByRole("tab", { name, selected: true })).toBeVisible()
  return listOf(page, name)
}

test("archives an issue with an attachment, shows it where it went, and brings it back with everything in place", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "Lifecycle")
  await createIssue(page, "Ship it", undefined, "See ![shot](attachments/000001/shot.png).")
  // The file is put there the way another program would; the app finds it when it reads the issue.
  await mkdir(attachmentFolder(folder), { recursive: true })
  await writeFile(join(attachmentFolder(folder), "shot.png"), png())
  const view = await openPanel(page)
  await expect(view.getByRole("img", { name: "shot" })).toBeVisible()

  await choose(page, view, "Archive")

  // The card is gone, and the panel says where the issue is and how to get it back.
  await expect(cards(page, "Backlog")).toHaveCount(0)
  const archived = view.getByRole("article", { name: "Issue 1, archived" })
  await expect(archived.getByRole("status")).toContainText("This issue is archived.")
  await expect(archived.getByRole("heading", { name: "Ship it" })).toBeVisible()
  // The image is served from where the attachment is now, under the content policy.
  await expect
    .poll(() => archived.getByRole("img", { name: "shot" }).evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(1)

  // On disk (scenario C): the file and its attachment folder are in the archive, and the reference
  // in the text leads from the one to the other.
  expect(await exists(issuePath(folder))).toBe(false)
  expect(await exists(attachmentFolder(folder))).toBe(false)
  const file = await readFile(stored(folder, "archive", 1), "utf8")
  expect(file).toMatch(/^archived_at: "\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z"$/m)
  expect(file).toContain("status: backlog")
  expect(file).toContain("![shot](attachments/000001/shot.png)")
  expect(await readFile(join(folder, ".napkid", "archive", "attachments", "000001", "shot.png"))).toEqual(png())
  expect(await revisions(folder)).toBe(2)

  // The Archive tab lists it, read from the folder.
  await page.getByRole("tab", { name: "Board" }).click()
  const list = await openList(page, "Archive")
  const row = list.getByRole("row", { name: /Ship it/ })
  await expect(row).toContainText("#1")
  await expect(row).toContainText("Backlog")
  await list.getByRole("button", { name: "Ship it" }).click()
  await expect(page.getByRole("complementary", { name: "Archived issue" })).toContainText("See")

  // One click brings it back.
  await list.getByRole("button", { name: "Unarchive issue 1" }).click()
  await expect(list).toContainText("Nothing is archived.")
  await page.getByRole("tab", { name: "Board" }).click()
  expect(await titles(page, "Backlog")).toEqual(["Ship it"])
  await expect(view.getByRole("textbox", { name: "Title" })).toHaveValue("Ship it")
  await expect(view.getByRole("img", { name: "shot" })).toBeVisible()

  const back = await issueText(folder)
  expect(back).toMatch(/^unarchived_at: /m)
  expect(back).not.toMatch(/^archived_at: /m)
  expect(await readFile(join(attachmentFolder(folder), "shot.png"))).toEqual(png())
  expect(await exists(stored(folder, "archive", 1))).toBe(false)
  // The history stayed where it was and gained the two moves.
  expect(await revisions(folder)).toBe(3)
  expect(await readFile(join(historyFolder(folder), "000003.md"), "utf8")).toBe(back)
  expect(errors).toEqual([])
})

test("asks about unsaved text before it archives, keeps everything on Cancel, and archives what was saved", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Lifecycle")
  await createIssue(page, "Half written", undefined, "Saved text.")
  const view = await openPanel(page)
  await view.getByRole("radio", { name: "Write" }).click()
  await view.getByRole("textbox", { name: "Description" }).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" And unsaved text.")

  await choose(page, view, "Archive")
  const question = page.getByRole("dialog", { name: "Unsaved changes" })
  await expect(question).toContainText("The description of issue #1 has changes that are not saved.")
  // The answer that changes nothing has the focus, so a stray Enter archives nothing.
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(question).toBeHidden()
  expect(await exists(issuePath(folder))).toBe(true)
  expect(await issueText(folder)).not.toContain("unsaved text")

  await choose(page, view, "Archive")
  await question.getByRole("button", { name: "Save" }).click()
  await expect(view.getByRole("article", { name: "Issue 1, archived" })).toBeVisible()
  const file = await readFile(stored(folder, "archive", 1), "utf8")
  expect(file).toContain("Saved text. And unsaved text.")
  // Saved first, then archived: two revisions after the one of the creation.
  expect(await revisions(folder)).toBe(3)
})

test("moves issues to the trash, restores one, deletes one for good, empties the rest, and never reuses an ID", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "Lifecycle")
  await createIssue(page, "Keep me")
  await createIssue(page, "Delete me")
  await createIssue(page, "Sweep me")

  // Into the trash, from the view of the issue. No question: the trash is the way back.
  for (const id of [1, 2, 3]) {
    const view = await openPanel(page, id)
    await choose(page, view, "Move to trash")
    await expect(view.getByRole("article", { name: `Issue ${id}, in the trash` })).toBeVisible()
    expect(await exists(stored(folder, "trash", id))).toBe(true)
  }
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(cards(page, "Backlog")).toHaveCount(0)
  expect(await readFile(stored(folder, "trash", 1), "utf8")).toMatch(/^trashed_at: /m)

  // The Trash tab: what is in it, and what it takes on disk.
  const list = await openList(page, "Trash")
  await expect(list.getByRole("row")).toHaveCount(4)
  const usage = list.getByLabel("Storage used by the trash")
  await expect(usage).toContainText("Issues3")
  await expect(usage).toContainText(/Total\d/)

  // Restore: back on the board, with the time of the return in the file.
  await list.getByRole("button", { name: "Restore issue 1" }).click()
  await expect(list.getByRole("row")).toHaveCount(3)
  const restored = await issueText(folder, 1)
  expect(restored).toMatch(/^restored_at: /m)
  expect(restored).not.toMatch(/^trashed_at: /m)

  // Delete permanently: only after a confirmation that names what goes.
  await list.getByRole("button", { name: "Delete issue 2 permanently" }).click()
  const question = page.getByRole("dialog", { name: "Delete permanently" })
  await expect(question).toContainText('Issue #2 "Delete me" will be deleted for good')
  await expect(question).toContainText("its history of 2 revisions")
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(question).toBeHidden()
  expect(await exists(stored(folder, "trash", 2))).toBe(true)

  await list.getByRole("button", { name: "Delete issue 2 permanently" }).click()
  await question.getByRole("button", { name: "Delete permanently" }).click()
  await expect(list.getByRole("row")).toHaveCount(2)
  expect(await exists(stored(folder, "trash", 2))).toBe(false)
  expect(await exists(historyFolder(folder, 2))).toBe(false)
  await expect(usage).toContainText("Issues1")

  // Empty Trash: one clear confirmation for all of it.
  await list.getByRole("button", { name: "Empty trash" }).click()
  const sweep = page.getByRole("dialog", { name: "Empty trash" })
  await expect(sweep).toContainText("The 1 issue in the trash will be deleted for good")
  await sweep.getByRole("button", { name: "Empty trash" }).click()
  await expect(list).toContainText("The trash is empty.")
  expect((await readdir(join(folder, ".napkid", "trash"))).filter((name) => name.endsWith(".md"))).toEqual([])
  expect(await exists(historyFolder(folder, 3))).toBe(false)

  // What was not in the trash is untouched, and the next issue gets a new ID (INV-8, scenario K).
  expect(await issueText(folder, 1)).toBe(restored)
  expect(await revisions(folder, 1)).toBe(3)
  await page.getByRole("tab", { name: "Board" }).click()
  await createIssue(page, "The next one")
  await expect.poll(() => exists(issuePath(folder, 4))).toBe(true)
  expect(await exists(issuePath(folder, 2))).toBe(false)
  expect(errors).toEqual([])
})

test("archives a completed issue on its own when the workspace opens, says so, and deletes nothing", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Lifecycle")
  await createIssue(page, "Just an issue")
  await page.getByRole("button", { name: "Close workspace" }).click()
  await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible()

  // Two issues written by another program while the workspace was closed: one completed long ago,
  // one completed today.
  const at = (daysAgo: number): string =>
    `${new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString().slice(0, 19)}Z`
  const completed = (id: number, title: string, daysAgo: number): string =>
    `---\nid: ${id}\ntitle: ${title}\nstatus: done\ncompleted_at: "${at(daysAgo)}"\n---\n\nDone and dusted.\n`
  // Written once and kept: the text holds the time it was made at.
  const today = completed(3, "Finished today", 0)
  await writeFile(issuePath(folder, 2), completed(2, "Finished long ago", 45))
  await writeFile(issuePath(folder, 3), today)
  const before = await contents(folder)

  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Lifecycle/ })
    .click()

  // A notice above the board, and nothing that has to be answered.
  const notice = page.getByRole("region", { name: "Automatic archiving" })
  await expect(notice).toContainText("1 completed issue was archived automatically.")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(await titles(page, "Done")).toEqual(["Finished today"])
  expect(await titles(page, "Backlog")).toEqual(["Just an issue"])

  await notice.getByRole("button", { name: "View archive" }).click()
  await expect(listOf(page, "Archive").getByRole("row", { name: /Finished long ago/ })).toContainText("Done")
  await expect(notice).toBeHidden()

  // On disk: the issue moved, with a revision that says napkid did it on its own. Nothing was deleted:
  // every file that was there is still there with its content, the moved one in the archive.
  const file = await readFile(stored(folder, "archive", 2), "utf8")
  expect(file).toMatch(/^archived_at: /m)
  expect(file).toContain("Done and dusted.")
  const record = JSON.parse(await readFile(join(historyFolder(folder, 2), "000002.json"), "utf8"))
  expect(record).toMatchObject({ source: "automatic", events: [{ type: "archived" }] })
  const after = await contents(folder)
  for (const [path, content] of Object.entries(before)) {
    if (path !== "000002.md") {
      expect(after[path], path).toBe(content)
    }
  }
  expect(await exists(join(folder, ".napkid", "trash"))).toBe(false)
  expect(await issueText(folder, 3)).toBe(today)
})

test("archives and trashes from the menu of a card, with no view open, and finds them in the lists by title or number", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "From the card")
  for (const title of ["Ship the installer", "Write the notes", "Shipped last week", "Thrown away"]) {
    await createIssue(page, title)
  }
  const fromCard = async (id: number, item: string): Promise<void> => {
    await page.getByRole("button", { name: new RegExp(`^Issue ${id}:`) }).click({ button: "right" })
    await page.getByRole("menuitem", { name: item, exact: true }).click()
    await expect(page.getByRole("button", { name: new RegExp(`^Issue ${id}:`) })).toHaveCount(0)
  }

  await fromCard(1, "Archive")
  await fromCard(2, "Archive")
  await fromCard(3, "Archive")
  await fromCard(4, "Move to trash")

  // Nothing was opened for it, and the files are where the lists read them from.
  await expect(page.getByRole("complementary", { name: "Issue panel" })).toHaveCount(0)
  await expect(page.getByRole("tab")).toHaveCount(1)
  expect(await titles(page, "Backlog")).toEqual([])
  for (const id of [1, 2, 3]) {
    expect(await exists(stored(folder, "archive", id))).toBe(true)
    expect(await exists(issuePath(folder, id))).toBe(false)
  }
  expect(await exists(stored(folder, "trash", 4))).toBe(true)

  const list = await openList(page, "Archive")
  const shown = (): Promise<string[]> =>
    list
      .getByRole("row")
      .getByRole("button", { name: /^[A-Z]/ })
      .allTextContents()
  const titlesShown = async (): Promise<string[]> =>
    (await shown()).filter((text) => text !== "Unarchive" && text !== "Move to trash").sort()
  const find = list.getByRole("searchbox", { name: "Find in the archive" })
  // The list is read from the folder once its tab shows, so it is waited for.
  await expect.poll(titlesShown).toEqual(["Ship the installer", "Shipped last week", "Write the notes"])

  await find.fill("ship")
  await expect.poll(titlesShown).toEqual(["Ship the installer", "Shipped last week"])
  await expect(list.getByRole("status")).toHaveText("2 of 3")
  await find.fill("#2")
  await expect.poll(titlesShown).toEqual(["Write the notes"])
  await find.fill("nothing like it")
  await expect(list.getByRole("status")).toHaveText("Nothing in the archive matches.")
  await expect(list.getByRole("table")).toHaveCount(0)

  // What was found can be acted on, and looking for something changes no file.
  const before = await contents(folder)
  await find.fill("notes")
  expect(await contents(folder)).toEqual(before)
  await list.getByRole("button", { name: "Unarchive issue 2" }).click()
  await expect(list.getByRole("status")).toHaveText("Nothing in the archive matches.")
  await find.fill("")
  await expect.poll(titlesShown).toEqual(["Ship the installer", "Shipped last week"])

  const trash = await openList(page, "Trash")
  await trash.getByRole("searchbox", { name: "Find in the trash" }).fill("thrown")
  await expect(trash.getByRole("status")).toHaveText("1 of 1")
  await expect(trash.getByRole("button", { name: "Thrown away" })).toBeVisible()

  await page.getByRole("tab", { name: "Board" }).click()
  await expect.poll(() => titles(page, "Backlog")).toEqual(["Write the notes"])
  expect(errors).toEqual([])
})
