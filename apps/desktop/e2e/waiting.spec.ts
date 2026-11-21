import { chmod, readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { expect } from "./app"
import { historyFolder, issueText, openPanel, revisions } from "./issue-view"
import { createIssue, createWorkspace, test, titles } from "./workspace"

// A change that is recorded and cannot be finished (spec 10.4), in the built app.
//
// The test needs a file that cannot be written now and can be later. On macOS and Linux a folder
// without write permission does that. On Windows a file is blocked by a program that holds it open;
// the core has a test of its own for that there (integration/real-directory.test.ts), and what the
// window does with a waiting change is the same on every system.

test("a change that cannot be finished waits, says so on every tab, and is finished with Try again", async ({
  launch,
  folder,
}) => {
  test.skip(process.platform === "win32", "Taking the write permission from a folder does not block a file on Windows.")
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Waiting")
  await createIssue(page, "First")
  const panel = await openPanel(page)
  const banner = page.getByRole("alert", { name: "A change is waiting" })
  await expect(banner).toHaveCount(0)

  // The history of the issue cannot be written to: the revision of the next change has nowhere to go.
  await chmod(historyFolder(folder), 0o555)
  try {
    await panel.getByRole("combobox", { name: "Status" }).selectOption("todo")

    await expect(banner).toContainText("Change issue 1 is recorded and not finished yet.")
    await expect(banner).toContainText("Permission denied: .napkid/history/000001/000002.md.")
    await expect(banner).toContainText("Nothing is lost")
    // The issue file is written already, and its revision is not: the change is half-way, and recorded.
    expect(await issueText(folder)).toMatch(/^status: todo$/m)
    expect(await revisions(folder)).toBe(1)
    expect(await readdir(join(folder, ".napkid", "recovery", "transactions"))).not.toEqual([])

    // Nothing else is let in meanwhile, and the reason is said where the user asked.
    await page.getByRole("button", { name: "New issue" }).click()
    const dialog = page.getByRole("dialog", { name: "New issue" })
    await dialog.getByLabel("Title").fill("Must wait")
    await dialog.getByRole("button", { name: "Create issue" }).click()
    await expect(dialog.getByRole("alert")).toContainText("An earlier change is still waiting")
    await dialog.getByRole("button", { name: "Cancel" }).click()

    // Trying while the folder is still closed says so, and the banner stays, on other tabs too.
    await banner.getByRole("button", { name: "Try again" }).click()
    await expect(banner).toContainText("Still blocked: Permission denied: .napkid/history/000001/000002.md.")
    await page.getByRole("button", { name: "Settings", exact: true }).click()
    await expect(page.getByRole("tab", { name: "Settings", selected: true })).toBeVisible()
    await expect(banner).toBeVisible()

    await chmod(historyFolder(folder), 0o755)
    await banner.getByRole("button", { name: "Try again" }).click()
    await expect(banner).toHaveCount(0)
    // What was said while the change waited is taken off the screen with it.
    await page.getByRole("tab", { name: "Board" }).click()
    await expect(panel.getByRole("alert")).toHaveCount(0)
    await expect(panel.getByRole("combobox", { name: "Status" })).toHaveValue("todo")
  } finally {
    // Whatever happened, the folder of the test has to be removable.
    await chmod(historyFolder(folder), 0o755)
  }

  // Through: the revision is there and is the file (INV-6), and nothing of the transaction is left.
  expect(await revisions(folder)).toBe(2)
  expect(await readFile(join(historyFolder(folder), "000002.md"), "utf8")).toBe(await issueText(folder))
  expect(await readdir(join(folder, ".napkid", "recovery", "transactions"))).toEqual([])
  await page.getByRole("tab", { name: "Board" }).click()
  expect(await titles(page, "Todo")).toEqual(["First"])
  // And the workspace takes changes again.
  await createIssue(page, "Now it goes")
  expect(await titles(page, "Backlog")).toEqual(["Now it goes"])
})
