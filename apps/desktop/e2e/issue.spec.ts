import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { endAbruptly, expect, type RunningApp } from "./app"
import { cards, createIssue, createWorkspace, test, titles } from "./workspace"

// Editing and navigation against real workspaces on disk (spec 21, Phase 3).

const APP_ORIGIN = "napkid://app/"

const panelOf = (page: Page): Locator => page.getByRole("complementary", { name: "Issue panel" })
const editorIn = (view: Locator): Locator => view.getByRole("textbox", { name: "Description" })
const issuePath = (folder: string, id = 1): string => join(folder, `${String(id).padStart(6, "0")}.md`)
const issueText = (folder: string, id = 1): Promise<string> => readFile(issuePath(folder, id), "utf8")
const draftFiles = (folder: string): Promise<string[]> =>
  readdir(join(folder, ".napkid", "recovery", "drafts")).catch(() => [])
const revisions = async (folder: string, id = 1): Promise<number> =>
  (await readdir(join(folder, ".napkid", "history", String(id).padStart(6, "0")))).filter((name) =>
    name.endsWith(".md"),
  ).length

async function openPanel(page: Page, id = 1): Promise<Locator> {
  await page.getByRole("button", { name: new RegExp(`^Issue ${id}:`) }).click()
  const panel = panelOf(page)
  await expect(panel.getByRole("article", { name: `Issue ${id}` })).toBeVisible()
  return panel
}

/** Puts the description into Write mode and types at its end, as a user would. */
async function typeInDescription(page: Page, view: Locator, text: string): Promise<void> {
  await view.getByRole("radio", { name: "Write" }).click()
  await editorIn(view).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(text)
}

/** Collects what the page reports as errors, which is where a refusal by the content policy shows up. */
function pageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text())
    }
  })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

/** Replaces the question and the browser hand-over of the main process, since a test can click neither. */
async function stubLinks(app: RunningApp): Promise<void> {
  await app.electron.evaluate(({ dialog, shell }) => {
    const record = { asked: [] as unknown[], opened: [] as string[], answer: "Cancel" }
    Object.assign(globalThis, { napkidLinks: record })
    dialog.showMessageBox = ((...parameters: unknown[]) => {
      const options = parameters.at(-1) as { message: string; detail: string; buttons: string[]; cancelId: number }
      record.asked.push({ message: options.message, detail: options.detail, buttons: options.buttons })
      const chosen = options.buttons.indexOf(record.answer)
      return Promise.resolve({ response: chosen === -1 ? options.cancelId : chosen, checkboxChecked: false })
    }) as typeof dialog.showMessageBox
    shell.openExternal = (url: string) => {
      record.opened.push(url)
      return Promise.resolve()
    }
  })
}

interface LinkRecord {
  asked: Array<{ message: string; detail: string; buttons: string[] }>
  opened: string[]
}

const links = (app: RunningApp): Promise<LinkRecord> =>
  app.electron.evaluate(() => (globalThis as unknown as { napkidLinks: LinkRecord }).napkidLinks)
const answerLinksWith = (app: RunningApp, answer: string): Promise<void> =>
  app.electron.evaluate((_electron, chosen) => {
    ;(globalThis as unknown as { napkidLinks: { answer: string } }).napkidLinks.answer = chosen
  }, answer)

test("opens an issue in the side panel and in one tab, by every gesture of spec 12.3", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Views")
  await createIssue(page, "Second")
  await createIssue(page, "First")
  const tabs = page.getByRole("tab", { name: /^#\d+ / })
  const first = page.getByRole("button", { name: /^Issue 2:/ })

  // A click opens the side panel; selecting another issue replaces its content.
  const panel = await openPanel(page, 2)
  await expect(panel.getByLabel("Title")).toHaveValue("First")
  await page.getByRole("button", { name: /^Issue 1:/ }).click()
  await expect(panel.getByLabel("Title")).toHaveValue("Second")
  await expect(tabs).toHaveCount(0)

  // The expand action, Ctrl/Cmd+click, the middle button, and the context menu all lead to the same tab.
  await panel.getByRole("button", { name: "Open in a tab" }).click()
  await expect(page.getByRole("tab", { name: "#1 Second" })).toHaveAttribute("aria-selected", "true")
  await page.getByRole("tab", { name: "Board" }).click()
  await first.click({ modifiers: ["ControlOrMeta"] })
  await expect(page.getByRole("tab", { name: "#2 First" })).toHaveAttribute("aria-selected", "true")
  await page.getByRole("tab", { name: "Board" }).click()
  await first.click({ button: "middle" })
  await expect(page.getByRole("tab", { name: "#2 First" })).toHaveAttribute("aria-selected", "true")
  await page.getByRole("tab", { name: "Board" }).click()
  await first.click({ button: "right" })
  await page.getByRole("menu", { name: "Issue 2" }).getByRole("menuitem", { name: "Open in tab" }).click()
  await expect(page.getByRole("tab", { name: "#2 First" })).toHaveAttribute("aria-selected", "true")
  await page.getByRole("tab", { name: "Board" }).click()
  await first.getByRole("button", { name: "Open issue 2 in a tab" }).click()
  await expect(page.getByRole("tab", { name: "#2 First" })).toHaveAttribute("aria-selected", "true")
  await expect(tabs).toHaveCount(2)
  await expect(page.getByRole("article", { name: "Issue 2" }).getByLabel("Title")).toHaveValue("First")

  // Ctrl/Cmd+W closes the tab that shows, never the Board; the close button closes any tab.
  await page.keyboard.press("ControlOrMeta+w")
  await expect(tabs).toHaveCount(1)
  await expect(page.getByRole("tab", { name: "#1 Second" })).toHaveAttribute("aria-selected", "true")
  await page.getByRole("button", { name: "Close #1 Second" }).click()
  await expect(tabs).toHaveCount(0)
  await expect(page.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("ControlOrMeta+w")
  await expect(page.getByRole("tab", { name: "Board" })).toBeVisible()

  // The keyboard: Enter on a card opens the panel, Escape closes it.
  await expect(panel).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await first.focus()
  await page.keyboard.press("Enter")
  await expect(panelOf(page).getByLabel("Title")).toHaveValue("First")
})

test("saves each field of an issue as it is changed, and the title on Enter", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Fields")
  await createIssue(page, "Original title")
  const panel = await openPanel(page)

  const title = panel.getByLabel("Title")
  await title.fill("Reverted")
  await title.press("Escape")
  await expect(title).toHaveValue("Original title")
  await expect(panel).toBeVisible()
  await title.fill("Better title")
  await title.press("Enter")
  await expect.poll(() => issueText(folder)).toContain('title: "Better title"\n')
  await expect(page.getByRole("button", { name: "Issue 1: Better title" })).toBeVisible()

  await panel.getByLabel("Priority").selectOption("high")
  await expect.poll(() => issueText(folder)).toContain("priority: high\n")
  await panel.getByLabel("Due date").fill("2026-12-24")
  await expect.poll(() => issueText(folder)).toContain('due_date: "2026-12-24"\n')
  await panel.getByLabel("Add a tag").fill("backend")
  await panel.getByLabel("Add a tag").press("Enter")
  await expect(panel.getByRole("list", { name: "Tags of this issue" })).toContainText("backend")
  await expect.poll(() => issueText(folder)).toContain("tags:\n  - backend\n")
  await panel.getByRole("button", { name: "Remove tag backend" }).click()
  await expect.poll(() => issueText(folder)).not.toContain("backend")

  await panel.getByLabel("Status").selectOption("todo")
  await expect.poll(() => titles(page, "Todo")).toEqual(["Better title"])
  expect(await issueText(folder)).toContain("status: todo\n")
  expect(await issueText(folder)).toContain('title: "Better title"\n')
})

test("edits a description under the content policy; saving it creates a revision", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  await createWorkspace(app, folder, "Editing")
  await createIssue(page, "With a description", undefined, "First paragraph.")
  const panel = await openPanel(page)
  await expect(panel.getByRole("radio", { name: "Preview" })).toBeChecked()
  await expect(panel.getByText("First paragraph.")).toBeVisible()
  const before = await revisions(folder)

  await typeInDescription(page, panel, "\n\n## Added\n\nSecond *paragraph*.")
  await expect(panel.getByText("Unsaved changes")).toBeVisible()
  // The editor is styled, which it is only when its style sheet was accepted.
  expect(await panel.locator(".cm-editor").evaluate((element) => getComputedStyle(element).display)).toBe("flex")
  // Undo and redo are the editor's own.
  await page.keyboard.press("ControlOrMeta+z")
  await expect(editorIn(panel)).not.toContainText("Second")
  // Redo is Ctrl+Y on Windows; Ctrl/Cmd+Shift+Z is the editor's key for it only elsewhere. The Z is a
  // capital on purpose: "Shift+z" would hold Shift and still send the key of an unshifted z, which no
  // keyboard does, and which the editor reads as undo.
  await page.keyboard.press(process.platform === "win32" ? "Control+y" : "ControlOrMeta+Shift+Z")
  await expect(editorIn(panel)).toContainText("Second *paragraph*.")

  // Ctrl/Cmd+Enter saves, like Ctrl/Cmd+S.
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect(panel.getByRole("radio", { name: "Preview" })).toBeChecked()
  await expect(panel.getByRole("heading", { name: "Added" })).toBeVisible()
  const saved = await issueText(folder)
  expect(saved).toContain("First paragraph.\n\n## Added\n\nSecond *paragraph*.\n")
  expect(await revisions(folder)).toBe(before + 1)
  expect(await draftFiles(folder)).toEqual([])

  // Cancel asks before it throws text away, and then leaves the file alone.
  await typeInDescription(page, panel, "\n\nNever saved.")
  await panel.getByRole("button", { name: "Cancel" }).click()
  const question = page.getByRole("dialog", { name: "Discard changes" })
  await question.getByRole("button", { name: "Keep editing" }).click()
  await expect(editorIn(panel)).toContainText("Never saved.")
  await panel.getByRole("button", { name: "Cancel" }).click()
  await question.getByRole("button", { name: "Discard" }).click()
  await expect(panel.getByRole("radio", { name: "Preview" })).toBeChecked()
  expect(await issueText(folder)).toBe(saved)
  expect(errors).toEqual([])
})

test("shows one draft in the side panel and in the tab of the same issue", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Shared draft")
  await createIssue(page, "Shared", undefined, "Saved text.")
  const panel = await openPanel(page)
  await typeInDescription(page, panel, " Typed in the panel.")
  await expect(page.getByRole("tab", { name: "Board" }).getByRole("img", { name: "unsaved changes" })).toBeVisible()

  await panel.getByRole("button", { name: "Open in a tab" }).click()
  const tab = page.getByRole("tab", { name: "#1 Shared" })
  await expect(tab.getByRole("img", { name: "unsaved changes" })).toBeVisible()
  const view = page.getByRole("main").getByRole("article", { name: "Issue 1" })
  await expect(editorIn(view)).toContainText("Saved text. Typed in the panel.")
  await editorIn(view).click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type(" Typed in the tab.")

  // Drafts survive switching tabs: the panel shows what was typed in the tab.
  await page.getByRole("tab", { name: "Board" }).click()
  await expect(editorIn(panel)).toContainText("Saved text. Typed in the panel. Typed in the tab.")
  expect(await issueText(folder)).not.toContain("Typed in")

  await panel.getByRole("button", { name: "Save" }).click()
  await expect(panel.getByRole("radio", { name: "Preview" })).toBeChecked()
  expect(await issueText(folder)).toContain("Saved text. Typed in the panel. Typed in the tab.\n")
  await expect(tab.getByRole("img", { name: "unsaved changes" })).toBeHidden()
  await tab.click()
  await expect(view.getByText("Saved text. Typed in the panel. Typed in the tab.")).toBeVisible()
})

test("scenario A: a description edited in another program and a priority set in the app both survive", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Scenario A")
  await createIssue(page, "Both sides", undefined, "As written in napkid.")
  const panel = await openPanel(page)
  await expect(panel.getByText("As written in napkid.")).toBeVisible()

  const original = await issueText(folder)
  await writeFile(issuePath(folder), original.replace("As written in napkid.", "As rewritten in another editor."))
  await panel.getByLabel("Priority").selectOption("urgent")

  await expect.poll(() => issueText(folder)).toContain("priority: urgent\n")
  expect(await issueText(folder)).toContain("As rewritten in another editor.")
  await expect(panel.getByText("As rewritten in another editor.")).toBeVisible()
  await expect(panel.getByLabel("Priority")).toHaveValue("urgent")
})

test("scenario B: a description changed on both sides is a conflict; both versions stay and nothing is overwritten", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Scenario B")
  await createIssue(page, "Conflict", undefined, "The common start.")
  const panel = await openPanel(page)
  await typeInDescription(page, panel, " My addition.")

  const theirs = (await issueText(folder)).replace("The common start.", "Their rewrite.")
  await writeFile(issuePath(folder), theirs)
  await page.keyboard.press("ControlOrMeta+s")

  // Whether the save or the watcher is first to notice, the outcome is the same.
  const notice = panel.getByRole("alert").filter({ hasText: "changed outside napkid" })
  await expect(notice).toBeVisible()
  await expect(panel.getByRole("button", { name: "Save", exact: true })).toBeDisabled()
  expect(await issueText(folder)).toBe(theirs)

  // Both versions are in front of the user.
  await notice.getByRole("button", { name: "Compare versions" }).click()
  await expect(panel.getByLabel("Current version of the description")).toHaveValue("Their rewrite.")
  const mine = panel.getByRole("textbox", { name: "Your version of the description" })
  await expect(mine).toContainText("The common start. My addition.")
  expect(await issueText(folder)).toBe(theirs)

  // Choosing one's own version is a decision made with both in view; the other one stays in the history.
  const before = await revisions(folder)
  await panel.getByRole("button", { name: "Save my version" }).click()
  await expect(panel.getByRole("radio", { name: "Preview" })).toBeChecked()
  expect(await issueText(folder)).toContain("The common start. My addition.\n")
  expect(await revisions(folder)).toBe(before + 2)
  const history = join(folder, ".napkid", "history", "000001")
  const snapshots = (await readdir(history)).filter((name) => name.endsWith(".md")).sort()
  expect(await readFile(join(history, snapshots.at(-2) ?? ""), "utf8")).toBe(theirs)
})

test("scenario B: reloading the current text keeps the user's own text at hand", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Scenario B reload")
  await createIssue(page, "Conflict", undefined, "The common start.")
  const panel = await openPanel(page)
  await typeInDescription(page, panel, " My addition.")
  const theirs = (await issueText(folder)).replace("The common start.", "Their rewrite.")
  await writeFile(issuePath(folder), theirs)

  const notice = panel.getByRole("alert").filter({ hasText: "changed outside napkid" })
  await notice.getByRole("button", { name: "Reload current text" }).click()
  await expect(editorIn(panel)).toContainText("Their rewrite.")
  await expect(panel.getByLabel("Your earlier text")).toHaveValue("The common start. My addition.")
  await expect(notice).toBeHidden()
  expect(await issueText(folder)).toBe(theirs)
})

test("scenario G: a draft that was backed up before the app was killed is offered again; the file is untouched", async ({
  launch,
  folder,
}) => {
  const first = await launch()
  await createWorkspace(first, folder, "Scenario G")
  await createIssue(first.page, "Interrupted", undefined, "Saved before the crash.")
  const panel = await openPanel(first.page)
  await typeInDescription(first.page, panel, " Typed and never saved.")
  // About two seconds after typing stops, the draft is on disk (spec 10.7).
  await expect.poll(() => draftFiles(folder)).toEqual(["000001-description.json"])
  const saved = await issueText(folder)
  expect(saved).not.toContain("never saved")

  await endAbruptly(first.electron)

  const second = await launch({ afterAnotherInstance: true })
  const { page } = second
  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Scenario G/ })
    .click()
  const recovered = page.getByRole("region", { name: "Recovered drafts" })
  await expect(recovered).toContainText("#1 Interrupted")
  await expect(recovered.getByRole("button", { name: "Recover" })).toBeVisible()
  await expect(recovered.getByRole("button", { name: "Discard" })).toBeVisible()
  expect(await issueText(folder)).toBe(saved)

  await recovered.getByRole("button", { name: "Recover" }).click()
  const reopened = panelOf(page)
  await expect(editorIn(reopened)).toContainText("Saved before the crash. Typed and never saved.")
  await expect(recovered).toBeHidden()
  // Recovering loads the text; only a save changes the file.
  expect(await issueText(folder)).toBe(saved)

  await reopened.getByRole("button", { name: "Save" }).click()
  await expect(reopened.getByRole("radio", { name: "Preview" })).toBeChecked()
  expect(await issueText(folder)).toContain("Saved before the crash. Typed and never saved.\n")
  expect(await draftFiles(folder)).toEqual([])
})

test("scenario J: a remote image is not requested, raw HTML does not run, and a link opens only after a yes", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await stubLinks(app)
  await createWorkspace(app, folder, "Scenario J")
  const requests: string[] = []
  page.on("request", (request) => requests.push(request.url()))
  await createIssue(
    page,
    "Untrusted",
    undefined,
    [
      "Before the picture.",
      "",
      "![A chart](https://example.com/chart.png)",
      "",
      '<img src="https://example.com/raw.png" onerror="window.napkidRan = true">',
      "",
      "<script>window.napkidRan = true</script>",
      "",
      "[Documentation](https://example.com/docs) and [plain](http://example.com/plain) and [local](file:///etc/hosts)",
      "and [script](javascript:window.napkidRan=true).",
    ].join("\n"),
  )
  const panel = await openPanel(page)

  // The text stays readable: the alternative text and the address, as text.
  await expect(panel.getByText("Before the picture.")).toBeVisible()
  await expect(panel.getByText("Image: A chart (https://example.com/chart.png)")).toBeVisible()
  await expect(panel.getByText('<img src="https://example.com/raw.png"', { exact: false })).toBeVisible()
  expect(await panel.locator("img, script, iframe").count()).toBe(0)
  expect(await page.evaluate(() => "napkidRan" in window)).toBe(false)
  expect(requests.filter((url) => !url.startsWith(APP_ORIGIN))).toEqual([])

  // A link asks first, with the whole address, and opens nothing when the answer is no.
  await panel.getByRole("link", { name: "Documentation" }).click()
  await expect.poll(async () => (await links(app)).asked.length).toBe(1)
  expect((await links(app)).asked[0]).toEqual({
    message: "Open this link in your browser?",
    detail: "https://example.com/docs",
    buttons: ["Open Link", "Copy Link", "Cancel"],
  })
  expect((await links(app)).opened).toEqual([])

  await answerLinksWith(app, "Open Link")
  await panel.getByRole("link", { name: "Documentation" }).click()
  await expect.poll(async () => (await links(app)).opened).toEqual(["https://example.com/docs"])

  // Only https opens, whatever the answer; the address can be copied.
  for (const name of ["plain", "local", "script"]) {
    await panel.getByRole("link", { name }).click()
  }
  await expect.poll(async () => (await links(app)).asked.length).toBe(5)
  const record = await links(app)
  expect(record.asked.slice(2).map((question) => [question.message, question.buttons])).toEqual([
    ["This link was not opened", ["Copy Link", "Close"]],
    ["This link was not opened", ["Copy Link", "Close"]],
    ["This link was not opened", ["Copy Link", "Close"]],
  ])
  expect(record.asked[3]?.detail).toContain("file:///etc/hosts")
  expect(record.opened).toEqual(["https://example.com/docs"])
  expect(await page.evaluate(() => "napkidRan" in window)).toBe(false)
  // The keyboard reaches a link as well.
  await panel.getByRole("link", { name: "plain" }).press("Enter")
  await expect.poll(async () => (await links(app)).asked.length).toBe(6)

  // The window itself never went anywhere, and nothing was requested from outside.
  expect(page.url()).toBe(`${APP_ORIGIN}index.html`)
  expect(requests.filter((url) => !url.startsWith(APP_ORIGIN))).toEqual([])
})

test("asks Save, Discard, or Cancel before unsaved text would be lost: closing a tab, and closing the window", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Unsaved")
  await createIssue(page, "Careful", undefined, "Saved.")
  const panel = await openPanel(page)
  await panel.getByRole("button", { name: "Open in a tab" }).click()
  const view = page.getByRole("main").getByRole("article", { name: "Issue 1" })
  await typeInDescription(page, view, " Not saved yet.")
  const saved = await issueText(folder)
  const question = page.getByRole("dialog", { name: "Unsaved changes" })

  // Closing the tab asks, also while the side panel shows the same issue. Cancel leaves everything as it was.
  await page.getByRole("button", { name: "Close #1 Careful" }).click()
  await expect(question).toContainText("issue #1")
  await question.getByRole("button", { name: "Cancel" }).click()
  await expect(editorIn(view)).toContainText("Saved. Not saved yet.")
  // Escape is Cancel too.
  await page.keyboard.press("ControlOrMeta+w")
  await expect(question).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(question).toBeHidden()
  await expect(editorIn(view)).toContainText("Saved. Not saved yet.")

  // Closing the window asks as well, and Cancel keeps it open.
  await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await expect(question).toBeVisible()
  await question.getByRole("button", { name: "Cancel" }).click()
  await expect(editorIn(view)).toContainText("Saved. Not saved yet.")
  expect(await issueText(folder)).toBe(saved)

  // Discard closes the tab without touching the file, and removes the backup of the draft.
  await page.getByRole("button", { name: "Close #1 Careful" }).click()
  await question.getByRole("button", { name: "Discard" }).click()
  await expect(page.getByRole("tab", { name: "#1 Careful" })).toBeHidden()
  expect(await issueText(folder)).toBe(saved)
  expect(await draftFiles(folder)).toEqual([])

  // Save on the way out: the window closes only after the text is in the file.
  await typeInDescription(page, panelOf(page), " Saved on the way out.")
  const closed = app.electron.waitForEvent("close")
  await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await question.getByRole("button", { name: "Save" }).click()
  await closed
  expect(await issueText(folder)).toContain("Saved. Saved on the way out.\n")
  expect(await readdir(join(folder, ".napkid"))).not.toContain("lock")
})

test("shows a deleted or broken file as such in the open view, and keeps unsaved text as a draft", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Gone")
  await createIssue(page, "Fragile", undefined, "Saved.")
  const panel = await openPanel(page)
  await typeInDescription(page, panel, " Unsaved.")
  const original = await issueText(folder)

  // The file becomes invalid: the view turns read-only and says why.
  await writeFile(issuePath(folder), "no frontmatter any more\n")
  await expect(panel.getByRole("alert").filter({ hasText: "read-only until the file is fixed" })).toBeVisible()
  await expect(panel.getByLabel("Title")).toBeDisabled()
  await expect(panel.getByRole("button", { name: "Save", exact: true })).toBeDisabled()
  await expect(editorIn(panel)).toContainText("Saved. Unsaved.")
  await expect.poll(() => draftFiles(folder)).toEqual(["000001-description.json"])

  // It becomes valid again: the view is editable again, with the draft still in it.
  await writeFile(issuePath(folder), original)
  await expect(panel.getByLabel("Title")).toBeEnabled()
  await expect(editorIn(panel)).toContainText("Saved. Unsaved.")
  await panel.getByRole("button", { name: "Save", exact: true }).click()
  await expect(panel.getByRole("radio", { name: "Preview" })).toBeChecked()
  expect(await issueText(folder)).toContain("Saved. Unsaved.\n")
  await expect(cards(page, "Backlog")).toHaveCount(1)
})

test("reveals the file of an issue and copies its path without the page learning it", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Paths")
  await createIssue(page, "Where am I")
  await app.electron.evaluate(({ shell }) => {
    const revealed: string[] = []
    Object.assign(globalThis, { napkidRevealed: revealed })
    shell.showItemInFolder = (path: string) => {
      revealed.push(path)
    }
  })
  const panel = await openPanel(page)

  await panel.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: "Copy file path" }).click()
  await expect.poll(() => app.electron.evaluate(({ clipboard }) => clipboard.readText())).toBe(issuePath(folder))

  await panel.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: "Reveal in file manager" }).click()
  await expect
    .poll(() => app.electron.evaluate(() => (globalThis as unknown as { napkidRevealed: string[] }).napkidRevealed))
    .toEqual([issuePath(folder)])

  // Neither call hands the path back.
  const answers = await page.evaluate(async () => [
    await window.napkid.issues.reveal({ id: 1 }),
    await window.napkid.issues.copyPath({ id: 1 }),
  ])
  expect(answers).toEqual([
    { ok: true, data: null },
    { ok: true, data: null },
  ])
})
