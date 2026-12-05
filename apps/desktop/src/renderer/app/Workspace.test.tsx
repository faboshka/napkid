import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { createFakeApi, type FakeApiOptions, issue } from "@/test/fake-api"
import { App } from "./App"

function renderApp(options: FakeApiOptions = {}) {
  const fake = createFakeApi(options)
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

const column = (name: string) => screen.getByRole("region", { name })
const cards = (name: string) =>
  within(column(name))
    .queryAllByRole("button", { name: /^Issue \d+:/ })
    .map((card) => card.getAttribute("aria-label"))
const FOLDER = { token: "alpha", folder: "alpha", workspace: false, empty: true, issueCandidates: 0 }

describe("welcome screen (spec 12.1)", () => {
  it("offers Create workspace, Open workspace, and the recent list", async () => {
    renderApp({
      recent: [
        { key: "key-beta", name: "Beta board", folder: "beta", parent: "boards", lastOpenedAt: "2026-11-10T00:00:00Z" },
      ],
    })
    expect(await screen.findByRole("button", { name: "Create workspace" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Open workspace" })).toBeVisible()
    const recent = screen.getByRole("navigation", { name: "Recent workspaces" })
    expect(within(recent).getByRole("button", { name: /^Beta board/ })).toHaveTextContent("boards / beta")
  })

  it("creates a workspace in a chosen folder, with the folder's name as the suggestion", async () => {
    const { fake, user } = renderApp()
    fake.chooseNext(FOLDER)
    await user.click(await screen.findByRole("button", { name: "Create workspace" }))
    const dialog = await screen.findByRole("dialog", { name: "Create workspace" })
    expect(within(dialog).getByLabelText("Name")).toHaveValue("alpha")
    expect(within(dialog).queryByText(/not empty/)).not.toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText("Name"))
    expect(within(dialog).getByRole("button", { name: "Create" })).toBeDisabled()
    await user.type(within(dialog).getByLabelText("Name"), "Project Alpha")
    await user.click(within(dialog).getByRole("button", { name: "Create" }))

    expect(await screen.findByRole("tab", { name: "Board", selected: true })).toBeVisible()
    expect(screen.getByText("Project Alpha")).toBeVisible()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-labelledby"))).toHaveLength(5)
  })

  it("says so when the folder is not empty and when files in it look like issues (spec 5.7)", async () => {
    const { fake, user } = renderApp()
    fake.chooseNext({ ...FOLDER, empty: false, issueCandidates: 2 })
    await user.click(await screen.findByRole("button", { name: "Create workspace" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("This folder is not empty.")
    expect(dialog).toHaveTextContent("2 of them have names like an issue file and will be treated as issue candidates.")
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(fake.calls).not.toContain("create")
  })

  it("opens a folder that already is a workspace instead of creating one, and does nothing when the dialog is cancelled", async () => {
    const { fake, user } = renderApp()
    fake.chooseNext(null)
    await user.click(await screen.findByRole("button", { name: "Create workspace" }))
    await user.click(screen.getByRole("button", { name: "Open workspace" }))
    expect(fake.calls.filter((call) => call === "open" || call === "create")).toEqual([])

    fake.chooseNext({ ...FOLDER, workspace: true })
    await user.click(screen.getByRole("button", { name: "Create workspace" }))
    expect(await screen.findByRole("tab", { name: "Board" })).toBeVisible()
    expect(fake.openRequests).toEqual([{ token: "alpha" }])
  })

  it("INV-13 explains why a folder cannot be opened", async () => {
    const { fake, user } = renderApp()
    fake.chooseNext(FOLDER)
    await user.click(await screen.findByRole("button", { name: "Open workspace" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      '"alpha" is not a napkid workspace. Use Create workspace to make it one.',
    )

    fake.chooseNext({ ...FOLDER, workspace: true })
    fake.failNext("open", {
      code: "WORKSPACE_UNSUPPORTED_VERSION",
      message: "This workspace was written by a newer version of napkid.",
    })
    await user.click(screen.getByRole("button", { name: "Open workspace" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("written by a newer version")
    expect(screen.getByRole("button", { name: "Create workspace" })).toBeVisible()
  })

  it("asks before taking over a workspace that may be open elsewhere (spec 10.8)", async () => {
    const { fake, user } = renderApp({
      recent: [{ key: "key-beta", name: "Beta", folder: "beta", parent: "", lastOpenedAt: "2026-11-10T00:00:00Z" }],
    })
    fake.failNext("open", {
      code: "WORKSPACE_LOCKED",
      message: "This workspace was not closed properly.",
      details: { holder: null, sameHost: false, takeoverToken: "lock-1" },
    })
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    const dialog = await screen.findByRole("dialog", { name: "Is this workspace still open somewhere?" })
    expect(dialog).toHaveTextContent("This workspace was not closed properly.")
    await user.click(within(dialog).getByRole("button", { name: "Open it here" }))
    expect(await screen.findByRole("tab", { name: "Board" })).toBeVisible()
    expect(fake.openRequests).toEqual([{ recentKey: "key-beta" }, { recentKey: "key-beta", confirmTakeover: "lock-1" }])
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("does not offer a takeover for a workspace that is plainly in use", async () => {
    const { fake, user } = renderApp({
      recent: [{ key: "key-beta", name: "Beta", folder: "beta", parent: "", lastOpenedAt: "2026-11-10T00:00:00Z" }],
    })
    fake.failNext("open", {
      code: "WORKSPACE_LOCKED",
      message: "This workspace is open in another napkid window.",
      details: { holder: null, sameHost: true },
    })
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("open in another napkid window")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  const interrupted = {
    id: "tx-1",
    operation: "Change issue 1",
    reason: "unexpected-state" as const,
    path: "000001.md",
    message: "It was changed by something else.",
    paths: ["000001.md", ".napkid/history/000001/000002.md", ".napkid/history/000001/000002.json"],
    preservedIn: ".napkid/recovery/transactions/tx-1",
  }
  const stuck = (details: unknown = interrupted) => ({
    code: "WORKSPACE_RECOVERY_REQUIRED" as const,
    message: 'An interrupted operation ("Change issue 1") could not be completed. It was changed by something else.',
    details,
  })
  const recent = [{ key: "key-beta", name: "Beta", folder: "beta", parent: "", lastOpenedAt: "2026-11-10T00:00:00Z" }]

  it("INV-5 shows what an interrupted change was, what stopped it, its files, and where its content is kept (spec 10.5)", async () => {
    const { fake, user } = renderApp({ recent })
    fake.failNext("open", stuck())
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))

    const dialog = await screen.findByRole("dialog", { name: "An interrupted change could not be completed" })
    expect(dialog).toHaveTextContent("The workspace stays closed until this is settled.")
    expect(dialog).toHaveTextContent("What was being doneChange issue 1")
    expect(dialog).toHaveTextContent("What stopped it000001.mdIt was changed by something else.")
    expect(
      within(within(dialog).getByRole("list", { name: "Files of this change" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(interrupted.paths)
    expect(dialog).toHaveTextContent("Kept in .napkid/recovery/transactions/tx-1. Nothing of it is deleted.")
    expect(dialog).toHaveTextContent("Trying again helps only when the file is again what the change expects.")
    expect(dialog).toHaveTextContent("set aside in .napkid/recovery/set-aside/tx-1, for you to use by hand")
    // No workspace is shown behind it.
    expect(screen.queryByRole("tab", { name: "Board" })).not.toBeInTheDocument()

    // Nothing was tried yet, and the screen does not say that anything was.
    expect(within(dialog).getByRole("status")).toBeEmptyDOMElement()

    // A try that ends the same way leaves the screen as it is, and the screen says that it was tried.
    fake.failNext("open", stuck())
    await user.click(within(dialog).getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(fake.openRequests).toHaveLength(2))
    expect(fake.openRequests.at(-1)).toEqual({ recentKey: "key-beta" })
    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "Tried again just now. The change still cannot be completed.",
    )

    await user.click(await screen.findByRole("button", { name: "Keep the files, set the change aside" }))
    expect(await screen.findByRole("tab", { name: "Board" })).toBeVisible()
    expect(fake.openRequests.at(-1)).toEqual({ recentKey: "key-beta", setAside: "tx-1" })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    // Where the content went is said once more, now that the workspace is open.
    expect(await screen.findByText(/The interrupted change was set aside\./)).toHaveTextContent(
      "What it was going to write is in .napkid/recovery/set-aside/tx-1.",
    )
  })

  it("says that a try is under way, takes no other request meanwhile, and says so when it changed nothing (spec 10.5)", async () => {
    const { fake, user } = renderApp({ recent })
    fake.failNext("open", stuck())
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    const dialog = await screen.findByRole("dialog", { name: "An interrupted change could not be completed" })
    const status = within(dialog).getByRole("status")
    const buttons = ["Cancel", "Keep the files, set the change aside", "Try again"].map((name) =>
      within(dialog).getByRole("button", { name }),
    )

    // The answer takes as long as a disk takes: here, until the test lets it through.
    fake.failNext("open", stuck())
    const answerTheTry = fake.holdNext("open")
    await user.click(within(dialog).getByRole("button", { name: "Try again" }))
    expect(status).toHaveTextContent("Trying again...")
    for (const button of buttons) {
      expect(button).toBeDisabled()
    }
    // A press that comes all the same asks for nothing: one request is on its way, and no second one.
    await user.click(within(dialog).getByRole("button", { name: "Keep the files, set the change aside" }))
    expect(fake.openRequests).toHaveLength(2)

    answerTheTry()
    await waitFor(() => expect(status).toHaveTextContent("Tried again just now. The change still cannot be completed."))
    for (const button of buttons) {
      expect(button).toBeEnabled()
    }

    const answerTheSettingAside = fake.holdNext("open")
    await user.click(within(dialog).getByRole("button", { name: "Keep the files, set the change aside" }))
    expect(status).toHaveTextContent("Setting the change aside...")
    for (const button of buttons) {
      expect(button).toBeDisabled()
    }
    answerTheSettingAside()
    expect(await screen.findByRole("tab", { name: "Board" })).toBeVisible()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("does not call a change tried again that is another one, or that is shown for the first time", async () => {
    const { fake, user } = renderApp({ recent })
    fake.failNext("open", stuck())
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    const dialog = await screen.findByRole("dialog", { name: "An interrupted change could not be completed" })

    // The try got one change out of the way and met the next: that one was not tried before.
    fake.failNext("open", stuck({ ...interrupted, id: "tx-2", operation: "Change issue 2" }))
    await user.click(within(dialog).getByRole("button", { name: "Try again" }))
    const next = await screen.findByRole("dialog", { name: "An interrupted change could not be completed" })
    await waitFor(() => expect(next).toHaveTextContent("Change issue 2"))
    expect(within(next).getByRole("status")).toBeEmptyDOMElement()

    // Put away and met again later, the screen starts anew.
    await user.click(within(next).getByRole("button", { name: "Cancel" }))
    fake.failNext("open", stuck({ ...interrupted, id: "tx-2", operation: "Change issue 2" }))
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    const later = await screen.findByRole("dialog", { name: "An interrupted change could not be completed" })
    expect(within(later).getByRole("status")).toBeEmptyDOMElement()
  })

  it("says what can be done about a change that waits for a file, and about one whose record cannot be read", async () => {
    const { fake, user } = renderApp({ recent })
    fake.failNext("open", stuck({ ...interrupted, reason: "blocked", message: "In use by another program: 000001.md" }))
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    const blocked = await screen.findByRole("dialog", { name: "An interrupted change could not be completed" })
    expect(blocked).toHaveTextContent("In use by another program: 000001.md")
    expect(blocked).toHaveTextContent("Try again once the file is free.")

    // The file is free now, and the same try gets through.
    await user.click(within(blocked).getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("tab", { name: "Board" })).toBeVisible()
    expect(screen.queryByText(/set aside/)).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    fake.failNext(
      "open",
      stuck({
        ...interrupted,
        operation: "unknown",
        reason: "unreadable-journal",
        path: ".napkid/recovery/transactions/tx-1.json",
        message: "The record of an interrupted operation cannot be read.",
        paths: [],
      }),
    )
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    const unreadable = await screen.findByRole("dialog", { name: "An interrupted change could not be completed" })
    expect(unreadable).toHaveTextContent("Not known: the record of the change cannot be read.")
    expect(unreadable).toHaveTextContent(".napkid/recovery/transactions/tx-1.json")
    expect(unreadable).toHaveTextContent("Trying again will not help while the record cannot be read.")
    expect(within(unreadable).queryByRole("list", { name: "Files of this change" })).not.toBeInTheDocument()

    await user.click(within(unreadable).getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.queryByRole("tab", { name: "Board" })).not.toBeInTheDocument()
  })

  it("INV-13 shows the message when the details of an interrupted change are not what was agreed, and offers nothing it cannot do", async () => {
    const { fake, user } = renderApp({ recent })
    fake.failNext("open", stuck({ id: "tx-1" }))
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be completed")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("removes an entry from the recent list", async () => {
    const { user } = renderApp({
      recent: [{ key: "key-beta", name: "Beta", folder: "beta", parent: "", lastOpenedAt: "2026-11-10T00:00:00Z" }],
    })
    await user.click(await screen.findByRole("button", { name: "Remove Beta from the list" }))
    await waitFor(() => expect(screen.queryByRole("navigation", { name: "Recent workspaces" })).not.toBeInTheDocument())
  })
})

describe("workspace view", () => {
  const workspace = {
    name: "Project Alpha",
    issues: [
      issue(1, { title: "Export data", rank: "b", priority: "high", tags: ["backend"] }),
      issue(2, {
        title: "Import data",
        rank: "a",
        tags: ["ui"],
        dueDate: "2020-01-01",
        warnings: [{ code: "rank-duplicate" as const, field: "rank", message: "Same rank as another issue." }],
      }),
      issue(3, { title: "Released", status: "done", dueDate: "2020-01-01" }),
    ],
  }

  it("shows the workspace name, the columns in configured order with their counts, and the cards (spec 12.2, 12.3)", async () => {
    renderApp({ workspace })
    expect(await screen.findByText("Project Alpha")).toBeVisible()
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "Backlog",
      "Todo",
      "In Progress",
      "In Review",
      "Done",
    ])
    await waitFor(() => expect(cards("Backlog")).toEqual(["Issue 2: Import data", "Issue 1: Export data"]))
    expect(cards("Done")).toEqual(["Issue 3: Released"])
    expect(within(column("Todo")).getByText("No issues")).toBeVisible()
    expect(within(column("Backlog")).getByTitle("2 issues")).toHaveTextContent("2")

    const first = within(column("Backlog")).getByRole("button", { name: "Issue 1: Export data" })
    expect(first).toHaveTextContent("#1")
    expect(first).toHaveTextContent("High")
    expect(first).toHaveTextContent("backend")
    const second = within(column("Backlog")).getByRole("button", { name: "Issue 2: Import data" })
    expect(second).toHaveTextContent("Warning")
    // The due date is a details-only field by default, so the card does not show it.
    expect(second).not.toHaveTextContent("2020-01-01")
  })

  it("marks an overdue issue on its card when the due date is a card field, but not a completed one", async () => {
    renderApp({
      workspace: {
        ...workspace,
        config: (config) => ({
          ...config,
          fields: { ...config.fields, due_date: { mode: "optional", visibility: "card_and_details" } },
        }),
      },
    })
    expect(await screen.findByRole("button", { name: "Issue 2: Import data" })).toHaveTextContent(
      "2020-01-01 (overdue)",
    )
    expect(screen.getByRole("button", { name: "Issue 3: Released" })).toHaveTextContent("2020-01-01")
    expect(screen.getByRole("button", { name: "Issue 3: Released" })).not.toHaveTextContent("overdue")
  })

  it("creates an issue from the toolbar in the default status and from a column in that column's status (spec 8.2)", async () => {
    const { fake, user } = renderApp({ workspace })
    await user.click(await screen.findByRole("button", { name: "New issue" }))
    let dialog = await screen.findByRole("dialog", { name: "New issue" })
    expect(within(dialog).getByLabelText("Status")).toHaveValue("backlog")
    expect(within(dialog).getByRole("button", { name: "Create issue" })).toBeDisabled()
    await user.type(within(dialog).getByLabelText("Title"), "Brand new")
    await user.selectOptions(within(dialog).getByLabelText("Priority"), "Urgent")
    await user.type(within(dialog).getByLabelText("Tags"), "one, two ,")
    await user.click(within(dialog).getByRole("button", { name: "Create issue" }))
    await waitFor(() => expect(cards("Backlog")).toContain("Issue 4: Brand new"))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(fake.createRequests[0]).toEqual({
      title: "Brand new",
      status: "backlog",
      description: "",
      priority: "urgent",
      dueDate: null,
      tags: ["one", " two "],
    })

    await user.click(screen.getByRole("button", { name: "Add issue to In Review" }))
    dialog = await screen.findByRole("dialog", { name: "New issue" })
    expect(within(dialog).getByLabelText("Status")).toHaveValue("in-review")
    await user.type(within(dialog).getByLabelText("Title"), "Reviewed")
    await user.keyboard("{Enter}")
    await waitFor(() => expect(cards("In Review")).toEqual(["Issue 5: Reviewed"]))
  })

  it("keeps what was typed and shows the reason when an issue cannot be created (spec 8.3)", async () => {
    const { fake, user } = renderApp({ workspace })
    await user.click(await screen.findByRole("button", { name: "New issue" }))
    const dialog = await screen.findByRole("dialog")
    await user.type(within(dialog).getByLabelText("Title"), "Will fail")
    fake.failNext("createIssue", { code: "DISK_FULL", message: "No space left on the disk: 000004.md" })
    await user.click(within(dialog).getByRole("button", { name: "Create issue" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("No space left on the disk")
    expect(within(dialog).getByLabelText("Title")).toHaveValue("Will fail")
    expect(cards("Backlog")).toHaveLength(2)
  })

  it("offers only the fields the configuration has switched on, and marks required ones", async () => {
    const { user } = renderApp({
      workspace: {
        ...workspace,
        config: (config) => ({
          ...config,
          fields: {
            priority: { mode: "required", visibility: "card_and_details" },
            due_date: { mode: "off", visibility: "details_only" },
            tags: { mode: "optional", visibility: "card_and_details" },
          },
        }),
      },
    })
    await user.click(await screen.findByRole("button", { name: "New issue" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByLabelText("Priority (required)")).toBeRequired()
    expect(within(dialog).queryByLabelText(/Due date/)).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText("Tags")).not.toBeRequired()
  })

  it("narrows the board with quick find, filters, and sorting, and says why cards cannot be dragged then (spec 12.7, 8.4)", async () => {
    const { user } = renderApp({ workspace })
    await waitFor(() => expect(cards("Backlog")).toHaveLength(2))
    expect(screen.queryByText(/cannot be dragged/)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Issue 1: Export data" })).not.toHaveAttribute("aria-disabled", "true")

    await user.type(screen.getByRole("searchbox", { name: "Quick find" }), "export")
    expect(cards("Backlog")).toEqual(["Issue 1: Export data"])
    expect(screen.getByText(/Cards cannot be dragged while a search, a filter, or a sort is active/)).toBeVisible()
    expect(screen.getByRole("button", { name: "Issue 1: Export data" })).toHaveAttribute("aria-disabled", "true")
    await user.click(screen.getByRole("button", { name: "Clear" }))
    expect(cards("Backlog")).toHaveLength(2)

    await user.click(screen.getByRole("button", { name: "Filters" }))
    await user.click(screen.getByRole("checkbox", { name: "No priority" }))
    expect(cards("Backlog")).toEqual(["Issue 2: Import data"])
    expect(screen.getByRole("button", { name: "Filters (1)" })).toHaveAttribute("aria-expanded", "true")
    await user.click(screen.getByRole("checkbox", { name: "backend" }))
    expect(cards("Backlog")).toEqual([])
    await user.click(screen.getByRole("button", { name: "Clear" }))

    await user.selectOptions(screen.getByLabelText("Sort"), "Priority")
    expect(cards("Backlog")).toEqual(["Issue 1: Export data", "Issue 2: Import data"])
    await user.click(screen.getByRole("checkbox", { name: "Reversed" }))
    expect(cards("Backlog")).toEqual(["Issue 1: Export data", "Issue 2: Import data"])
  })

  it("collapses and expands a column", async () => {
    const { user } = renderApp({ workspace })
    await user.click(await screen.findByRole("button", { name: "Collapse Backlog" }))
    expect(cards("Backlog")).toEqual([])
    expect(screen.queryByRole("button", { name: "Add issue to Backlog" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Expand Backlog" }))
    await waitFor(() => expect(cards("Backlog")).toHaveLength(2))
  })

  it("shows what another program changed, refreshes on request, and follows the menu and the shortcuts", async () => {
    const { fake, user } = renderApp({ workspace })
    await waitFor(() => expect(cards("Backlog")).toHaveLength(2))
    act(() =>
      fake.changeIssues((issues) => [
        ...issues.filter((entry) => entry.id !== 1),
        issue(9, { title: "Made elsewhere", rank: "0" }),
      ]),
    )
    await waitFor(() => expect(cards("Backlog")).toEqual(["Issue 9: Made elsewhere", "Issue 2: Import data"]))

    await user.click(screen.getByRole("button", { name: "Refresh" }))
    await waitFor(() => expect(fake.calls).toContain("refresh"))

    act(() => fake.emitCommand("new-issue"))
    await user.click(
      within(await screen.findByRole("dialog", { name: "New issue" })).getByRole("button", { name: "Cancel" }),
    )
    await user.keyboard("{Control>}n{/Control}")
    await user.click(
      within(await screen.findByRole("dialog", { name: "New issue" })).getByRole("button", { name: "Cancel" }),
    )
    await user.keyboard("{Control>}f{/Control}")
    expect(screen.getByRole("searchbox", { name: "Quick find" })).toHaveFocus()
    act(() => fake.emitCommand("find"))
    act(() => fake.emitCommand("refresh"))

    act(() => fake.emitCommand("close-workspace"))
    expect(await screen.findByRole("button", { name: "Create workspace" })).toBeVisible()
    fake.chooseNext({ ...FOLDER, workspace: true })
    act(() => fake.emitCommand("open-workspace"))
    expect(await screen.findByRole("tab", { name: "Board" })).toBeVisible()
    fake.chooseNext(FOLDER)
    act(() => fake.emitCommand("new-workspace"))
    expect(await screen.findByRole("dialog", { name: "Create workspace" })).toBeVisible()
  })

  it("holds what belongs to the workspace in the header on every tab, and the tools of the board with the board alone (spec 12.1, 12.2)", async () => {
    const { fake, user } = renderApp({ workspace })
    await waitFor(() => expect(cards("Backlog")).toHaveLength(2))
    // The header of the window, which is the one that names the workspace: a column has a header too.
    const top = screen.getAllByRole("banner").find((found) => within(found).queryByText("Project Alpha") !== null)
    const header = within(top as HTMLElement)
    const ofWorkspace = ["Archive", "Trash", "Settings", "Refresh", "Close workspace"]
    const ofBoard = () => [
      screen.queryByRole("button", { name: "New issue" }),
      screen.queryByRole("searchbox", { name: "Quick find" }),
      screen.queryByRole("combobox", { name: "Sort" }),
    ]
    const offered = () => ofWorkspace.filter((name) => header.queryByRole("button", { name }) !== null)

    expect(header.getByText("Project Alpha")).toBeVisible()
    expect(offered()).toEqual(ofWorkspace)
    expect(ofBoard().every((found) => found !== null)).toBe(true)
    // The theme is in Settings while a workspace is open, so the header has room for these.
    expect(header.queryByRole("radiogroup", { name: "Theme" })).not.toBeInTheDocument()

    for (const name of ["Archive", "Trash", "Settings"]) {
      await user.click(header.getByRole("button", { name }))
      expect(await screen.findByRole("tab", { name, selected: true })).toBeVisible()
      expect(offered()).toEqual(ofWorkspace)
      expect(ofBoard().every((found) => found === null)).toBe(true)
    }

    // On the tab of an issue as well, and Refresh reads the folder from there.
    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.click(screen.getByRole("button", { name: "Open issue 1 in a tab" }))
    expect(await screen.findByRole("tab", { name: /^#1 /, selected: true })).toBeVisible()
    expect(offered()).toEqual(ofWorkspace)
    expect(ofBoard().every((found) => found === null)).toBe(true)
    const refreshes = fake.calls.filter((call) => call === "refresh").length
    await user.click(header.getByRole("button", { name: "Refresh" }))
    await waitFor(() => expect(fake.calls.filter((call) => call === "refresh")).toHaveLength(refreshes + 1))

    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(ofBoard().every((found) => found !== null)).toBe(true)
  })

  it("starts each opened workspace with a plain board: quick find and filters do not carry over", async () => {
    const { user } = renderApp({
      workspace,
      recent: [{ key: "key-beta", name: "Beta", folder: "beta", parent: "", lastOpenedAt: "2026-11-10T00:00:00Z" }],
    })
    await user.type(await screen.findByRole("searchbox", { name: "Quick find" }), "export")
    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    await user.click(await screen.findByRole("button", { name: /^Beta/ }))
    expect(await screen.findByRole("searchbox", { name: "Quick find" })).toHaveValue("")
  })

  it("INV-13 says why the workspace was closed when it stops, and shows failures until they are dismissed", async () => {
    const { fake, user } = renderApp({ workspace })
    await screen.findByRole("tab", { name: "Board" })
    fake.failNext("refresh", { code: "PERMISSION_DENIED", message: "Permission denied: 000001.md" })
    await user.click(screen.getByRole("button", { name: "Refresh" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Permission denied: 000001.md")
    await user.click(screen.getByRole("button", { name: "Dismiss message" }))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()

    act(() =>
      fake.emitStopped({ code: "WORKSPACE_LOCK_LOST", message: "Another napkid instance took over this workspace." }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent("Another napkid instance took over this workspace.")
    expect(await screen.findByRole("button", { name: "Create workspace" })).toBeVisible()
  })
})
