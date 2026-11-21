import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { expect } from "./app"
import { issuePath, issueText, openPanel, pageErrors } from "./issue-view"
import { cards, column, contents, createIssue, createWorkspace, issueFile, test, titles } from "./workspace"

// Settings against real workspaces on disk (spec section 7, 12.8; spec 21, Phase 6).

const padded = (id: number): string => String(id).padStart(6, "0")
const configPath = (folder: string): string => join(folder, ".napkid", "config.yaml")
const stored = (folder: string, place: "archive" | "trash", id: number): string =>
  join(folder, ".napkid", place, `${padded(id)}.md`)
const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  )

/** The files of the workspace that are not the configuration or its history. */
async function issueData(folder: string): Promise<Record<string, string>> {
  const files = await contents(folder)
  return Object.fromEntries(
    Object.entries(files).filter(
      ([path]) => path !== ".napkid/config.yaml" && !path.startsWith(".napkid/config-history/"),
    ),
  )
}

async function openSettings(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await expect(page.getByRole("tab", { name: "Settings", selected: true })).toBeVisible()
  const view = page.getByRole("region", { name: "Settings", exact: true })
  await expect(view.getByRole("button", { name: "Look at version 1" })).toBeVisible()
  return view
}

const bar = (page: Page): Locator => page.getByRole("region", { name: "Unsaved settings" })
const save = (page: Page): Promise<void> => bar(page).getByRole("button", { name: "Save settings" }).click()

/** Chooses an action from the menu of the issue view. */
async function choose(page: Page, view: Locator, item: string): Promise<void> {
  await view.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: item, exact: true }).click()
}

async function metadata(folder: string, id: number, revision: number): Promise<unknown> {
  const path = join(folder, ".napkid", "history", padded(id), `${padded(revision)}.json`)
  return JSON.parse(await readFile(path, "utf8"))
}

test("renames a status and the workspace: no issue file is rewritten, and config.yaml keeps what a person wrote into it", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "Settings")
  await createIssue(page, "First", "Todo")
  await createIssue(page, "Second")

  // Another program adds a comment and a key of its own while the workspace is open.
  const original = await readFile(configPath(folder), "utf8")
  const commented = original.replace("statuses:\n", "# kept by hand\nplugin: { a: 1 }\nstatuses:\n")
  await writeFile(configPath(folder), commented)
  const view = await openSettings(page)
  // The app noticed (spec 11.2): the file as the other program left it is a version of its own.
  await expect(view.getByRole("button", { name: "Look at version 2" })).toBeVisible()
  await expect(view.getByText("Changed by another program")).toBeVisible()
  const before = await issueData(folder)

  await view.getByRole("textbox", { name: "Workspace name" }).fill("Renamed")
  await view.getByRole("textbox", { name: "Name of the status todo" }).fill("To do")
  await expect(page.getByRole("tab", { name: /^Settings/ }).getByRole("img", { name: "unsaved changes" })).toBeVisible()
  await save(page)
  await expect(view.getByRole("status")).toHaveText(/^Saved\./)
  await expect(page.getByRole("dialog")).toHaveCount(0)

  // Two values changed in the file, in place. The comment and the unknown key are where they were.
  expect(await readFile(configPath(folder), "utf8")).toBe(
    commented.replace('"Settings"', '"Renamed"').replace("name: Todo,", "name: To do,"),
  )
  // Renaming a status rewrites no issue (spec 21, Phase 6).
  expect(await issueData(folder)).toEqual(before)
  const history = await readdir(join(folder, ".napkid", "config-history"))
  expect(history.sort()).toEqual([
    "000001.json",
    "000001.yaml",
    "000002.json",
    "000002.yaml",
    "000003.json",
    "000003.yaml",
  ])

  // The window follows: its title, the header, and the column of the board.
  await expect(page.getByRole("banner").getByText("Renamed")).toBeVisible()
  await expect
    .poll(() => app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle()))
    .toBe("Renamed - napkid")
  await page.getByRole("tab", { name: "Board" }).click()
  await expect(column(page, "To do")).toBeVisible()
  expect(await titles(page, "To do")).toEqual(["First"])
  expect(errors).toEqual([])
})

test("deletes a status in use: asks what its issues get, rewrites the active and the archived one, and leaves the trash alone", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "Bulk")
  await createIssue(page, "Stays", "Todo")
  await createIssue(page, "Archived", "Todo")
  await createIssue(page, "Trashed", "Todo")
  await choose(page, await openPanel(page, 2), "Archive")
  await expect(cards(page, "Todo")).toHaveCount(2)
  await choose(page, await openPanel(page, 3), "Move to trash")
  await expect(cards(page, "Todo")).toHaveCount(1)
  const trashed = await readFile(stored(folder, "trash", 3))

  const view = await openSettings(page)
  await view.getByRole("button", { name: "Delete Todo" }).click()
  const question = page.getByRole("dialog", { name: 'Delete "Todo"' })
  // The trashed issue is not counted: the trash is never touched (spec 7.7).
  await expect(question).toContainText("2 issues carry it: 1 on the board and 1 in the archive.")
  // The dialog opens on the choice it asks for. Escape closes it and deletes nothing.
  await expect(question.getByRole("combobox", { name: "Which status do they get instead?" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(question).toBeHidden()
  await expect(view.getByRole("textbox", { name: "Name of the status todo" })).toBeVisible()
  await view.getByRole("button", { name: "Delete Todo" }).click()
  await question.getByRole("combobox", { name: "Which status do they get instead?" }).selectOption("In Progress")
  await question.getByRole("button", { name: "Delete status" }).click()
  await expect(view.getByText('Issues with the status "Todo" move to "In Progress".')).toBeVisible()
  // Nothing is written before the settings are saved.
  expect(await issueText(folder)).toContain("status: todo")

  await save(page)
  const confirm = page.getByRole("dialog", { name: "Save the settings" })
  await expect(confirm).toContainText("Saving rewrites up to 2 issue files (1 on the board and 1 in the archive).")
  await confirm.getByRole("button", { name: "Save and rewrite" }).click()
  await expect(view.getByRole("status")).toHaveText(/^Saved\. 2 issues were rewritten\./)

  // On disk: both issues carry the new status, each with a revision that says who changed it and what.
  expect(await issueText(folder)).toMatch(/^status: in-progress$/m)
  expect(await readFile(stored(folder, "archive", 2), "utf8")).toMatch(/^status: in-progress$/m)
  const change = { type: "field_changed", field: "status", from: "todo", to: "in-progress" }
  expect(await metadata(folder, 1, 2)).toMatchObject({ source: "migration", events: [change] })
  expect(await metadata(folder, 2, 3)).toMatchObject({ source: "migration", events: [change] })
  // INV-6: the newest revision is the file.
  expect(await readFile(join(folder, ".napkid", "history", padded(1), "000002.md"), "utf8")).toBe(
    await issueText(folder),
  )
  expect(await readFile(stored(folder, "trash", 3))).toEqual(trashed)
  expect(await readFile(configPath(folder), "utf8")).not.toContain("id: todo")
  expect(await readdir(join(folder, ".napkid", "recovery", "transactions"))).toEqual([])

  await page.getByRole("tab", { name: "Board" }).click()
  await expect(column(page, "Todo")).toHaveCount(0)
  expect(await titles(page, "In Progress")).toEqual(["Stays"])
  expect(errors).toEqual([])
})

test("scenario D: an issue is trashed, its status is deleted in Settings, and restoring it asks for another status", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Scenario D")
  await createIssue(page, "Thrown away", "Todo")
  await choose(page, await openPanel(page), "Move to trash")
  await expect(cards(page, "Todo")).toHaveCount(0)
  const trashed = await readFile(stored(folder, "trash", 1))

  // Nothing on the board or in the archive carries the status, so nothing is asked and nothing rewritten.
  const view = await openSettings(page)
  await view.getByRole("button", { name: "Delete Todo" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await save(page)
  await expect(view.getByRole("status")).toHaveText(/^Saved\.$|^Saved\.Dismiss$/)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(await readFile(configPath(folder), "utf8")).not.toContain("id: todo")
  // The trash is untouched by the change.
  expect(await readFile(stored(folder, "trash", 1))).toEqual(trashed)

  await page.getByRole("button", { name: "Trash", exact: true }).click()
  const list = page.getByRole("region", { name: "Trash", exact: true })
  await list.getByRole("button", { name: "Restore issue 1" }).click()
  const question = page.getByRole("dialog", { name: "Restore issue #1" })
  await expect(question).toContainText('The status "todo" of this issue is not in the workspace any more.')
  // Restore has found the missing status and moved nothing.
  expect(await readFile(stored(folder, "trash", 1))).toEqual(trashed)
  expect(await exists(issuePath(folder))).toBe(false)

  await question.getByRole("combobox", { name: "Status" }).selectOption("In Review")
  await question.getByRole("button", { name: "Restore" }).click()
  await expect(question).toBeHidden()
  await page.getByRole("tab", { name: "Board" }).click()
  expect(await titles(page, "In Review")).toEqual(["Thrown away"])
  expect(await issueText(folder)).toMatch(/^status: in-review$/m)
  expect(await exists(stored(folder, "trash", 1))).toBe(false)
})

test("switching a field off hides it and loses no value; switching it on shows it again", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Fields")
  await writeFile(issuePath(folder), issueFile(1, "Carries values", "priority: high\ntags:\n  - release\n"))
  const card = cards(page, "Todo").first()
  await expect(card).toContainText("High")
  await expect(card).toContainText("release")
  const before = await readFile(issuePath(folder))

  const view = await openSettings(page)
  await view.getByRole("combobox", { name: "Use of the field Priority" }).selectOption("Off")
  await view.getByRole("combobox", { name: "Use of the field Tags" }).selectOption("Off")
  await save(page)
  await expect(view.getByRole("status")).toHaveText(/^Saved\./)
  expect(await readFile(configPath(folder), "utf8")).toContain('  priority:\n    mode: "off"\n')

  await page.getByRole("tab", { name: "Board" }).click()
  await expect(card).toContainText("Carries values")
  await expect(card).not.toContainText("High")
  await expect(card).not.toContainText("release")
  const panel = await openPanel(page)
  await expect(panel.getByLabel("Priority")).toHaveCount(0)
  // The values are where they were, byte for byte.
  expect(await readFile(issuePath(folder))).toEqual(before)

  await page.getByRole("tab", { name: "Settings" }).click()
  await view.getByRole("combobox", { name: "Use of the field Priority" }).selectOption("Optional")
  await view.getByRole("combobox", { name: "Use of the field Tags" }).selectOption("Optional")
  await save(page)
  await page.getByRole("tab", { name: "Board" }).click()
  await expect(card).toContainText("High")
  await expect(card).toContainText("release")
  await expect(panel.getByLabel("Priority")).toHaveValue("high")
  expect(await readFile(issuePath(folder))).toEqual(before)
})

test("refuses a config.yaml that another program broke, says so, and takes the settings back when it is put right", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Broken")
  const valid = await readFile(configPath(folder), "utf8")
  const view = await openSettings(page)

  const broken = valid.replace("default: backlog", "default: nowhere")
  await writeFile(configPath(folder), broken)

  const notice = view.getByRole("alert")
  await expect(notice).toContainText("Another program changed config.yaml into something napkid cannot use.")
  await expect(notice).toContainText('statuses.default: The default status "nowhere" does not exist.')
  await expect(view.getByRole("textbox", { name: "Workspace name" })).toBeDisabled()
  await expect(view.getByRole("button", { name: "Restore version 1" })).toBeDisabled()
  // The file is the other program's: napkid leaves it as it is.
  expect(await readFile(configPath(folder), "utf8")).toBe(broken)

  await notice.getByRole("button", { name: "View problems" }).click()
  const problems = page.getByRole("heading", { name: "Workspace problems" }).locator("xpath=ancestor::section[1]")
  await expect(problems.getByText(".napkid/config.yaml")).toBeVisible()
  await expect(problems.getByText("Configuration cannot be used")).toBeVisible()
  // The last valid configuration stays in effect: the board works as before.
  await page.getByRole("tab", { name: "Board" }).click()
  await createIssue(page, "Still works")
  expect(await titles(page, "Backlog")).toEqual(["Still works"])

  await writeFile(configPath(folder), valid)
  await page.getByRole("tab", { name: "Settings" }).click()
  await expect(view.getByRole("textbox", { name: "Workspace name" })).toBeEnabled()
  await expect(view.getByRole("alert")).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^Problems/ })).toHaveCount(0)
})

test("restores an earlier version of the configuration: the file is what it was", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "History")
  const original = await readFile(configPath(folder), "utf8")
  const view = await openSettings(page)
  await view.getByRole("textbox", { name: "Workspace name" }).fill("Renamed")
  await view.getByRole("spinbutton", { name: "Days before a completed issue is archived" }).fill("7")
  // A version cannot be restored over changes that are not saved.
  await expect(view.getByRole("button", { name: "Restore version 1" })).toBeDisabled()
  await save(page)
  await expect(view.getByRole("button", { name: "Look at version 2" })).toBeVisible()
  expect(await readFile(configPath(folder), "utf8")).toBe(
    original.replace('"History"', '"Renamed"').replace("after_days: 30", "after_days: 7"),
  )

  await view.getByRole("button", { name: "Look at version 1" }).click()
  const shown = view.getByRole("region", { name: "Version 1 of the configuration" })
  await expect(shown.locator("pre")).toHaveText(original)

  await view.getByRole("button", { name: "Restore version 1" }).click()
  const question = page.getByRole("dialog", { name: "Restore version 1" })
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused()
  await question.getByRole("button", { name: "Restore" }).click()
  await expect(view.getByRole("button", { name: "Look at version 3" })).toBeVisible()

  expect(await readFile(configPath(folder), "utf8")).toBe(original)
  await expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("History")
  await expect(page.getByRole("banner").getByText("History")).toBeVisible()
  // The restore is a version of its own; the two before it are still there.
  expect(await readFile(join(folder, ".napkid", "config-history", "000003.yaml"), "utf8")).toBe(original)
  expect(await exists(join(folder, ".napkid", "config-history", "000002.yaml"))).toBe(true)
})

test("renames a tag on the board and in the archive at once, and merges two", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Tags")
  await writeFile(issuePath(folder, 1), issueFile(1, "On the board", "tags:\n  - a\n  - b\n"))
  await writeFile(issuePath(folder, 2), issueFile(2, "For the archive", "tags:\n  - a\n"))
  await mkdir(join(folder, ".napkid", "trash"), { recursive: true })
  await expect(cards(page, "Todo")).toHaveCount(2)
  await choose(page, await openPanel(page, 2), "Archive")
  await expect(cards(page, "Todo")).toHaveCount(1)

  const view = await openSettings(page)
  await view.getByRole("button", { name: "Rename the tag a", exact: true }).click()
  await view.getByRole("textbox", { name: "New name for the tag a" }).fill("area")
  await view.getByRole("button", { name: "Rename", exact: true }).click()
  const question = page.getByRole("dialog", { name: "Rename tag" })
  await expect(question).toContainText('"a" becomes "area" in 2 issues.')
  await question.getByRole("button", { name: "Rename" }).click()
  await expect(view.getByRole("status")).toHaveText(/^Saved\. 2 issues were rewritten\./)

  expect(await issueText(folder, 1)).toContain("tags:\n  - area\n  - b\n")
  expect(await readFile(stored(folder, "archive", 2), "utf8")).toContain("tags:\n  - area\n")
  // No change to the configuration, so no version of it (spec 7.7).
  expect((await readdir(join(folder, ".napkid", "config-history"))).sort()).toEqual(["000001.json", "000001.yaml"])

  await view.getByRole("checkbox", { name: "Choose the tag area for merging" }).check()
  await view.getByRole("checkbox", { name: "Choose the tag b for merging" }).check()
  await view.getByRole("combobox", { name: "Tag to merge into" }).fill("zone")
  await view.getByRole("button", { name: "Merge", exact: true }).click()
  await page.getByRole("dialog", { name: "Merge tags" }).getByRole("button", { name: "Merge" }).click()
  await expect(view.getByRole("checkbox", { name: "Choose the tag zone for merging" })).toBeVisible()
  expect(await issueText(folder, 1)).toContain("tags:\n  - zone\n")
  expect(await issueText(folder, 1)).not.toContain("  - b\n")
  expect(await readFile(stored(folder, "archive", 2), "utf8")).toContain("tags:\n  - zone\n")

  await page.getByRole("tab", { name: "Board" }).click()
  await expect(cards(page, "Todo").first()).toContainText("zone")
})

test("asks before the Settings tab closes over unsaved changes, and holds the theme while a workspace is open", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  // Without a workspace the theme is in the header.
  await expect(page.getByRole("banner").getByRole("radiogroup", { name: "Theme" })).toBeVisible()
  await createWorkspace(app, folder, "Unsaved")
  await expect(page.getByRole("radiogroup", { name: "Theme" })).toHaveCount(0)
  const original = await readFile(configPath(folder), "utf8")

  const view = await openSettings(page)
  await view.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Dark" }).click()
  await expect.poll(() => app.electron.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe("dark")
  // The theme is no change to the workspace.
  await expect(bar(page)).toHaveCount(0)

  await view.getByRole("textbox", { name: "Workspace name" }).fill("Not saved")
  await page.getByRole("button", { name: "Close Settings" }).click()
  const question = page.getByRole("dialog", { name: "Unsaved changes" })
  await expect(question).toContainText("The settings have changes that are not saved.")
  // Cancel has the focus, and Escape gives the same answer (spec 12.9).
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(question).toBeHidden()
  await expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Not saved")

  await page.keyboard.press("ControlOrMeta+w")
  await question.getByRole("button", { name: "Discard" }).click()
  await expect(page.getByRole("tab", { name: /^Settings/ })).toHaveCount(0)
  expect(await readFile(configPath(folder), "utf8")).toBe(original)

  // Saved with the keyboard, the change is on disk.
  const again = await openSettings(page)
  await again.getByRole("textbox", { name: "Workspace name" }).fill("Saved by key")
  await page.keyboard.press("ControlOrMeta+s")
  await expect(again.getByRole("status")).toHaveText(/^Saved\./)
  expect(await readFile(configPath(folder), "utf8")).toBe(original.replace('"Unsaved"', '"Saved by key"'))
})
