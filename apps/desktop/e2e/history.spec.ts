import { readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { expect } from "./app"
import { historyFolder, issueText, openPanel, pageErrors, revisions } from "./issue-view"
import { contents, createIssue, createWorkspace, test } from "./workspace"

// The history of an issue against real workspaces on disk (spec 9.4 to 9.6; spec 21, Phase 4).

const historyOf = (view: Locator): Locator => view.getByRole("region", { name: "History" })
const versionsOf = (view: Locator): Locator => historyOf(view).getByRole("list", { name: "Versions, newest first" })

/** Makes four changes to a new issue: priority, title, description, and an update. Five revisions. */
async function issueWithHistory(page: Page, folder: string): Promise<Locator> {
  await createIssue(page, "Original title", undefined, "The original text.")
  const view = await openPanel(page)
  await view.getByRole("combobox", { name: "Priority" }).selectOption("high")
  await expect.poll(() => revisions(folder)).toBe(2)
  await view.getByRole("textbox", { name: "Title" }).fill("Changed title")
  await view.getByRole("textbox", { name: "Title" }).press("Enter")
  await expect.poll(() => revisions(folder)).toBe(3)
  await view.getByRole("radio", { name: "Write" }).click()
  await view.getByRole("textbox", { name: "Description" }).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" And a later sentence.")
  await view.getByRole("region", { name: "Description" }).getByRole("button", { name: "Save" }).click()
  await expect.poll(() => revisions(folder)).toBe(4)
  const updates = view.getByRole("region", { name: "Updates" })
  await updates.getByRole("button", { name: "Add an update" }).click()
  await updates.getByRole("textbox", { name: "New update" }).click()
  await page.keyboard.type("An update.")
  await updates.getByRole("button", { name: "Add update" }).click()
  await expect.poll(() => revisions(folder)).toBe(5)
  return view
}

test("tells what happened to an issue, shows what changed between two revisions, and restores one as a new revision", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "History")
  const view = await issueWithHistory(page, folder)
  const history = historyOf(view)

  // Activity: from the records of the revisions, newest first.
  await history.getByRole("button", { name: "History" }).click()
  await expect(history.getByRole("list", { name: "Activity, newest first" }).getByRole("listitem")).toContainText([
    "Update added",
    "Description updated",
    'Title changed from "Original title" to "Changed title"',
    "Priority set to High",
    "Issue created",
  ])

  // Versions: every revision, and what one of them held.
  await history.getByRole("radio", { name: "Versions" }).click()
  await expect(versionsOf(view).getByRole("button")).toHaveCount(5)
  await versionsOf(view)
    .getByRole("button", { name: /^Revision 1,/ })
    .click()
  const shown = history.getByRole("region", { name: "Revision 1" })
  await expect(shown).toContainText("Original title")
  await expect(shown).toContainText("The original text.")
  await expect(shown).not.toContainText("later sentence")

  // The difference, under the content policy: what the older revision had is shown above each change.
  await shown.getByRole("radio", { name: "Difference" }).click()
  await expect(shown.getByLabel("Compare with")).toHaveValue("2")
  await expect(shown.getByLabel("Difference from revision 1 to revision 2")).toContainText("priority: high")
  await shown.getByLabel("Compare with").selectOption("5")
  const difference = shown.getByLabel("Difference from revision 1 to revision 5")
  await expect(difference).toContainText("The original text. And a later sentence.")
  // The view draws the lines that are on screen: the end of the file comes with scrolling there.
  await expect(async () => {
    await difference.locator(".cm-line").last().scrollIntoViewIfNeeded()
    await expect(difference).toContainText("An update.", { timeout: 1000 })
  }).toPass()
  await difference.locator(".cm-line").first().scrollIntoViewIfNeeded()
  await expect(difference.locator(".cm-deletedChunk").first()).toContainText("Original title")
  const added = difference.locator(".cm-changedLine").first()
  const colors = await added.evaluate((line) => ({
    line: getComputedStyle(line).backgroundColor,
    page: getComputedStyle(document.body).backgroundColor,
  }))
  expect(colors.line).not.toBe(colors.page)
  expect(colors.line).not.toBe("rgba(0, 0, 0, 0)")

  // Restore: the issue is set back, as one more revision. Nothing that was there is touched.
  const createdAt = /^created_at: .*$/m.exec(await issueText(folder))?.[0]
  const before = await contents(folder, ".napkid/history")
  await shown.getByRole("button", { name: "Restore this revision" }).click()
  const question = page.getByRole("dialog", { name: "Restore revision 1" })
  await expect(question).toContainText("Nothing is removed from the history.")
  await question.getByRole("button", { name: "Restore" }).click()

  await expect(view.getByRole("textbox", { name: "Title" })).toHaveValue("Original title")
  await expect(view.getByRole("combobox", { name: "Priority" })).toHaveValue("")
  await expect(view.getByRole("region", { name: "Updates" }).getByText("No updates yet.")).toBeVisible()
  const restored = await issueText(folder)
  expect(restored).toContain('title: "Original title"\n')
  expect(restored).toContain("\nThe original text.\n")
  expect(restored).not.toContain("later sentence")
  expect(restored).not.toContain("priority:")
  expect(restored).not.toContain("napkid:update:start")
  expect(restored).toContain("id: 1\n")
  expect(restored).toContain(createdAt ?? "?")

  expect(await revisions(folder)).toBe(6)
  const after = await contents(folder, ".napkid/history")
  for (const [path, text] of Object.entries(before)) {
    expect(after[path], path).toBe(text)
  }
  expect(after[".napkid/history/000001/000006.md"]).toBe(restored)
  expect(JSON.parse(after[".napkid/history/000001/000006.json"] ?? "{}")).toMatchObject({
    revision: 6,
    source: "application",
    events: [{ type: "revision_restored", revision: 1 }],
  })
  await expect(versionsOf(view).getByRole("button")).toHaveCount(6)
  await expect(versionsOf(view).getByRole("button").first()).toContainText("Restored to revision 1")
  // What was restored over is still there to go back to.
  await versionsOf(view)
    .getByRole("button", { name: /^Revision 5,/ })
    .click()
  // In the preview: the difference view folds lines that did not change, the title among them.
  const overwritten = history.getByRole("region", { name: "Revision 5" })
  await overwritten.getByRole("radio", { name: "Preview" }).click()
  await expect(overwritten).toContainText("Changed title")
  await expect(overwritten).toContainText("The original text. And a later sentence.")
  await expect(overwritten.getByRole("list", { name: "Updates in this revision" })).toContainText("An update.")

  expect(errors).toEqual([])
})

test("INV-13: a revision that was changed or lost its record on disk is shown as damaged and is not restored", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Damaged history")
  const view = await issueWithHistory(page, folder)
  const snapshot = join(historyFolder(folder), "000001.md")
  await writeFile(snapshot, (await readFile(snapshot, "utf8")).replace("The original text.", "A forged text."))
  await rm(join(historyFolder(folder), "000003.json"))
  const current = await issueText(folder)
  const history = historyOf(view)

  await history.getByRole("button", { name: "History" }).click()
  await history.getByRole("radio", { name: "Versions" }).click()

  // A record that cannot be read shows at once; a changed snapshot when it is read.
  await expect(versionsOf(view).getByRole("button")).toHaveCount(5)
  await expect(versionsOf(view).getByRole("button", { name: /^Revision 3,/ })).toContainText("Damaged")
  await expect(versionsOf(view).getByRole("button", { name: /^Revision 1,/ })).not.toContainText("Damaged")
  await versionsOf(view)
    .getByRole("button", { name: /^Revision 1,/ })
    .click()
  const shown = history.getByRole("region", { name: "Revision 1" })
  await expect(shown.getByRole("alert")).toContainText("This revision is damaged")
  await expect(shown).toContainText("A forged text.")
  await expect(shown.getByRole("button", { name: "Restore this revision" })).toBeDisabled()

  await versionsOf(view)
    .getByRole("button", { name: /^Revision 3,/ })
    .click()
  const lost = history.getByRole("region", { name: "Revision 3" })
  await expect(lost.getByRole("alert")).toContainText("This revision is damaged")
  await expect(lost.getByRole("button", { name: "Restore this revision" })).toBeDisabled()

  // The sound ones beside them still work, and nothing was written meanwhile.
  await versionsOf(view)
    .getByRole("button", { name: /^Revision 2,/ })
    .click()
  await expect(
    history.getByRole("region", { name: "Revision 2" }).getByRole("button", { name: "Restore this revision" }),
  ).toBeEnabled()
  expect(await issueText(folder)).toBe(current)
  expect(await revisions(folder)).toBe(5)
})
