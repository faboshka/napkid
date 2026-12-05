import { writeFile } from "node:fs/promises"
import type { Locator, Page } from "@playwright/test"
import { expect } from "./app"
import { issuePath, issueText, openPanel, panelOf } from "./issue-view"
import { createIssue, createWorkspace, issueFile, test, titles } from "./workspace"

// Where things are and how they look, in the built app. The styles are not applied where the
// component tests run, so what depends on them is looked at here (spec 12.1 to 12.5).

interface Box {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

const boxOf = (locator: Locator): Promise<Box> =>
  locator.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    return { left, right, top, bottom }
  })
const styleOf = (locator: Locator, property: string): Promise<string> =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property)
const heightOf = async (locator: Locator): Promise<number> => {
  const box = await boxOf(locator)
  return box.bottom - box.top
}
const TRANSPARENT = "rgba(0, 0, 0, 0)"

/** Takes the pointer to a corner of the window, where it is on nothing that changes under it. */
const pointerAway = (page: Page): Promise<void> => page.mouse.move(2, 2)

test("the header holds what belongs to the workspace on every tab, and the toolbar shows with the board alone", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Places")
  await createIssue(page, "First")
  const header = page.getByRole("banner")
  const find = page.getByRole("searchbox", { name: "Quick find" })
  const ofWorkspace = ["Archive", "Trash", "Settings", "Refresh", "Close workspace"]

  await expect(header).toContainText("Places")
  for (const name of ofWorkspace) {
    await expect(header.getByRole("button", { name, exact: true })).toBeVisible()
  }
  await expect(find).toBeVisible()
  await expect(page.getByRole("button", { name: "New issue" })).toBeVisible()

  for (const name of ["Archive", "Trash", "Settings"]) {
    await header.getByRole("button", { name, exact: true }).click()
    await expect(page.getByRole("tab", { name, selected: true })).toBeVisible()
    // The tools of the board are not offered where there is no board to use them on.
    await expect(find).toHaveCount(0)
    await expect(page.getByRole("button", { name: "New issue" })).toHaveCount(0)
    for (const other of ofWorkspace) {
      await expect(header.getByRole("button", { name: other, exact: true })).toBeVisible()
    }
  }

  // Refresh is at hand on the tab of an issue as well, and what another program wrote is on the board after it.
  await page.getByRole("tab", { name: "Board" }).click()
  await page.getByRole("button", { name: /^Issue 1:/ }).click({ modifiers: ["ControlOrMeta"] })
  await expect(page.getByRole("tab", { name: /^#1 First/, selected: true })).toBeVisible()
  await expect(find).toHaveCount(0)
  await writeFile(issuePath(folder, 2), issueFile(2, "Written elsewhere"))
  await header.getByRole("button", { name: "Refresh" }).click()
  await page.getByRole("tab", { name: "Board" }).click()
  await expect.poll(() => titles(page, "Todo")).toEqual(["Written elsewhere"])
  await expect(find).toBeVisible()
})

test("the arrow of a list is inside its box, on the board and in an issue", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Arrows")
  await createIssue(page, "First")
  const panel = await openPanel(page)

  const lists = [page.getByLabel("Sort"), panel.getByLabel("Status"), panel.getByLabel("Priority")]
  for (const list of lists) {
    await expect(list).toBeVisible()
    // The list draws no arrow of its own, which would sit against the edge.
    expect(await styleOf(list, "appearance")).toBe("none")
    const box = await boxOf(list)
    const arrow = await boxOf(list.locator("xpath=following-sibling::*[name()='svg']"))
    expect(arrow.right).toBeLessThanOrEqual(box.right - 8)
    expect(arrow.left).toBeGreaterThanOrEqual(box.left)
    expect(arrow.top).toBeGreaterThanOrEqual(box.top)
    expect(arrow.bottom).toBeLessThanOrEqual(box.bottom)
    // The text of the list ends before the arrow starts.
    expect(Number.parseFloat(await styleOf(list, "padding-right"))).toBeGreaterThanOrEqual(box.right - arrow.left)
  }
  // A click on the arrow is a click on the list.
  const status = panel.getByLabel("Status")
  const arrow = await boxOf(status.locator("xpath=following-sibling::*[name()='svg']"))
  const under = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.getAttribute("aria-label") ?? null,
    [(arrow.left + arrow.right) / 2, (arrow.top + arrow.bottom) / 2],
  )
  expect(under).toBe("Status")
})

test("a tab and its close button are one box, and the button shows under the pointer or when the tab is selected", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Tabs")
  await createIssue(page, "First")
  await createIssue(page, "Second")
  await page.getByRole("button", { name: /^Issue 1:/ }).click({ modifiers: ["ControlOrMeta"] })
  await page.getByRole("tab", { name: "Board" }).click()
  await page.getByRole("button", { name: /^Issue 2:/ }).click({ modifiers: ["ControlOrMeta"] })
  const tab = page.getByRole("tab", { name: /^#1 First/ })
  const close = page.getByRole("button", { name: "Close #1 First" })
  const whole = tab.locator("xpath=..")
  await pointerAway(page)

  // The tab of issue 2 is the selected one: its button shows, and the one of issue 1 does not.
  await expect(page.getByRole("tab", { name: /^#2 Second/, selected: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Close #2 Second" })).toHaveCSS("opacity", "1")
  await expect(close).toHaveCSS("opacity", "0")
  await expect(whole).toHaveCSS("background-color", TRANSPARENT)
  const [outer, inner, label] = [await boxOf(whole), await boxOf(close), await boxOf(tab)]
  expect(inner.left).toBeGreaterThanOrEqual(label.right - 1)
  expect(inner.right).toBeLessThanOrEqual(outer.right)
  expect(inner.top).toBeGreaterThanOrEqual(outer.top)
  expect(inner.bottom).toBeLessThanOrEqual(outer.bottom)

  // Under the pointer the whole tab takes one color, the button included, and the button shows.
  await tab.hover()
  await expect(close).toHaveCSS("opacity", "1")
  await expect(whole).not.toHaveCSS("background-color", TRANSPARENT)
  await expect(tab).toHaveCSS("background-color", TRANSPARENT)
  // It kept its place while it did not show: the tab is as wide as it was.
  expect(await boxOf(whole)).toEqual(outer)

  // The keyboard does not land on a button that nobody sees: it shows as soon as the focus is in the tab.
  await pointerAway(page)
  await expect(close).toHaveCSS("opacity", "0")
  await tab.focus()
  await expect(close).toHaveCSS("opacity", "1")
  await page.keyboard.press("Tab")
  await expect(close).toBeFocused()
  await expect(close).toHaveCSS("opacity", "1")
  await page.keyboard.press("Enter")
  await expect(tab).toHaveCount(0)
})

test("the title of an issue reads as text until the pointer is on it or it is being changed", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Title")
  const long = "A title that is long enough to need more than one line in a side panel of the usual width"
  await createIssue(page, long)
  const panel = await openPanel(page)
  const title = panel.getByLabel("Title")
  await pointerAway(page)

  // No box around it and no ground of its own, and all of it can be read: it takes the lines it needs.
  await expect(title).toHaveValue(long)
  await expect(title).toHaveCSS("border-top-color", TRANSPARENT)
  await expect(title).toHaveCSS("background-color", TRANSPARENT)
  // The field takes its height after its text is in it, so the height is waited for.
  await expect.poll(() => title.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true)
  const lineHeight = Number.parseFloat(await styleOf(title, "line-height"))
  await expect.poll(() => heightOf(title)).toBeGreaterThan(1.5 * lineHeight)

  await title.hover()
  await expect(title).not.toHaveCSS("border-top-color", TRANSPARENT)

  // A click makes it a field. Enter saves and does not break the line.
  await title.click()
  await expect(title).toBeFocused()
  await expect(title).not.toHaveCSS("background-color", TRANSPARENT)
  await title.fill("Short")
  await page.keyboard.press("Enter")
  await expect.poll(() => issueText(folder)).toContain('title: "Short"\n')
  await expect(title).toHaveValue("Short")
  await expect.poll(() => heightOf(title)).toBeLessThan(1.5 * lineHeight + 12)

  // Text that is pasted with line breaks becomes one line.
  await title.click()
  await title.selectText()
  // Pasted by the main process: the page itself has no way to the clipboard.
  await app.electron.evaluate(({ BrowserWindow, clipboard }) => {
    clipboard.writeText("Two\nlines")
    BrowserWindow.getAllWindows()[0]?.webContents.paste()
  })
  await expect(title).toHaveValue("Two lines")
  await page.keyboard.press("Escape")
  await expect(title).toHaveValue("Short")
  await expect(panelOf(page)).toBeVisible()
})
