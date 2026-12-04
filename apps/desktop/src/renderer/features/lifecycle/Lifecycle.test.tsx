import { attachmentUrl } from "@napkid/contracts"
import { act, type BoundFunctions, type queries, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { App } from "@/app/App"
import { typeInEditor } from "@/test/editor"
import { createFakeApi, type FakeApi, type FakeWorkspace, issue, update } from "@/test/fake-api"
import { deletionMessage } from "./StoredIssue"
import { matchesStoredFind } from "./StoredLists"

const WORKSPACE: FakeWorkspace = {
  issues: [issue(1, { title: "First" }), issue(2, { title: "Second", status: "done" })],
  descriptions: { 1: "The saved text.", 5: "What was **done**.\n\n![shot](attachments/000005/shot.png)" },
  archived: [
    issue(5, { title: "Shipped", status: "done", priority: "high", tags: ["release"] }),
    issue(6, { title: "Old status", status: "retired" }),
  ],
  trashed: [issue(8, { title: "Thrown away", priority: "blocker" }), issue(9, { title: "Also gone" })],
  updates: { 5: [update("u-a", "Deployed on Friday.")] },
  attachments: { 5: ["shot.png", "report.pdf"], 8: ["a.png", "b.png"] },
}

function renderApp(workspace: FakeWorkspace = WORKSPACE) {
  const fake = createFakeApi({ workspace })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

type User = ReturnType<typeof userEvent.setup>
type View = BoundFunctions<typeof queries>

/** What the window asked the main process to move or delete. The archiving check at opening is not among it. */
const moves = (fake: FakeApi) => fake.lifecycleRequests.filter((entry) => entry.call !== "archiveCompleted")
/** The same for the automatic archiving alone. */
const checks = (fake: FakeApi) => fake.lifecycleRequests.filter((entry) => entry.call === "archiveCompleted")

const card = (id: number) => screen.findByRole("button", { name: new RegExp(`^Issue ${id}:`) })
const cardIds = () =>
  screen.queryAllByRole("button", { name: /^Issue \d+:/ }).map((found) => found.getAttribute("aria-label"))
const panel = () => screen.getByRole("complementary", { name: "Issue panel" })
const dialog = (name: string) => screen.findByRole("dialog", { name })

async function openTab(user: User, name: "Archive" | "Trash") {
  await user.click(await screen.findByRole("button", { name }))
  const region = await screen.findByRole("region", { name })
  await within(region).findByRole("table")
  return within(region)
}

/** The data rows of the list: what each cell says. */
const rows = (view: View) =>
  view
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .slice(0, -1)
        .map((cell) => cell.textContent),
    )

async function openPanel(user: User, id = 1) {
  await user.click(await card(id))
  await within(panel()).findByLabelText("Title")
  return within(panel())
}

async function choose(user: User, view: View, item: string) {
  await user.click(view.getByRole("button", { name: "More actions" }))
  await user.click(screen.getByRole("menuitem", { name: item }))
}

afterEach(() => {
  vi.useRealTimers()
})

describe("the Archive tab (spec 8.8, 12.8)", () => {
  it("opens from the toolbar, one tab only, and lists ID, title, status, and when it was archived", async () => {
    const { fake, user } = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    // Nothing of the archive is read before its view is opened (spec 5.1).
    expect(fake.calls).not.toContain("listArchived")

    const view = await openTab(user, "Archive")
    expect(screen.getByRole("tab", { name: "Archive", selected: true })).toBeVisible()
    expect(rows(view).map((cells) => cells.slice(0, 3))).toEqual([
      ["#5", "Shipped", "Done"],
      ["#6", "Old status", "retired"],
    ])
    expect(rows(view)[0]?.[3]).toMatch(/2026/)

    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.click(screen.getByRole("button", { name: "Archive" }))
    expect(screen.getAllByRole("tab", { name: "Archive" })).toHaveLength(1)
    await user.click(screen.getByRole("button", { name: "Close Archive" }))
    expect(screen.queryByRole("tab", { name: "Archive" })).not.toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Board", selected: true })).toBeVisible()
  })

  it("reads the archive only while its view is on screen (spec 5.1)", async () => {
    const { fake, user } = renderApp()
    await openTab(user, "Archive")
    await user.click(screen.getByRole("tab", { name: "Board" }))
    fake.calls.length = 0

    // Something changes in the archive while the board shows: nothing of the archive is read for it.
    await choose(user, await openPanel(user), "Archive")
    await waitFor(() => expect(fake.stored("archive")).toEqual([1, 5, 6]))
    await within(panel()).findByRole("article", { name: "Issue 1, archived" })
    expect(fake.calls).not.toContain("listArchived")

    // Coming back to the tab reads it anew.
    await user.click(screen.getByRole("tab", { name: "Archive" }))
    const view = within(await screen.findByRole("region", { name: "Archive" }))
    await waitFor(() => expect(rows(view).map((cells) => cells[0])).toEqual(["#1", "#5", "#6"]))
  })

  it("says so when nothing is archived", async () => {
    const { user } = renderApp({ issues: [issue(1)] })
    await user.click(await screen.findByRole("button", { name: "Archive" }))
    expect(await screen.findByText("Nothing is archived.")).toBeVisible()
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
  })

  it("brings an issue back to the board with one click, and the row goes", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Archive")

    await user.click(view.getByRole("button", { name: "Unarchive issue 5" }))

    await waitFor(() => expect(rows(view).map((cells) => cells[0])).toEqual(["#6"]))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(moves(fake)).toEqual([{ call: "unarchive", request: { id: 5 } }])
    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(await card(5)).toBeVisible()
  })

  it("asks for a status when the one of the issue is gone, and leaves it archived on Cancel (spec 8.10)", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Archive")

    await user.click(view.getByRole("button", { name: "Unarchive issue 6" }))
    const question = await dialog("Unarchive issue #6")
    expect(question).toHaveTextContent('The status "retired" of this issue is not in the workspace any more.')
    expect(within(question).getByLabelText("Status")).toHaveValue("backlog")
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(fake.stored("archive")).toEqual([5, 6])

    await user.click(view.getByRole("button", { name: "Unarchive issue 6" }))
    const again = await dialog("Unarchive issue #6")
    await user.selectOptions(within(again).getByLabelText("Status"), "In Review")
    await user.click(within(again).getByRole("button", { name: "Unarchive" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(moves(fake).at(-1)).toEqual({ call: "unarchive", request: { id: 6, status: "in-review" } })
    expect(fake.issues().find((entry) => entry.id === 6)?.status).toBe("in-review")
    await waitFor(() => expect(rows(view).map((cells) => cells[0])).toEqual(["#5"]))
  })

  it("shows the issue of a row in full, read-only, with its text, updates, and attachments (spec 12.5)", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Archive")

    await user.click(view.getByRole("button", { name: "Shipped" }))

    const shown = within(await screen.findByRole("article", { name: "Issue 5, archived" }))
    expect(shown.getByRole("status")).toHaveTextContent("This issue is archived.")
    expect(shown.getByRole("heading", { name: "Shipped" })).toBeVisible()
    expect(shown.getByText("done").tagName).toBe("STRONG")
    expect(within(shown.getByRole("region", { name: "Updates" })).getByText("Deployed on Friday.")).toBeVisible()
    expect(
      within(shown.getByRole("region", { name: "Attachments" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["report.pdf", "shot.png"])
    // The image of an archived issue is served like any other attachment of the workspace.
    expect(shown.getByRole("img", { name: "shot" })).toHaveAttribute("src", attachmentUrl("id-started", 5, "shot.png"))
    const facts = shown.getByText("Status").closest("dl")
    expect(facts).toHaveTextContent("StatusDone")
    expect(facts).toHaveTextContent("PriorityHigh")
    expect(facts).toHaveTextContent("Tagsrelease")
    expect(facts).toHaveTextContent("History1 revision")
    // Nothing in it can be edited.
    expect(shown.queryByRole("textbox")).not.toBeInTheDocument()
    expect(shown.queryByRole("combobox")).not.toBeInTheDocument()
    expect(shown.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument()
    expect(view.getByRole("row", { selected: true })).toHaveTextContent("Shipped")
    expect(fake.applyRequests).toEqual([])

    await user.click(shown.getByRole("button", { name: "Close the issue" }))
    expect(screen.queryByRole("article")).not.toBeInTheDocument()
  })

  it("shows the updates of an archived issue in the order that is preferred (spec 12.5)", async () => {
    const updates = { 5: [update("u-a", "Deployed on Friday."), update("u-b", "Checked on Monday.")] }
    for (const [updatesOrder, expected] of [
      ["oldest-first", ["Deployed on Friday.", "Checked on Monday."]],
      ["newest-first", ["Checked on Monday.", "Deployed on Friday."]],
    ] as const) {
      const fake = createFakeApi({ workspace: { ...WORKSPACE, updates }, updatesOrder })
      const { unmount } = render(<App api={fake.api} />)
      const user = userEvent.setup()
      const view = await openTab(user, "Archive")
      await user.click(view.getByRole("button", { name: "Shipped" }))

      const shown = within(await screen.findByRole("article", { name: "Issue 5, archived" }))
      const items = within(shown.getByRole("region", { name: "Updates" })).getAllByRole("listitem")
      expect(items.map((item) => item.querySelector("p:last-child")?.textContent)).toEqual(expected)
      unmount()
    }
  })

  it("moves an issue from the archive to the trash, from its row and from its view", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Archive")
    await user.click(view.getByRole("button", { name: "Move issue 6 to the trash" }))
    await waitFor(() => expect(fake.stored("trash")).toEqual([6, 8, 9]))
    await waitFor(() => expect(rows(view).map((cells) => cells[0])).toEqual(["#5"]))

    await user.click(view.getByRole("button", { name: "Shipped" }))
    const shown = within(await screen.findByRole("article", { name: "Issue 5, archived" }))
    await user.click(shown.getByRole("button", { name: "Move to trash" }))
    expect(await screen.findByText("Nothing is archived.")).toBeVisible()
    expect(screen.queryByRole("article")).not.toBeInTheDocument()
    expect(moves(fake).map((entry) => entry.request)).toEqual([
      { id: 6, from: "archive" },
      { id: 5, from: "archive" },
    ])
  })

  it("INV-13: lists a file it cannot read with the reason, and offers nothing to do with it", async () => {
    const { user } = renderApp({
      issues: [issue(1)],
      archived: [issue(5, { title: "Shipped" })],
      unusable: {
        archive: [
          {
            id: 7,
            name: "000007.md",
            title: null,
            status: null,
            archivedAt: null,
            trashedAt: null,
            problem: "The file is not valid UTF-8 text.",
          },
        ],
      },
    })
    const view = await openTab(user, "Archive")
    const broken = view.getByRole("row", { name: /000007\.md/ })
    expect(broken).toHaveTextContent("The file is not valid UTF-8 text.")
    expect(within(broken).queryByRole("button")).not.toBeInTheDocument()
    // The readable issue comes first: a file without a time sorts last.
    expect(rows(view).map((cells) => cells[0])).toEqual(["#5", "#7"])
  })

  it("shows a refusal of the main process until it is dismissed, and reads the list again on Refresh", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Archive")
    fake.failNext("unarchive", {
      code: "INVALID_PATH",
      message: '"attachments/000005" is in the way of the attachments of this issue. Nothing was changed.',
    })
    await user.click(view.getByRole("button", { name: "Unarchive issue 5" }))
    const alert = await view.findByRole("alert")
    expect(alert).toHaveTextContent('"attachments/000005" is in the way')
    expect(fake.stored("archive")).toEqual([5, 6])
    await user.click(within(alert).getByRole("button", { name: "Dismiss" }))
    expect(view.queryByRole("alert")).not.toBeInTheDocument()

    // Refresh looks at the folder anew, and the list that is on screen with it.
    fake.calls.length = 0
    await user.click(screen.getByRole("button", { name: "Refresh" }))
    await waitFor(() => expect(fake.calls).toContain("listArchived"))
    expect(fake.calls).toContain("refresh")
    expect(fake.calls).not.toContain("listTrashed")
  })
})

describe("finding an issue in the Archive and in the Trash (spec 12.8)", () => {
  const MANY: FakeWorkspace = {
    ...WORKSPACE,
    archived: [
      issue(5, { title: "Shipped", status: "done" }),
      issue(6, { title: "Old status", status: "retired" }),
      issue(15, { title: "Ship the installer", status: "done" }),
      issue(42, { title: "Write the notes", status: "done" }),
    ],
  }
  const titles = (view: View) => rows(view).map((cells) => cells[1])
  const findBox = (view: View, name = "Find in the archive") => view.getByRole("searchbox", { name })

  it("narrows the list to the titles that contain the text, whatever the case", async () => {
    const { fake, user } = renderApp(MANY)
    const view = await openTab(user, "Archive")
    expect(titles(view)).toHaveLength(4)
    expect(view.queryByRole("status")).not.toBeInTheDocument()
    const reads = fake.lifecycleRequests.length

    await user.type(findBox(view), "  SHIP ")

    expect(titles(view).sort()).toEqual(["Ship the installer", "Shipped"])
    expect(view.getByRole("status")).toHaveTextContent("2 of 4")
    // It looks through the list that was read, and asks the main process for nothing.
    expect(fake.lifecycleRequests).toHaveLength(reads)

    await user.clear(findBox(view))
    expect(titles(view)).toHaveLength(4)
    expect(view.queryByRole("status")).not.toBeInTheDocument()
  })

  it("finds an issue by its number, written 42 or #42, and not the numbers that only contain it", async () => {
    const { user } = renderApp(MANY)
    const view = await openTab(user, "Archive")

    await user.type(findBox(view), "5")
    expect(titles(view)).toEqual(["Shipped"])
    await user.clear(findBox(view))
    await user.type(findBox(view), "#42")
    expect(titles(view)).toEqual(["Write the notes"])
  })

  it("says so when nothing matches, and offers no table", async () => {
    const { user } = renderApp(MANY)
    const view = await openTab(user, "Archive")

    await user.type(findBox(view), "nowhere")

    expect(view.getByRole("status")).toHaveTextContent("Nothing in the archive matches.")
    expect(view.queryByRole("table")).not.toBeInTheDocument()
    expect(findBox(view)).toHaveValue("nowhere")
  })

  it("keeps the issue that is shown beside the list while its row is not among what was found", async () => {
    const { user } = renderApp(MANY)
    const view = await openTab(user, "Archive")
    await user.click(view.getByRole("button", { name: "Shipped" }))
    await screen.findByRole("article", { name: "Issue 5, archived" })

    await user.type(findBox(view), "notes")

    expect(titles(view)).toEqual(["Write the notes"])
    expect(screen.getByRole("article", { name: "Issue 5, archived" })).toBeVisible()
  })

  it("acts on the row that was found", async () => {
    const { fake, user } = renderApp(MANY)
    const view = await openTab(user, "Archive")
    await user.type(findBox(view), "installer")

    await user.click(view.getByRole("button", { name: "Unarchive issue 15" }))

    await waitFor(() => expect(fake.stored("archive")).not.toContain(15))
    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(await card(15)).toBeVisible()
  })

  it("is kept while the tab is open, and forgotten when the tab is closed", async () => {
    const { user } = renderApp(MANY)
    const view = await openTab(user, "Archive")
    await user.type(findBox(view), "ship")

    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.click(screen.getByRole("tab", { name: "Archive" }))
    const again = within(await screen.findByRole("region", { name: "Archive" }))
    await again.findByRole("table")
    expect(findBox(again)).toHaveValue("ship")
    expect(titles(again)).toHaveLength(2)

    await user.click(screen.getByRole("button", { name: "Close Archive" }))
    const reopened = await openTab(user, "Archive")
    expect(findBox(reopened)).toHaveValue("")
    expect(titles(reopened)).toHaveLength(4)
  })

  it("looks through the trash the same way, each list with its own text", async () => {
    const { user } = renderApp(MANY)
    const archive = await openTab(user, "Archive")
    await user.type(findBox(archive), "ship")
    const trash = await openTab(user, "Trash")
    expect(findBox(trash, "Find in the trash")).toHaveValue("")

    await user.type(findBox(trash, "Find in the trash"), "gone")

    expect(titles(trash)).toEqual(["Also gone"])
    expect(trash.getByRole("status")).toHaveTextContent("1 of 2")
    // Empty trash is about the whole trash, whatever is looked for.
    await user.click(trash.getByRole("button", { name: "Empty trash" }))
    expect(await dialog("Empty trash")).toHaveTextContent("All 2 issues in the trash")
  })

  it("finds a file that cannot be read by its name, and a file that can be read by its title alone", () => {
    const row = { id: 7, name: "000007 copy.md", title: null, status: null, archivedAt: null, trashedAt: null }
    const unreadable = { ...row, problem: "The front matter cannot be read." }
    expect(matchesStoredFind(unreadable, "COPY")).toBe(true)
    expect(matchesStoredFind(unreadable, "#7")).toBe(true)
    expect(matchesStoredFind(unreadable, "front matter")).toBe(false)
    const readable = { ...row, title: "Seven", problem: null }
    expect(matchesStoredFind(readable, "copy")).toBe(false)
    expect(matchesStoredFind(readable, "seven")).toBe(true)
    // A number is the whole ID, with or without the zeros of the file name, never a part of one.
    expect(matchesStoredFind(readable, "007")).toBe(true)
    expect(matchesStoredFind({ ...readable, id: 70 }, "7")).toBe(false)
  })
})

describe("the Trash tab (spec 8.10, 8.11, 12.8)", () => {
  it("lists ID, title, and when it was trashed, with the storage the trash uses", async () => {
    const { user } = renderApp()
    const view = await openTab(user, "Trash")
    expect(rows(view).map((cells) => cells.slice(0, 2))).toEqual([
      ["#8", "Thrown away"],
      ["#9", "Also gone"],
    ])
    const usage = view.getByLabelText("Storage used by the trash")
    expect(usage).toHaveTextContent("Issues2")
    expect(usage).toHaveTextContent("Markdown1.0 KB")
    expect(usage).toHaveTextContent("History8.0 KB")
    expect(usage).toHaveTextContent("Attachments4.0 KB")
    expect(usage).toHaveTextContent("Total13 KB")
  })

  it("restores an issue with one click; a priority that is gone can be replaced or left out", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Trash")

    await user.click(view.getByRole("button", { name: "Restore issue 9" }))
    await waitFor(() => expect(fake.issues().map((entry) => entry.id)).toContain(9))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.click(view.getByRole("button", { name: "Restore issue 8" }))
    const question = await dialog("Restore issue #8")
    expect(question).toHaveTextContent('The priority "blocker" of this issue is not in the workspace any more.')
    expect(within(question).getByLabelText("Priority")).toHaveValue("")
    expect(within(question).getByRole("option", { name: "No priority" })).toBeVisible()
    await user.click(within(question).getByRole("button", { name: "Restore" }))

    await waitFor(() => expect(fake.issues().find((entry) => entry.id === 8)?.priority).toBeNull())
    expect(moves(fake).at(-1)).toEqual({ call: "restoreFromTrash", request: { id: 8, priority: null } })
    expect(await screen.findByText("The trash is empty.")).toBeVisible()
  })

  it("asks for a status and then for a priority when both are gone, and restores with both answers", async () => {
    const { fake, user } = renderApp({
      issues: [issue(1)],
      trashed: [issue(8, { title: "Both gone", status: "retired", priority: "blocker" })],
    })
    const view = await openTab(user, "Trash")
    await user.click(view.getByRole("button", { name: "Restore issue 8" }))

    const first = await dialog("Restore issue #8")
    await user.selectOptions(within(first).getByLabelText("Status"), "Todo")
    await user.click(within(first).getByRole("button", { name: "Restore" }))
    const second = await screen.findByLabelText("Priority")
    await user.selectOptions(second, "Urgent")
    await user.click(screen.getByRole("button", { name: "Restore" }))

    await waitFor(() => expect(fake.issues().find((entry) => entry.id === 8)).toMatchObject({ status: "todo" }))
    expect(moves(fake).map((entry) => entry.request)).toEqual([
      { id: 8 },
      { id: 8, status: "todo" },
      { id: 8, status: "todo", priority: "urgent" },
    ])
    expect(fake.issues().find((entry) => entry.id === 8)?.priority).toBe("urgent")
  })

  it("deletes for good only after a confirmation that names what will be lost (spec 8.11)", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Trash")

    await user.click(view.getByRole("button", { name: "Delete issue 8 permanently" }))
    const question = await dialog("Delete permanently")
    expect(question).toHaveTextContent(
      'Issue #8 "Thrown away" will be deleted for good: its file, its 2 attachments, and its history of 1 revision. This cannot be undone.',
    )
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    expect(fake.stored("trash")).toEqual([8, 9])
    expect(fake.calls).not.toContain("deletePermanently")

    await user.click(view.getByRole("button", { name: "Delete issue 8 permanently" }))
    await user.click(within(await dialog("Delete permanently")).getByRole("button", { name: "Delete permanently" }))
    await waitFor(() => expect(fake.stored("trash")).toEqual([9]))
    await waitFor(() => expect(rows(view).map((cells) => cells[0])).toEqual(["#9"]))
    expect(view.getByLabelText("Storage used by the trash")).toHaveTextContent("Issues1")
  })

  it("words the confirmation by what there is to lose", () => {
    const detail = {
      location: "trash" as const,
      issue: { ...issue(3, { title: "Plain" }), description: { text: "", hash: "" }, updates: [] },
      attachments: [],
      revisions: 4,
    }
    const lifecycle = { archivedAt: null, unarchivedAt: null, trashedAt: null, restoredAt: null }
    const full = { ...detail, issue: { ...detail.issue, ...lifecycle } }
    expect(deletionMessage(3, "000003.md", full)).toBe(
      'Issue #3 "Plain" will be deleted for good: its file, and its history of 4 revisions. This cannot be undone.',
    )
    expect(deletionMessage(3, "000003.md", { ...full, attachments: ["a.png"], revisions: 1 })).toBe(
      'Issue #3 "Plain" will be deleted for good: its file, its 1 attachment, and its history of 1 revision. This cannot be undone.',
    )
    expect(deletionMessage(3, "000003.md", null)).toBe(
      '"000003.md" cannot be read as an issue. The file, its attachment folder, and the history of issue #3 will be deleted for good. This cannot be undone.',
    )
  })

  it("lets a file that cannot be read be deleted when its name says which issue it is, and only then", async () => {
    const unreadable = { title: null, status: null, archivedAt: null, trashedAt: null }
    const { fake, user } = renderApp({
      issues: [issue(1)],
      unusable: {
        trash: [
          { id: 4, name: "000004.md", ...unreadable, problem: "The file has no frontmatter." },
          { id: 5, name: "5.md", ...unreadable, problem: "The file name is not in the standard form." },
        ],
      },
    })
    const view = await openTab(user, "Trash")
    expect(within(view.getByRole("row", { name: /^#5/ })).queryByRole("button")).not.toBeInTheDocument()
    expect(view.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument()

    await user.click(view.getByRole("button", { name: "Delete issue 4 permanently" }))
    const question = await dialog("Delete permanently")
    expect(question).toHaveTextContent('"000004.md" cannot be read as an issue.')
    await user.click(within(question).getByRole("button", { name: "Delete permanently" }))
    await waitFor(() => expect(rows(view).map((cells) => cells[0])).toEqual(["#5"]))
    expect(moves(fake)).toEqual([{ call: "deletePermanently", request: { id: 4 } }])
  })

  it("empties the trash after one clear confirmation, and not before", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Trash")

    await user.click(view.getByRole("button", { name: "Empty trash" }))
    const question = await dialog("Empty trash")
    expect(question).toHaveTextContent(
      "All 2 issues in the trash will be deleted for good, with attachments and history (13 KB). This cannot be undone.",
    )
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(fake.stored("trash")).toEqual([8, 9])
    expect(fake.calls).not.toContain("emptyTrash")

    await user.click(view.getByRole("button", { name: "Empty trash" }))
    await user.click(within(await dialog("Empty trash")).getByRole("button", { name: "Empty trash" }))
    expect(await screen.findByText("The trash is empty.")).toBeVisible()
    expect(fake.stored("trash")).toEqual([])
    expect(view.getByRole("button", { name: "Empty trash" })).toBeDisabled()
    // What is not in the trash is where it was.
    expect(fake.stored("archive")).toEqual([5, 6])
    expect(fake.issues().map((entry) => entry.id)).toEqual([1, 2])
  })

  it("shows the trashed issue beside the list, with Restore and Delete permanently", async () => {
    const { fake, user } = renderApp()
    const view = await openTab(user, "Trash")
    await user.click(view.getByRole("button", { name: "Thrown away" }))
    const shown = within(await screen.findByRole("article", { name: "Issue 8, in the trash" }))
    expect(shown.getByRole("status")).toHaveTextContent("This issue is in the trash.")
    expect(shown.getByText("blocker (not in the workspace any more)")).toBeVisible()

    await user.click(shown.getByRole("button", { name: "Delete permanently" }))
    await user.click(within(await dialog("Delete permanently")).getByRole("button", { name: "Delete permanently" }))
    await waitFor(() => expect(fake.stored("trash")).toEqual([9]))
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument())
  })
})

describe("Archive and Move to trash in the issue view (spec 8.7, 12.5, 12.9)", () => {
  it("archives from the menu: the card leaves the board, and the panel shows the way back", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)

    await choose(user, view, "Archive")

    await waitFor(() => expect(cardIds()).toEqual(["Issue 2: Second"]))
    expect(fake.stored("archive")).toEqual([1, 5, 6])
    const shown = within(await within(panel()).findByRole("article", { name: "Issue 1, archived" }))
    expect(shown.getByRole("heading", { name: "First" })).toBeVisible()
    expect(shown.getByText("The saved text.")).toBeVisible()
    // The panel can still be closed or turned into a tab.
    expect(within(panel()).getByRole("button", { name: "Close the side panel" })).toBeVisible()

    await user.click(shown.getByRole("button", { name: "Unarchive" }))
    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("First"))
    expect(await card(1)).toBeVisible()
    expect(within(panel()).queryByRole("article", { name: "Issue 1, archived" })).not.toBeInTheDocument()
    // The time of the return is among the times of the issue (spec 12.5).
    expect(within(panel()).getByText("Unarchived")).toBeVisible()
  })

  it("moves to the trash from the menu, and restores from where the issue was", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    await user.click(view.getByRole("button", { name: "Open in a tab" }))
    const tab = within(await screen.findByRole("article", { name: "Issue 1" }))

    await choose(user, tab, "Move to trash")

    const shown = within(await screen.findByRole("article", { name: "Issue 1, in the trash" }))
    expect(fake.stored("trash")).toEqual([1, 8, 9])
    // No confirmation: the trash is the way back.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "#1 First", selected: true })).toBeVisible()

    await user.click(shown.getByRole("button", { name: "Restore" }))
    const back = within(await screen.findByRole("article", { name: "Issue 1" }))
    expect(back.getByText("Restored from trash")).toBeVisible()
    expect(fake.issues().map((entry) => entry.id)).toContain(1)
  })

  it("asks what to do with unsaved text first: Cancel keeps the issue, Save saves and then archives", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    await user.click(view.getByRole("radio", { name: "Write" }))
    typeInEditor(" And more.", panel())

    await choose(user, view, "Archive")
    const question = await dialog("Unsaved changes")
    expect(question).toHaveTextContent("The description of issue #1 has changes that are not saved.")
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    expect(fake.stored("archive")).toEqual([5, 6])
    expect(fake.calls).not.toContain("archive")
    expect(view.getByRole("radio", { name: "Write" })).toBeChecked()

    await choose(user, view, "Archive")
    await user.click(within(await dialog("Unsaved changes")).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(fake.stored("archive")).toEqual([1, 5, 6]))
    expect(fake.description(1)).toBe("The saved text. And more.")
    expect(fake.calls.indexOf("applyChange")).toBeLessThan(fake.calls.indexOf("archive"))
  })

  it("discards unsaved text when told to, and then moves the issue as it was saved", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    await user.click(view.getByRole("radio", { name: "Write" }))
    typeInEditor(" Never saved.", panel())

    await choose(user, view, "Move to trash")
    await user.click(within(await dialog("Unsaved changes")).getByRole("button", { name: "Discard" }))

    await waitFor(() => expect(fake.stored("trash")).toEqual([1, 8, 9]))
    expect(fake.description(1)).toBe("The saved text.")
    expect(fake.applyRequests).toEqual([])
  })

  it("shows in the view of the issue why it could not be archived, and leaves it on the board", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    fake.failNext("archive", {
      code: "INVALID_PATH",
      message: '"attachments/000001" is not a folder, so napkid does not move it. Nothing was changed.',
    })

    await choose(user, view, "Archive")

    expect(await view.findByRole("alert")).toHaveTextContent('"attachments/000001" is not a folder')
    expect(view.getByLabelText("Title")).toHaveValue("First")
    expect(cardIds()).toContain("Issue 1: First")
  })

  it("INV-13: shows in the panel why an archived issue could not be brought back", async () => {
    const { fake, user } = renderApp()
    await choose(user, await openPanel(user), "Archive")
    const shown = within(await within(panel()).findByRole("article", { name: "Issue 1, archived" }))
    fake.failNext("unarchive", {
      code: "INVALID_PATH",
      message: '"attachments/000001" is in the way of the attachments of this issue. Nothing was changed.',
    })

    await user.click(shown.getByRole("button", { name: "Unarchive" }))

    const alert = await shown.findByRole("alert")
    expect(alert).toHaveTextContent('"attachments/000001" is in the way')
    expect(fake.stored("archive")).toEqual([1, 5, 6])
    await user.click(within(alert).getByRole("button", { name: "Dismiss" }))
    expect(shown.queryByRole("alert")).not.toBeInTheDocument()

    // The next attempt goes through, and the issue is back.
    await user.click(shown.getByRole("button", { name: "Unarchive" }))
    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("First"))
  })

  it("keeps text that was being typed when the issue is archived under it, and says so", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    await user.click(view.getByRole("radio", { name: "Write" }))
    typeInEditor(" Still typing.", panel())

    // The archiving that the window could not hold back: it asked a moment before the first keystroke.
    fake.makeDue([1])
    await act(async () => {
      await fake.api.lifecycle.archiveCompleted({ unsaved: [] })
    })

    const shown = await within(panel()).findByRole("article", { name: "Issue 1, archived" })
    expect(shown).toBeVisible()
    expect(within(panel()).getByRole("alert")).toHaveTextContent("Your unsaved text for this issue is kept as a draft")
    await waitFor(() =>
      expect(fake.saveDraftRequests).toContainEqual(
        expect.objectContaining({ issueId: 1, type: "description", text: "The saved text. Still typing." }),
      ),
    )
  })

  it("offers neither action for an issue whose file cannot be changed", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    act(() => fake.breakIssue(1, "The frontmatter is not valid YAML."))
    await view.findByText(/It is listed under Problems/)

    await user.click(view.getByRole("button", { name: "More actions" }))
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Reveal in file manager",
      "Copy file path",
    ])
  })
})

describe("Archive and Move to trash in the menu of a card (spec 12.3, 12.9)", () => {
  async function chooseOnCard(user: User, id: number, item: string) {
    await user.pointer({ keys: "[MouseRight]", target: await card(id) })
    await user.click(within(screen.getByRole("menu", { name: `Issue ${id}` })).getByRole("menuitem", { name: item }))
  }

  it("archives from the menu of a card, with no view of the issue open", async () => {
    const { fake, user } = renderApp()

    await chooseOnCard(user, 1, "Archive")

    await waitFor(() => expect(cardIds()).toEqual(["Issue 2: Second"]))
    expect(fake.stored("archive")).toEqual([1, 5, 6])
    expect(moves(fake)).toEqual([{ call: "archive", request: { id: 1 } }])
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument()
  })

  it("moves to the trash from the menu of a card and asks nothing: the trash is the way back", async () => {
    const { fake, user } = renderApp()

    await chooseOnCard(user, 2, "Move to trash")

    await waitFor(() => expect(cardIds()).toEqual(["Issue 1: First"]))
    expect(fake.stored("trash")).toEqual([2, 8, 9])
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("asks what to do with unsaved text first, as the menu of the issue view does", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    await user.click(view.getByRole("radio", { name: "Write" }))
    typeInEditor(" And more.", panel())

    await chooseOnCard(user, 1, "Archive")
    await user.click(within(await dialog("Unsaved changes")).getByRole("button", { name: "Cancel" }))
    expect(fake.calls).not.toContain("archive")
    expect(cardIds()).toContain("Issue 1: First")

    await chooseOnCard(user, 1, "Move to trash")
    await user.click(within(await dialog("Unsaved changes")).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(fake.stored("trash")).toEqual([1, 8, 9]))
    expect(fake.description(1)).toBe("The saved text. And more.")
  })

  it("INV-13: opens the issue in the side panel to say why it could not be archived", async () => {
    const { fake, user } = renderApp()
    fake.failNext("archive", {
      code: "INVALID_PATH",
      message: '"attachments/000001" is not a folder, so napkid does not move it. Nothing was changed.',
    })

    await chooseOnCard(user, 1, "Archive")

    expect(await within(panel()).findByRole("alert")).toHaveTextContent('"attachments/000001" is not a folder')
    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("First"))
    expect(cardIds()).toContain("Issue 1: First")
  })

  it("INV-13: says why in the tab of the issue when it has one, and opens no panel for it", async () => {
    const { fake, user } = renderApp()
    await chooseOnCard(user, 1, "Open in tab")
    await screen.findByRole("article", { name: "Issue 1" })
    await user.click(screen.getByRole("tab", { name: "Board" }))
    fake.failNext("trash", { code: "FILE_BUSY", message: "Another program has the file open." })

    await chooseOnCard(user, 1, "Move to trash")

    await waitFor(() => expect(fake.calls).toContain("trash"))
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument()
    await user.click(screen.getByRole("tab", { name: "#1 First" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Another program has the file open.")
  })
})

describe("automatic archiving (spec 8.9)", () => {
  it("asks once the workspace is open, and says without interrupting how many issues were archived", async () => {
    const fake = createFakeApi({ workspace: WORKSPACE })
    fake.makeDue([2])
    render(<App api={fake.api} />)
    const user = userEvent.setup()

    const notice = within(await screen.findByRole("region", { name: "Automatic archiving" }))
    expect(notice.getByRole("status")).toHaveTextContent("1 completed issue was archived automatically.")
    expect(fake.lifecycleRequests).toEqual([{ call: "archiveCompleted", request: { unsaved: [] } }])
    expect(checks(fake)).toHaveLength(1)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await waitFor(() => expect(cardIds()).toEqual(["Issue 1: First"]))

    await user.click(notice.getByRole("button", { name: "View archive" }))
    const view = within(await screen.findByRole("region", { name: "Archive" }))
    await waitFor(() => expect(rows(view).map((cells) => cells[0])).toContain("#2"))
    expect(screen.queryByRole("region", { name: "Automatic archiving" })).not.toBeInTheDocument()
  })

  it("says nothing when nothing was due, and can be dismissed when something was", async () => {
    const quiet = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    await waitFor(() => expect(quiet.fake.calls).toContain("archiveCompleted"))
    expect(screen.queryByRole("region", { name: "Automatic archiving" })).not.toBeInTheDocument()
  })

  it("counts in the plural and goes away on Dismiss", async () => {
    const fake = createFakeApi({ workspace: WORKSPACE })
    fake.makeDue([1, 2])
    render(<App api={fake.api} />)
    const user = userEvent.setup()
    const notice = within(await screen.findByRole("region", { name: "Automatic archiving" }))
    expect(notice.getByRole("status")).toHaveTextContent("2 completed issues were archived automatically.")
    await user.click(notice.getByRole("button", { name: "Dismiss" }))
    expect(screen.queryByRole("region", { name: "Automatic archiving" })).not.toBeInTheDocument()
  })

  it("asks again every hour while the workspace is open, naming the issues that are being edited", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    await waitFor(() => expect(fake.lifecycleRequests).toHaveLength(1))
    await user.click(view.getByRole("radio", { name: "Write" }))
    fake.makeDue([1, 2])

    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000 - 1)
    })
    expect(fake.lifecycleRequests).toHaveLength(1)
    await act(async () => {
      vi.advanceTimersByTime(1)
    })

    // Issue 1 is in Write mode: it stays, although nothing in it has been typed yet.
    await waitFor(() => expect(fake.lifecycleRequests.at(-1)?.request).toEqual({ unsaved: [1] }))
    await waitFor(() => expect(fake.stored("archive")).toEqual([2, 5, 6]))
    expect(await screen.findByRole("region", { name: "Automatic archiving" })).toHaveTextContent(
      "1 completed issue was archived automatically.",
    )
    expect(view.getByLabelText("Title")).toHaveValue("First")
  })

  it("stops asking when the workspace is closed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    const { fake, user } = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    await waitFor(() => expect(fake.lifecycleRequests).toHaveLength(1))
    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    await screen.findByRole("button", { name: "Create workspace" })

    await act(async () => {
      vi.advanceTimersByTime(3 * 60 * 60 * 1000)
    })
    expect(fake.lifecycleRequests).toHaveLength(1)
  })

  it("shows an issue that was archived while its tab was open as archived, with the way back", async () => {
    const { fake, user } = renderApp()
    await user.click(await card(2))
    await within(panel()).findByLabelText("Title")

    fake.makeDue([2])
    await act(async () => {
      await fake.api.lifecycle.archiveCompleted({ unsaved: [] })
    })

    const shown = within(await within(panel()).findByRole("article", { name: "Issue 2, archived" }))
    expect(shown.getByRole("button", { name: "Unarchive" })).toBeVisible()
  })
})
