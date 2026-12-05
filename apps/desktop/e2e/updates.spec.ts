import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { endAbruptly, expect } from "./app"
import {
  draftFiles,
  historyFolder,
  issuePath,
  issueText,
  openPanel,
  pageErrors,
  panelOf,
  revisions,
} from "./issue-view"
import { createIssue, createWorkspace, test } from "./workspace"

// Updates against real workspaces on disk (spec 8.5; spec 21, Phase 4).

const updatesOf = (view: Locator): Locator => view.getByRole("region", { name: "Updates" })
const itemsOf = (view: Locator): Locator =>
  updatesOf(view).getByRole("list", { name: "Updates, oldest first" }).getByRole("listitem")

async function addUpdate(page: Page, view: Locator, text: string): Promise<void> {
  const updates = updatesOf(view)
  await updates.getByRole("button", { name: "Add an update" }).click()
  await updates.getByRole("textbox", { name: "New update" }).click()
  await page.keyboard.type(text)
  await updates.getByRole("button", { name: "Add update" }).click()
  await expect(updates.getByRole("button", { name: "Add an update" })).toBeVisible()
}

interface Block {
  readonly id: string
  readonly at: string
  /** What follows `at` in the marker: `edited_at`, `deleted_at`. */
  readonly more: string
  readonly heading: string
  readonly text: string
}

/** The update blocks of an issue file, in the order they are in it. */
async function blocksIn(folder: string): Promise<Block[]> {
  const block =
    /<!-- napkid:update:start id="([0-9a-f-]{36})" at="([^"]+)"([^>]*) -->\n\n### (.*)\n\n([\s\S]*?)\n\n<!-- napkid:update:end -->/g
  return [...(await issueText(folder)).matchAll(block)].map((found) => ({
    id: found[1] ?? "",
    at: found[2] ?? "",
    more: found[3] ?? "",
    heading: found[4] ?? "",
    text: found[5] ?? "",
  }))
}

test("adds, edits, deletes, and restores updates; the file shows each step and the history keeps the text", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "Updates")
  await createIssue(page, "With updates", undefined, "The description.")
  const view = await openPanel(page)
  await expect(updatesOf(view).getByText("No updates yet.")).toBeVisible()

  await addUpdate(page, view, "The first update.")
  await addUpdate(page, view, "The second update, with **bold**.")

  // Oldest first, on screen and in the file, inside the region that is theirs.
  await expect(itemsOf(view)).toHaveCount(2)
  await expect(itemsOf(view).nth(0)).toContainText("The first update.")
  await expect(itemsOf(view).nth(1).locator("strong")).toHaveText("bold")
  const added = await blocksIn(folder)
  expect(added.map((block) => block.text)).toEqual(["The first update.", "The second update, with **bold**."])
  expect(added.map((block) => block.more)).toEqual(["", ""])
  expect(added[0]?.heading).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/)
  expect(new Set(added.map((block) => block.id)).size).toBe(2)
  const file = await issueText(folder)
  expect(file.indexOf("<!-- napkid:updates:start -->")).toBeLessThan(file.indexOf(added[0]?.id ?? "?"))
  expect(file.indexOf("<!-- napkid:updates:end -->")).toBeGreaterThan(file.indexOf(added[1]?.id ?? "?"))
  expect(file).toContain("The description.")
  expect(await revisions(folder)).toBe(3)

  // An edit keeps the ID and the time of the update and says that it was edited.
  const first = itemsOf(view).nth(0)
  await first.getByRole("button", { name: "Edit" }).click()
  await first.getByRole("textbox", { name: "Update" }).click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("The first update, reworded.")
  await first.getByRole("button", { name: "Save" }).click()
  await expect(first).toContainText("(edited)")
  await expect(first).toContainText("The first update, reworded.")
  const edited = await blocksIn(folder)
  expect(edited[0]).toMatchObject({ id: added[0]?.id, at: added[0]?.at, text: "The first update, reworded." })
  expect(edited[0]?.more).toMatch(/^ edited_at="[^"]+"$/)
  expect(edited[0]?.heading).toBe(`${added[0]?.heading} (edited)`)
  expect(edited[1]).toEqual(added[1])

  // A deleted update leaves a note in its place. Its text is gone from the file and kept in the history.
  await first.getByRole("button", { name: "Delete" }).click()
  await page.getByRole("dialog", { name: "Delete update" }).getByRole("button", { name: "Delete" }).click()
  await expect(first).toContainText("This update was deleted.")
  await expect(itemsOf(view)).toHaveCount(2)
  const deleted = await blocksIn(folder)
  expect(deleted[0]).toMatchObject({ id: added[0]?.id, at: added[0]?.at, text: "*This update was deleted.*" })
  expect(deleted[0]?.more).toContain(' deleted_at="')
  expect(deleted[0]?.heading).toBe(`${added[0]?.heading} (deleted)`)
  expect(deleted[1]).toEqual(added[1])
  expect(await issueText(folder)).not.toContain("reworded")
  const history = historyFolder(folder)
  const snapshots = await Promise.all(
    (await readdir(history))
      .filter((name) => name.endsWith(".md"))
      .map((name) => readFile(join(history, name), "utf8")),
  )
  expect(snapshots.filter((snapshot) => snapshot.includes("The first update, reworded."))).toHaveLength(1)

  // Restoring takes the text from the history.
  await first.getByRole("button", { name: "Restore" }).click()
  await expect(first).toContainText("The first update, reworded.")
  const restored = await blocksIn(folder)
  expect(restored[0]).toMatchObject({ id: added[0]?.id, at: added[0]?.at, text: "The first update, reworded." })
  expect(restored[0]?.more).not.toContain("deleted_at")
  expect(restored[0]?.heading).toBe(`${added[0]?.heading} (edited)`)
  expect(restored[1]).toEqual(added[1])

  // Every step is a revision: the issue, two updates, the edit, the deletion, the restore.
  expect(await revisions(folder)).toBe(6)
  expect(await draftFiles(folder)).toEqual([])
  expect(errors).toEqual([])
})

test("scenario B: an update changed on both sides is a conflict; both versions stay and nothing is overwritten", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Update conflict")
  await createIssue(page, "Conflict")
  const view = await openPanel(page)
  await addUpdate(page, view, "The common start.")
  const item = itemsOf(view).nth(0)
  await item.getByRole("button", { name: "Edit" }).click()
  await item.getByRole("textbox", { name: "Update" }).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" My addition.")

  const theirs = (await issueText(folder)).replace("The common start.", "Their rewrite.")
  await writeFile(issuePath(folder), theirs)
  await page.keyboard.press("ControlOrMeta+s")

  // Whether the save or the watcher is first to notice, the outcome is the same.
  const notice = item.getByRole("alert").filter({ hasText: "changed outside napkid" })
  await expect(notice).toBeVisible()
  await expect(item.getByRole("button", { name: "Save", exact: true })).toBeDisabled()
  expect(await issueText(folder)).toBe(theirs)

  await notice.getByRole("button", { name: "Compare versions" }).click()
  await expect(item.getByLabel("Current version of the update")).toHaveValue("Their rewrite.")
  await expect(item.getByRole("textbox", { name: "Your version of the update" })).toContainText(
    "The common start. My addition.",
  )
  expect(await issueText(folder)).toBe(theirs)

  // Only the user's choice replaces the other version, and that one stays in the history.
  await item.getByRole("button", { name: "Save my version" }).click()
  await expect(item).toContainText("The common start. My addition.")
  await expect(item.getByRole("alert")).toBeHidden()
  // The update is out of the editor again: the app has the answer to the save, not only the file.
  await expect(item.getByRole("button", { name: "Edit" })).toBeVisible()
  await expect
    .poll(async () => (await blocksIn(folder)).map((block) => block.text))
    .toEqual(["The common start. My addition."])
  const history = historyFolder(folder)
  const snapshots = (await readdir(history)).filter((name) => name.endsWith(".md")).sort()
  expect(await readFile(join(history, snapshots.at(-2) ?? ""), "utf8")).toBe(theirs)
})

test("scenario G: an update that was being written when the app was killed is offered again", async ({
  launch,
  folder,
}) => {
  const first = await launch()
  await createWorkspace(first, folder, "Update draft")
  await createIssue(first.page, "Interrupted")
  const view = await openPanel(first.page)
  await updatesOf(view).getByRole("button", { name: "Add an update" }).click()
  await updatesOf(view).getByRole("textbox", { name: "New update" }).click()
  await first.page.keyboard.type("Typed and never added.")
  // About two seconds after typing stops, the draft is on disk (spec 10.7).
  await expect.poll(() => draftFiles(folder)).toEqual(["000001-update-new.json"])
  const saved = await issueText(folder)

  await endAbruptly(first.electron)

  const second = await launch({ afterAnotherInstance: true })
  const { page } = second
  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Update draft/ })
    .click()
  const recovered = page.getByRole("region", { name: "Recovered drafts" })
  await expect(recovered).toContainText("#1 Interrupted - new update")
  expect(await issueText(folder)).toBe(saved)

  await recovered.getByRole("button", { name: "Recover" }).click()
  const reopened = panelOf(page)
  await expect(updatesOf(reopened).getByRole("textbox", { name: "New update" })).toContainText("Typed and never added.")
  await expect(recovered).toBeHidden()
  // Recovering loads the text; only adding the update changes the file.
  expect(await issueText(folder)).toBe(saved)

  await updatesOf(reopened).getByRole("button", { name: "Add update" }).click()
  await expect(itemsOf(reopened)).toHaveCount(1)
  expect((await blocksIn(folder)).map((block) => block.text)).toEqual(["Typed and never added."])
  expect(await draftFiles(folder)).toEqual([])
})

test("shows the updates in the other order for an issue, and in the preferred order after a restart; the file stays oldest first", async ({
  launch,
  folder,
  userDataDirectory,
}) => {
  const stored = () => readFile(join(userDataDirectory, "preferences.json"), "utf8").catch(() => "")
  const listOf = (view: Locator): Locator => updatesOf(view).getByRole("list", { name: /^Updates, / })
  const texts = async (view: Locator): Promise<string[]> =>
    (await listOf(view).getByRole("listitem").allTextContents()).map(
      (text) => ["First.", "Second.", "Third."].find((known) => text.includes(known)) ?? text,
    )
  const order = (view: Locator): Locator => updatesOf(view).getByRole("button", { name: /^Order of updates:/ })

  const first = await launch()
  await createWorkspace(first, folder, "Order")
  await createIssue(first.page, "With updates")
  const panel = await openPanel(first.page)
  for (const text of ["First.", "Second.", "Third."]) {
    await addUpdate(first.page, panel, text)
  }
  await expect.poll(() => texts(panel)).toEqual(["First.", "Second.", "Third."])
  const written = await issueText(folder)

  // For this issue, while it is open: nothing is stored, and the file is not touched.
  await order(panel).click()
  await expect(listOf(panel)).toHaveAccessibleName("Updates, newest first")
  await expect.poll(() => texts(panel)).toEqual(["Third.", "Second.", "First."])
  await panel.getByRole("button", { name: "Close the side panel" }).click()
  await openPanel(first.page)
  // The updates of an issue are read after its panel shows, so they are waited for.
  await expect.poll(() => texts(panel)).toEqual(["First.", "Second.", "Third."])
  expect(await stored()).not.toContain("updatesOrder")
  expect(await issueText(folder)).toBe(written)

  // Preferred in Settings: an issue opens that way, and the next start does as well.
  await first.page.getByRole("button", { name: "Settings", exact: true }).click()
  await first.page
    .getByRole("radiogroup", { name: "Order of updates" })
    .getByRole("radio", { name: "Newest first" })
    .click()
  await expect.poll(stored).toContain('"updatesOrder": "newest-first"')
  await first.page.getByRole("tab", { name: "Board" }).click()
  await expect(listOf(panel)).toHaveAccessibleName("Updates, newest first")
  await expect.poll(() => texts(panel)).toEqual(["Third.", "Second.", "First."])
  await addUpdate(first.page, panel, "Fourth.")
  await expect(listOf(panel).getByRole("listitem").first()).toContainText("Fourth.")
  await expect
    .poll(async () => (await blocksIn(folder)).map((block) => block.text))
    .toEqual(["First.", "Second.", "Third.", "Fourth."])
  await first.electron.close()

  const second = await launch()
  await second.page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Order/ })
    .click()
  const again = await openPanel(second.page)
  await expect(listOf(again)).toHaveAccessibleName("Updates, newest first")
  await expect(listOf(again).getByRole("listitem").first()).toContainText("Fourth.")
})
