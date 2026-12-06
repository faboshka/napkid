import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { expect } from "./app"
import { contents, createIssue, createWorkspace, test, titles } from "./workspace"

// A page that fails while it is drawn (spec 12.15). No defect is known that does it, so one is made
// from outside: the cards are taken out of the page behind the back of the app, and the app is then
// made to take them out itself. It finds them gone, which is a failure in the middle of drawing.

async function failWhileDrawing(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: /^Issue \d+:/ })).toHaveCount(2)
  await page.evaluate(() => {
    const [first, second] = [...document.querySelectorAll('[aria-label^="Issue "]')]
    if (first === undefined || second === undefined) {
      throw new Error("The board does not show two cards.")
    }
    // Each card with everything the app put around it: up to where the two have the same parent.
    const whole = (card: Element, other: Element): Element => {
      let element = card
      while (element.parentElement !== null && !element.parentElement.contains(other)) {
        element = element.parentElement
      }
      return element
    }
    const taken = [whole(first, second), whole(second, first)]
    for (const element of taken) {
      element.remove()
    }
  })
  await page.getByRole("searchbox", { name: "Quick find" }).fill("no issue has this title")
}

test("INV-13: a page that fails while it draws says so, changes no file, and comes back when the window is loaded again or the workspace is closed", async ({
  launch,
  folder,
  userDataDirectory,
}) => {
  const app = await launch()
  const { page } = app
  const log = () => readFile(join(userDataDirectory, "logs", "napkid.log"), "utf8")
  await createWorkspace(app, folder, "Fails while drawing")
  await createIssue(page, "Kept on disk")
  await createIssue(page, "Kept as well")
  const before = await contents(folder)

  await failWhileDrawing(page)
  const failure = page.getByRole("alert").filter({ hasText: "napkid could not show this window" })
  await expect(failure).toBeVisible()
  await expect(failure).toContainText("The files of your workspace are not affected")
  // Nothing of the board is left, and the window is not blank either.
  await expect(page.getByRole("tab", { name: "Board" })).toHaveCount(0)
  await failure.getByText("What failed").click()
  await expect(failure.locator("pre")).not.toBeEmpty()
  expect(await contents(folder)).toEqual(before)

  // The log says where it failed (spec 12.15), and the screen says that it does.
  await expect(failure).toContainText("Where in the app it failed is written to the log.")
  const entries = async () => (await log()).split("The page failed while it was drawn: ").slice(1)
  // Two cards failed in the one draw. That is one failed draw, and one entry.
  await expect.poll(entries).toHaveLength(1)
  expect(await log()).toContain("ERROR The page failed while it was drawn: ")
  const entry = (await entries())[0] ?? ""
  expect(entry).toMatch(/^[A-Za-z]+\n {4}thrown:/)
  expect(entry).toMatch(/\n {4}components:\n {6}at \S/)
  // Nothing of an issue, and nothing of what the screen shows as the message of the error.
  const message = ((await failure.locator("pre").textContent()) ?? "").split(": ").slice(1).join(": ").trim()
  expect(message).not.toBe("")
  for (const text of ["Kept on disk", "Kept as well", "no issue has this title", message]) {
    expect(await log()).not.toContain(text)
  }

  // Loaded again, the window shows the workspace, which was open all the while.
  await failure.getByRole("button", { name: "Load the window again" }).click()
  await expect(page.getByRole("tab", { name: "Board" })).toBeVisible()
  await expect(failure).toHaveCount(0)
  await expect.poll(() => titles(page, "Backlog")).toEqual(["Kept as well", "Kept on disk"])
  expect(await contents(folder)).toEqual(before)

  // A window that fails again can let go of the workspace: it is then closed, and opens from the list.
  await failWhileDrawing(page)
  await expect(failure).toBeVisible()
  await expect.poll(entries).toHaveLength(2)
  await failure.getByRole("button", { name: "Close the workspace" }).click()
  await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible()
  await expect(failure).toHaveCount(0)
  expect(await readdir(join(folder, ".napkid"))).not.toContain("lock")
  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Fails while drawing/ })
    .click()
  await expect(page.getByRole("tab", { name: "Board" })).toBeVisible()
  await expect.poll(() => titles(page, "Backlog")).toEqual(["Kept as well", "Kept on disk"])
})
