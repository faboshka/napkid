import { readdir, readFile } from "node:fs/promises"
import { basename, join } from "node:path"
import { expect, type RunningApp } from "./app"
import { openPanel } from "./issue-view"
import { createIssue, createWorkspace, test } from "./workspace"

// The shell of the app (spec 12.13): the log, the Help menu, and what it remembers of its window.

const RELEASES = "https://github.com/faboshka/napkid/releases"

interface HelpRecord {
  asked: string[]
  opened: string[]
  shown: string[]
  answer: string
}

/** Replaces the question, the browser hand-over, and the file manager of the main process: none is really used. */
async function stubSystem(app: RunningApp): Promise<void> {
  await app.electron.evaluate(({ dialog, shell }) => {
    const record: HelpRecord = { asked: [], opened: [], shown: [], answer: "Cancel" }
    Object.assign(globalThis, { napkidHelp: record })
    dialog.showMessageBox = ((...parameters: unknown[]) => {
      const options = parameters.at(-1) as { detail: string; buttons: string[]; cancelId: number }
      record.asked.push(options.detail)
      const chosen = options.buttons.indexOf(record.answer)
      return Promise.resolve({ response: chosen === -1 ? options.cancelId : chosen, checkboxChecked: false })
    }) as typeof dialog.showMessageBox
    shell.openExternal = (url: string) => {
      record.opened.push(url)
      return Promise.resolve()
    }
    shell.openPath = (path: string) => {
      record.shown.push(path)
      return Promise.resolve("")
    }
  })
}

const recorded = (app: RunningApp): Promise<HelpRecord> =>
  app.electron.evaluate(() => (globalThis as unknown as { napkidHelp: HelpRecord }).napkidHelp)
const chooseInMenu = (app: RunningApp, id: string): Promise<void> =>
  app.electron.evaluate(({ Menu }, item) => {
    Menu.getApplicationMenu()?.getMenuItemById(item)?.click()
  }, id)

test("keeps a log in the profile folder that says what ran, and holds nothing of an issue", async ({
  launch,
  folder,
  userDataDirectory,
}) => {
  const app = await launch()
  await createWorkspace(app, folder, "Nobody's business either")
  await createIssue(app.page, "A title that is nobody's business", undefined, "A text that is nobody's business.")

  const logs = join(userDataDirectory, "logs")
  expect(await readdir(logs)).toEqual(["napkid.log"])
  const log = await readFile(join(logs, "napkid.log"), "utf8")
  expect(log).toMatch(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z INFO {2}\S+ \d+\.\d+\.\d+ started on (darwin|win32|linux) \w+\n/,
  )
  expect(log).not.toContain("nobody's business")
})

test("Help has About, shows the log folder, and asks before it hands the releases page to the browser", async ({
  launch,
  userDataDirectory,
}) => {
  const app = await launch()
  await stubSystem(app)

  const roles = await app.electron.evaluate(({ Menu }) => {
    const all = (items: Electron.MenuItem[]): Electron.MenuItem[] =>
      items.flatMap((item) => [item, ...all(item.submenu?.items ?? [])])
    return all(Menu.getApplicationMenu()?.items ?? []).map((item) => item.role)
  })
  expect(roles).toContain("about")
  expect(roles).toContain("help")

  await chooseInMenu(app, "open-log-folder")
  await expect.poll(async () => (await recorded(app)).shown).toHaveLength(1)
  const [shown] = (await recorded(app)).shown
  expect(shown?.endsWith(join(basename(userDataDirectory), "logs"))).toBe(true)

  // The releases page is a link like any other: the address is shown in full, and nothing opens on Cancel.
  await chooseInMenu(app, "open-releases")
  await expect.poll(async () => (await recorded(app)).asked).toHaveLength(1)
  expect((await recorded(app)).asked[0]).toContain(RELEASES)
  expect((await recorded(app)).opened).toEqual([])

  await app.electron.evaluate(() => {
    ;(globalThis as unknown as { napkidHelp: HelpRecord }).napkidHelp.answer = "Open Link"
  })
  await chooseInMenu(app, "open-releases")
  await expect.poll(async () => (await recorded(app)).opened).toEqual([RELEASES])
  // The browser of the system got the address. The window of the app went nowhere.
  expect(app.page.url()).toBe("napkid://app/index.html")
})

test("opens as it was left: the size of the window and the width of the side panel", async ({
  launch,
  folder,
  userDataDirectory,
}) => {
  const stored = () => readFile(join(userDataDirectory, "preferences.json"), "utf8")
  const sizeOf = (app: RunningApp) =>
    app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getSize())
  const divider = (app: RunningApp) => app.page.getByRole("separator", { name: "Width of the side panel" })

  const first = await launch()
  await createWorkspace(first, folder, "Remembered")
  await createIssue(first.page, "In the panel")
  // A size that fits the smallest screen a test runs on, and is none of the sizes the app starts with.
  await first.electron.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(820, 560)
  })
  await openPanel(first.page)
  await divider(first).focus()
  await first.page.keyboard.press("ArrowLeft")
  await first.page.keyboard.press("ArrowLeft")
  await expect(divider(first)).toHaveAttribute("aria-valuenow", "544")

  // Both are written a moment after they stopped changing, with nothing asked of the user.
  await expect.poll(stored).toContain('"panelWidth": 544')
  await expect.poll(stored).toMatch(/"window": \{\s+"width": 820,\s+"height": 560,/)
  await first.electron.close()

  const second = await launch()
  expect(await sizeOf(second)).toEqual([820, 560])
  await second.page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Remembered/ })
    .click()
  await openPanel(second.page)
  await expect(divider(second)).toHaveAttribute("aria-valuenow", "544")
})
