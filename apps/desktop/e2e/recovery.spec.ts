import { createHash } from "node:crypto"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, type RunningApp } from "./app"
import { issueText } from "./issue-view"
import { contents, createIssue, createWorkspace, test, titles } from "./workspace"

// What can stand between the user and a workspace on disk when it is opened (spec 5.8, 7.9, 10.5).

const hashOf = (text: string): string => `sha256:${createHash("sha256").update(text).digest("hex")}`

/**
 * A workspace with one issue and a change that a crash left behind and that cannot be finished, as
 * the recovery screen stands in front of it.
 */
async function interrupted(app: RunningApp, folder: string) {
  const { page } = app
  await createWorkspace(app, folder, "Interrupted")
  await createIssue(page, "Half changed")
  await page.getByRole("button", { name: "Close workspace" }).click()
  await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible()

  // What a crash leaves when it comes after a change was recorded and before it was applied: the
  // record of the change, and what it was going to write. Here the issue file is no longer what the
  // change was based on, so the app can neither finish the change nor call it finished.
  const current = await issueText(folder)
  const intended = current.replace("Half changed", "Changed by the interrupted change")
  const transactions = join(folder, ".napkid", "recovery", "transactions")
  await mkdir(join(transactions, "interrupted-1"), { recursive: true })
  await writeFile(join(transactions, "interrupted-1", "0001"), intended)
  const record = `${JSON.stringify(
    {
      format: 1,
      id: "interrupted-1",
      created_at: "2026-11-20T10:00:00Z",
      operation: "Change issue 1",
      steps: [
        {
          op: "put",
          staged: ".napkid/recovery/transactions/interrupted-1/0001",
          target: "000001.md",
          before: hashOf("What the file held when the change began."),
          after: hashOf(intended),
        },
      ],
    },
    null,
    2,
  )}\n`
  await writeFile(join(transactions, "interrupted-1.json"), record)

  const recent = page.getByRole("navigation", { name: "Recent workspaces" })
  await recent.getByRole("button", { name: /^Interrupted/ }).click()
  const screen = page.getByRole("dialog", { name: "An interrupted change could not be completed" })
  await expect(screen).toContainText("Change issue 1")
  return { current, intended, record, transactions, screen }
}

test("INV-5: a workspace with a change that cannot be finished stays closed, says what the change is, and opens once it is set aside", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const { current, intended, record, transactions, screen } = await interrupted(app, folder)
  await expect(screen).toContainText("It was changed by something else.")
  await expect(screen.getByRole("list", { name: "Files of this change" }).getByRole("listitem")).toHaveText([
    "000001.md",
  ])
  await expect(screen).toContainText("Kept in .napkid/recovery/transactions/interrupted-1.")
  await expect(page.getByRole("tab", { name: "Board" })).toHaveCount(0)
  // The workspace is not held while it waits for the answer.
  expect(await readdir(join(folder, ".napkid"))).not.toContain("lock")

  // Trying again changes nothing while the file is what it is, and the screen says that it was tried.
  await expect(screen.getByRole("status")).toBeEmpty()
  await screen.getByRole("button", { name: "Try again" }).click()
  await expect(screen.getByRole("status")).toHaveText("Tried again just now. The change still cannot be completed.")
  await expect(screen).toBeVisible()
  await expect(page.getByRole("tab", { name: "Board" })).toHaveCount(0)
  expect(await issueText(folder)).toBe(current)

  await screen.getByRole("button", { name: "Keep the files, set the change aside" }).click()
  await expect(page.getByRole("tab", { name: "Board" })).toBeVisible()
  expect(await titles(page, "Backlog")).toEqual(["Half changed"])
  await expect(page.getByText("The interrupted change was set aside.")).toContainText(
    ".napkid/recovery/set-aside/interrupted-1",
  )

  // The files are as they were, and what the change was going to write is where the app said.
  expect(await issueText(folder)).toBe(current)
  const aside = join(folder, ".napkid", "recovery", "set-aside", "interrupted-1")
  expect(await readFile(join(aside, "staged", "0001"), "utf8")).toBe(intended)
  expect(await readFile(join(aside, "journal.json"), "utf8")).toBe(record)
  expect(await readdir(transactions)).toEqual([])

  // And the workspace takes changes again.
  await createIssue(page, "After the recovery")
  expect(await titles(page, "Backlog")).toEqual(["After the recovery", "Half changed"])
})

test("INV-14: told to try again and, before the answer is there, to set the change aside, the app does one after the other and opens the workspace", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  const { current, intended, screen } = await interrupted(app, folder)

  // Both in one go, as by a hand that is quicker than the disk: the second is sent while the first
  // is still at work. Each used to meet the lock of the other, and the second was told that the
  // workspace is open in another window (docs/_internal/notes/2026-12-03-two-openings-at-once.md).
  await screen.evaluate((dialog) => {
    const press = (name: string) => {
      const button = [...dialog.querySelectorAll("button")].find((one) => one.textContent === name)
      if (button === undefined) {
        throw new Error(`The recovery screen has no button "${name}".`)
      }
      button.click()
    }
    press("Try again")
    press("Keep the files, set the change aside")
  })

  await expect(page.getByRole("tab", { name: "Board" })).toBeVisible()
  await expect(page.getByText("The interrupted change was set aside.")).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByText("open in another napkid window")).toHaveCount(0)
  await expect.poll(() => titles(page, "Backlog")).toEqual(["Half changed"])
  expect(await issueText(folder)).toBe(current)
  const aside = join(folder, ".napkid", "recovery", "set-aside", "interrupted-1")
  expect(await readFile(join(aside, "staged", "0001"), "utf8")).toBe(intended)
})

test("scenario H: a workspace written by a newer napkid is not opened, and no file of it is changed", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "From a later version")
  await createIssue(page, "Kept as it is")
  await page.getByRole("button", { name: "Close workspace" }).click()
  await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible()

  const config = join(folder, ".napkid", "config.yaml")
  const written = await readFile(config, "utf8")
  expect(written).toMatch(/^schema_version: 1$/m)
  await writeFile(config, written.replace(/^schema_version: 1$/m, "schema_version: 2"))
  const before = await contents(folder)

  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^From a later version/ })
    .click()
  await expect(page.getByRole("alert")).toContainText(
    "This workspace was written by a newer version of napkid (format 2). Update napkid to open it. Nothing was changed.",
  )
  // Nothing is offered that would open it anyway, and nothing was written: no lock, no repair.
  await expect(page.getByRole("tab", { name: "Board" })).toHaveCount(0)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(await contents(folder)).toEqual(before)

  // The folder is not taken for an empty one either: Create workspace opens what is there, and so refuses too.
  await app.electron.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] })
  }, folder)
  await page.getByRole("button", { name: "Create workspace" }).click()
  await expect(page.getByRole("alert").filter({ hasText: "newer version of napkid" })).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(await contents(folder)).toEqual(before)
})
