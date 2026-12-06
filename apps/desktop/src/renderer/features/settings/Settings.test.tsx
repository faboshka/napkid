import { type UpdateConfigRequest, UpdateConfigRequestSchema } from "@napkid/contracts"
import {
  act,
  type BoundFunctions,
  fireEvent,
  type queries,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { typeInEditor } from "@/test/editor"
import { createFakeApi, type FakeApi, type FakeWorkspace, issue, update } from "@/test/fake-api"

const WORKSPACE: FakeWorkspace = {
  name: "Board",
  issues: [
    issue(1, { title: "First", status: "todo", priority: "high", tags: ["a", "b"] }),
    issue(2, { title: "Second", status: "todo" }),
    issue(3, { title: "Third", status: "backlog", tags: ["A"] }),
    issue(4, { title: "Fourth", status: "done", completedAt: "2026-11-02T00:00:00Z" }),
  ],
  archived: [issue(5, { title: "Shipped", status: "todo", priority: "high", tags: ["a"] })],
  trashed: [issue(9, { title: "Gone", status: "todo", tags: ["a"] })],
  descriptions: { 1: "The saved text." },
}

type User = ReturnType<typeof userEvent.setup>
type View = BoundFunctions<typeof queries>

function renderApp(workspace: FakeWorkspace = WORKSPACE) {
  const fake = createFakeApi({ workspace })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

/** Opens the Settings tab and waits until it has what it asks the main process for. */
async function openSettings(user: User): Promise<View> {
  await user.click(await screen.findByRole("button", { name: "Settings" }))
  const region = await screen.findByRole("region", { name: "Settings" })
  await within(region).findByRole("button", { name: "Look at version 1" })
  return within(region)
}

const dialog = (name: string) => screen.findByRole("dialog", { name })
const bar = () => within(screen.getByRole("region", { name: "Unsaved settings" }))
const saves = (fake: FakeApi): UpdateConfigRequest[] =>
  fake.settingsRequests.flatMap((entry) =>
    entry.call === "updateConfig" ? [UpdateConfigRequestSchema.parse(entry.request)] : [],
  )
const statusNames = (view: View): string[] =>
  view.getAllByRole<HTMLInputElement>("textbox", { name: /^Name of the status / }).map((input) => input.value)

/** The element around another one that a selector names. */
function around(element: Element, selector: string): HTMLElement {
  const found = element.closest(selector)
  if (!(found instanceof HTMLElement)) {
    throw new Error(`Nothing around it matches ${selector}.`)
  }
  return found
}

/** Answers a question of the app with one of its buttons. */
async function answer(user: User, title: string, button: string): Promise<HTMLElement> {
  const question = await dialog(title)
  await user.click(within(question).getByRole("button", { name: button }))
  return question
}

async function rename(user: User, view: View, label: string, text: string): Promise<void> {
  const input = view.getByRole("textbox", { name: label })
  await user.clear(input)
  if (text !== "") {
    await user.type(input, text)
  }
}

describe("the Settings tab (spec 12.8)", () => {
  it("opens from the toolbar, one tab only, with a workspace part and an application part", async () => {
    const { fake, user } = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    // Nothing is counted before the view is opened.
    expect(fake.calls).not.toContain("getConfigUsage")

    const view = await openSettings(user)
    expect(screen.getByRole("tab", { name: "Settings", selected: true })).toBeVisible()
    expect(view.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Workspace",
      "Application",
    ])
    expect(view.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual([
      "Name",
      "Statuses",
      "Priorities",
      "Fields",
      "Automatic archiving",
      "Versions of the configuration",
      "History of the configuration",
      "Tags",
      "Theme",
      "Order of updates",
    ])
    expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Board")
    expect(statusNames(view)).toEqual(["Backlog", "Todo", "In Progress", "In Review", "Done"])

    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.click(screen.getByRole("button", { name: "Settings" }))
    expect(screen.getAllByRole("tab", { name: "Settings" })).toHaveLength(1)
    await user.click(screen.getByRole("button", { name: "Close Settings" }))
    expect(screen.queryByRole("tab", { name: "Settings" })).not.toBeInTheDocument()
  })

  it("holds the theme while a workspace is open; without one the header does (spec 12.11)", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    // One switcher, and it is in the Settings view.
    expect(screen.getAllByRole("radiogroup", { name: "Theme" })).toHaveLength(1)
    await user.click(within(view.getByRole("radiogroup", { name: "Theme" })).getByRole("radio", { name: "Dark" }))
    await waitFor(() => expect(fake.setPreferenceRequests).toEqual([{ key: "theme", value: "dark" }]))
    // The theme belongs to the computer: it is no change to the workspace.
    expect(screen.queryByRole("region", { name: "Unsaved settings" })).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    const header = within(await screen.findByRole("banner"))
    expect(await header.findByRole("radio", { name: "Dark", checked: true })).toBeVisible()
  })

  it("holds the order an issue shows its updates in, for the computer and not for the workspace (spec 12.13)", async () => {
    const { fake, user } = renderApp({
      ...WORKSPACE,
      updates: { 1: [update("u-a", "Older."), update("u-b", "Newer.", { at: "2026-11-03T10:00:00Z" })] },
    })
    const view = await openSettings(user)
    const orders = within(view.getByRole("radiogroup", { name: "Order of updates" }))
    expect(orders.getByRole("radio", { name: "Oldest first" })).toBeChecked()

    await user.click(orders.getByRole("radio", { name: "Newest first" }))

    await waitFor(() => expect(orders.getByRole("radio", { name: "Newest first" })).toBeChecked())
    expect(fake.setPreferenceRequests).toEqual([{ key: "updatesOrder", value: "newest-first" }])
    expect(screen.queryByRole("region", { name: "Unsaved settings" })).not.toBeInTheDocument()
    expect(saves(fake)).toEqual([])

    // An issue that is opened now starts with it.
    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.click(await screen.findByRole("button", { name: /^Issue 1:/ }))
    const list = await screen.findByRole("list", { name: "Updates, newest first" })
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("Newer.")
  })

  it("INV-4: keeps the order that was preferred and says so when the choice cannot be stored", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    const orders = within(view.getByRole("radiogroup", { name: "Order of updates" }))
    fake.failNextSetPreference()

    await user.click(orders.getByRole("radio", { name: "Newest first" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("The preference could not be saved.")
    expect(orders.getByRole("radio", { name: "Oldest first" })).toBeChecked()
    expect(orders.getByRole("radio", { name: "Newest first" })).not.toBeChecked()
  })

  it("renames the workspace with one save, and marks the tab while the change is not saved", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    const tab = () => within(screen.getByRole("tab", { name: /^Settings/ }))
    expect(tab().queryByRole("img", { name: "unsaved changes" })).not.toBeInTheDocument()
    expect(fake.closeGuardArmed()).toBe(false)

    await rename(user, view, "Workspace name", "Renamed")
    expect(tab().getByRole("img", { name: "unsaved changes" })).toBeVisible()
    expect(bar().getByText("The settings have changes that are not saved.")).toBeVisible()
    // The window does not close over it without asking (spec 12.9).
    await waitFor(() => expect(fake.closeGuardArmed()).toBe(true))
    expect(saves(fake)).toEqual([])

    await user.click(bar().getByRole("button", { name: "Save settings" }))

    expect(await view.findByRole("status")).toHaveTextContent("Saved.")
    expect(saves(fake)).toHaveLength(1)
    expect(saves(fake)[0]).toMatchObject({ statusReplacements: {}, priorityReplacements: {}, unsaved: [] })
    expect(saves(fake)[0]?.config.workspace.name).toBe("Renamed")
    expect(screen.queryByRole("region", { name: "Unsaved settings" })).not.toBeInTheDocument()
    expect(tab().queryByRole("img", { name: "unsaved changes" })).not.toBeInTheDocument()
    await waitFor(() => expect(fake.closeGuardArmed()).toBe(false))
    // The name in the header is the name of the workspace.
    expect(within(screen.getByRole("banner")).getByText("Renamed")).toBeVisible()
    // No issue was rewritten, so nobody was asked anything.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await user.click(view.getByRole("button", { name: "Dismiss" }))
    expect(view.queryByRole("status")).not.toBeInTheDocument()
  })

  it("puts the form back when the changes are discarded, and sends nothing", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "Renamed")
    await user.click(view.getByRole("button", { name: "Delete In Review" }))
    expect(statusNames(view)).toEqual(["Backlog", "Todo", "In Progress", "Done"])

    await user.click(bar().getByRole("button", { name: "Discard changes" }))

    expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Board")
    expect(statusNames(view)).toEqual(["Backlog", "Todo", "In Progress", "In Review", "Done"])
    expect(screen.queryByRole("region", { name: "Unsaved settings" })).not.toBeInTheDocument()
    expect(saves(fake)).toEqual([])
    // A form that is typed back to where it started has nothing to save either.
    await rename(user, view, "Workspace name", "Board")
    expect(screen.queryByRole("region", { name: "Unsaved settings" })).not.toBeInTheDocument()
  })

  it("says what is wrong with the form, and saves only when it is right (spec 7.2)", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Name of the status todo", "")
    await user.selectOptions(view.getByRole("combobox", { name: "Category of Backlog" }), "Completed")

    const faults = within(bar().getByRole("alert")).getAllByRole("listitem")
    expect(faults.map((fault) => fault.textContent)).toEqual([
      'Status "todo", name: Must be one line of 1 to 40 characters.',
      "Default status: The default status must be in the active category.",
    ])
    expect(bar().getByRole("button", { name: "Save settings" })).toBeDisabled()
    // A completed status cannot be the default: new issues start there.
    expect(view.getByRole("radio", { name: "Backlog is the default status" })).toBeDisabled()

    await rename(user, view, "Name of the status todo", "To do")
    await user.click(view.getByRole("radio", { name: "To do is the default status" }))
    expect(bar().queryByRole("alert")).not.toBeInTheDocument()
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    // Backlog holds an issue and became a completed status: that rewrites the issue.
    await answer(user, "Save the settings", "Save and rewrite")
    await waitFor(() => expect(saves(fake)).toHaveLength(1))
    expect(saves(fake)[0]?.config.statuses).toMatchObject({ default: "todo" })
  })

  it("adds a status with an ID from its name, moves it, and deletes it again without a question", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await user.type(view.getByRole("textbox", { name: "Name of the new status" }), "Needs Review")
    await user.click(view.getByRole("button", { name: "Add status" }))

    expect(view.getByRole("textbox", { name: "Name of the status needs-review" })).toHaveValue("Needs Review")
    expect(view.getByRole("textbox", { name: "Name of the new status" })).toHaveValue("")
    expect(view.getByRole("button", { name: "Move Needs Review down" })).toBeDisabled()
    await user.click(view.getByRole("button", { name: "Move Needs Review up" }))
    await user.click(view.getByRole("button", { name: "Move Needs Review up" }))
    expect(statusNames(view)).toEqual(["Backlog", "Todo", "In Progress", "Needs Review", "In Review", "Done"])
    expect(view.getByRole("button", { name: "Move Backlog up" })).toBeDisabled()

    // A second one of the same name gets an ID of its own.
    await user.type(view.getByRole("textbox", { name: "Name of the new status" }), "Needs review")
    await user.click(view.getByRole("button", { name: "Add status" }))
    expect(view.getByRole("textbox", { name: "Name of the status needs-review-2" })).toBeVisible()

    const [added] = view.getAllByRole("button", { name: "Delete Needs review" })
    expect(added).toBeDefined()
    if (added !== undefined) {
      await user.click(added)
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await waitFor(() => expect(saves(fake)).toHaveLength(1))
    expect(saves(fake)[0]?.config.statuses.options.map((option) => [option.id, option.category])).toEqual([
      ["backlog", "active"],
      ["todo", "active"],
      ["in-progress", "active"],
      ["needs-review", "active"],
      ["in-review", "active"],
      ["done", "completed"],
    ])
  })

  it("asks what the issues of a deleted status get, and rewrites them on save after saying how many", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    const todo = around(view.getByRole("textbox", { name: "Name of the status todo" }), "tr")
    expect(within(todo).getByText("3 issues, 1 of them archived")).toBeVisible()

    await user.click(view.getByRole("button", { name: "Delete Todo" }))
    const question = within(await dialog('Delete "Todo"'))
    // The trashed issue is not counted: the trash is never touched (spec 7.7).
    expect(question.getByText(/3 issues carry it: 2 on the board and 1 in the archive\./)).toBeVisible()
    const choice = question.getByRole("combobox", { name: "Which status do they get instead?" })
    expect(
      within(choice)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Backlog", "In Progress", "In Review", "Done"])
    await user.click(question.getByRole("button", { name: "Cancel" }))
    expect(statusNames(view)).toContain("Todo")

    await user.click(view.getByRole("button", { name: "Delete Todo" }))
    await user.selectOptions(
      within(await dialog('Delete "Todo"')).getByRole("combobox", { name: "Which status do they get instead?" }),
      "In Progress",
    )
    await answer(user, 'Delete "Todo"', "Delete status")
    expect(statusNames(view)).not.toContain("Todo")
    expect(view.getByText('Issues with the status "Todo" move to "In Progress".')).toBeVisible()
    expect(saves(fake)).toEqual([])

    await user.click(bar().getByRole("button", { name: "Save settings" }))
    const confirm = await dialog("Save the settings")
    expect(confirm).toHaveTextContent(
      "Saving rewrites up to 3 issue files (2 on the board and 1 in the archive). Each rewritten issue gets a revision. Issues in the trash are not touched.",
    )
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }))
    expect(saves(fake)).toEqual([])
    expect(bar().getByRole("button", { name: "Save settings" })).toBeEnabled()

    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await answer(user, "Save the settings", "Save and rewrite")
    expect(await view.findByRole("status")).toHaveTextContent("Saved. 3 issues were rewritten.")
    expect(saves(fake)[0]).toMatchObject({ statusReplacements: { todo: "in-progress" }, priorityReplacements: {} })
    expect(fake.issues().map((entry) => [entry.id, entry.status])).toEqual([
      [3, "backlog"],
      [1, "in-progress"],
      [2, "in-progress"],
      [4, "done"],
    ])
    // The board shows what the workspace is now.
    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(screen.queryByRole("region", { name: "Todo" })).not.toBeInTheDocument()
    expect(await screen.findByRole("button", { name: /^Issue 1:/ })).toBeVisible()
  })

  it("does not offer to delete the default status, or one that takes the issues of a deleted status", async () => {
    const { user } = renderApp()
    const view = await openSettings(user)
    const backlog = view.getByRole("button", { name: "Delete Backlog" })
    expect(backlog).toBeDisabled()
    expect(backlog).toHaveAttribute("title", "The default status cannot be deleted. Choose another default first.")

    await user.click(view.getByRole("button", { name: "Delete Todo" }))
    await user.selectOptions(
      within(await dialog('Delete "Todo"')).getByRole("combobox", { name: "Which status do they get instead?" }),
      "In Review",
    )
    await answer(user, 'Delete "Todo"', "Delete status")
    const target = view.getByRole("button", { name: "Delete In Review" })
    expect(target).toBeDisabled()
    expect(target).toHaveAttribute("title", "Issues of a deleted status move here. Save the settings first.")
    // Another default frees the first one.
    await user.click(view.getByRole("radio", { name: "In Progress is the default status" }))
    expect(view.getByRole("button", { name: "Delete Backlog" })).toBeEnabled()
  })

  it("lets the issues of a deleted priority get another one, or none", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await user.click(view.getByRole("button", { name: "Delete High" }))
    const question = within(await dialog('Delete "High"'))
    expect(question.getByText(/2 issues carry it: 1 on the board and 1 in the archive\./)).toBeVisible()
    const choice = question.getByRole("combobox", { name: "Which priority do they get instead?" })
    expect(choice).toHaveValue("")
    expect(
      within(choice)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["No priority", "Low", "Medium", "Urgent"])
    await user.click(question.getByRole("button", { name: "Delete priority" }))
    expect(view.getByText('Issues with the priority "High" lose their priority.')).toBeVisible()

    // A priority that nothing carries goes without a question, and the default goes with it.
    await user.click(view.getByRole("radio", { name: "Medium is the default priority" }))
    await user.click(view.getByRole("button", { name: "Delete Medium" }))
    expect(view.getByRole("radio", { name: "New issues start without a priority" })).toBeChecked()

    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await answer(user, "Save the settings", "Save and rewrite")
    await waitFor(() => expect(saves(fake)).toHaveLength(1))
    expect(saves(fake)[0]).toMatchObject({ statusReplacements: {}, priorityReplacements: { high: null } })
    expect(saves(fake)[0]?.config.priorities).toEqual({
      default: null,
      options: [
        { id: "low", name: "Low", color: "#64748B" },
        { id: "urgent", name: "Urgent", color: "#D35D5D" },
      ],
    })
    expect(fake.issues().find((entry) => entry.id === 1)?.priority).toBeNull()
  })

  it("takes a filter of the board with a priority that is deleted, so that no issue is hidden by a filter nobody sees", async () => {
    const { user } = renderApp()
    await user.click(await screen.findByRole("button", { name: /^Filters/ }))
    await user.click(screen.getByRole("checkbox", { name: "High" }))
    expect(screen.getByRole("button", { name: "Filters (1)" })).toBeVisible()
    expect(screen.queryByRole("button", { name: /^Issue 2:/ })).not.toBeInTheDocument()

    const view = await openSettings(user)
    await user.click(view.getByRole("button", { name: "Delete High" }))
    await answer(user, 'Delete "High"', "Delete priority")
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await answer(user, "Save the settings", "Save and rewrite")
    await view.findByRole("status")

    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(await screen.findByRole("button", { name: /^Issue 2:/ })).toBeVisible()
    expect(screen.getByRole("button", { name: "Filters" })).toBeVisible()
    expect(screen.queryByRole("checkbox", { name: "High" })).not.toBeInTheDocument()
  })

  it("recolors, renames, reorders, and adds in both lists, and writes no issue for it", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    // The color control of the system cannot be typed into; it reports the color it was set to.
    fireEvent.change(view.getByLabelText("Color of Todo"), { target: { value: "#12ab34" } })
    fireEvent.change(view.getByLabelText("Color of High"), { target: { value: "#abcdef" } })
    await rename(user, view, "Name of the priority high", "Important")
    await user.click(view.getByRole("button", { name: "Move Important up" }))
    await user.click(view.getByRole("button", { name: "Move Low down" }))
    await user.type(view.getByRole("textbox", { name: "Name of the new priority" }), "Top")
    await user.click(view.getByRole("button", { name: "Add priority" }))
    await user.click(view.getByRole("radio", { name: "Top is the default priority" }))
    expect(view.getByRole("textbox", { name: "Name of the priority top" })).toHaveValue("Top")

    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await waitFor(() => expect(saves(fake)).toHaveLength(1))

    // Nothing is in use any differently, so nobody was asked anything.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(saves(fake)[0]).toMatchObject({ statusReplacements: {}, priorityReplacements: {} })
    expect(saves(fake)[0]?.config.statuses.options[1]).toEqual({
      id: "todo",
      name: "Todo",
      category: "active",
      color: "#12AB34",
    })
    expect(saves(fake)[0]?.config.priorities).toEqual({
      default: "top",
      options: [
        { id: "high", name: "Important", color: "#ABCDEF" },
        { id: "low", name: "Low", color: "#64748B" },
        { id: "medium", name: "Medium", color: "#5086D8" },
        { id: "urgent", name: "Urgent", color: "#D35D5D" },
        { id: "top", name: "Top", color: "#64748B" },
      ],
    })
    expect(fake.issues().map((entry) => [entry.id, entry.status, entry.priority])).toEqual([
      [3, "backlog", null],
      [1, "todo", "high"],
      [2, "todo", null],
      [4, "done", null],
    ])
  })

  it("says how many issues a change of category rewrites, and writes none for a status nothing carries", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await user.selectOptions(view.getByRole("combobox", { name: "Category of In Review" }), "Completed")
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await waitFor(() => expect(saves(fake)).toHaveLength(1))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.selectOptions(view.getByRole("combobox", { name: "Category of Todo" }), "Completed")
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    expect(await dialog("Save the settings")).toHaveTextContent("Saving rewrites up to 3 issue files")
    await answer(user, "Save the settings", "Save and rewrite")
    await waitFor(() => expect(saves(fake)).toHaveLength(2))
    expect(fake.issues().find((entry) => entry.id === 1)?.completedAt).not.toBeNull()
  })

  it("changes the fields, automatic archiving, and how many versions are kept", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    const onCards = view.getByRole("checkbox", { name: "Show Priority on cards" })
    expect(onCards).toBeChecked()
    await user.selectOptions(view.getByRole("combobox", { name: "Use of the field Priority" }), "Off")
    // The choice is kept and has no effect while the field is off (spec 7.3).
    expect(onCards).toBeDisabled()
    expect(onCards).toBeChecked()
    await user.selectOptions(view.getByRole("combobox", { name: "Use of the field Tags" }), "Required")
    await user.click(view.getByRole("checkbox", { name: "Show Due date on cards" }))

    const days = view.getByRole("spinbutton", { name: "Days before a completed issue is archived" })
    await user.clear(days)
    expect(within(bar().getByRole("alert")).getByRole("listitem")).toHaveTextContent(
      "Days before archiving: A whole number of days from 1 to 3650.",
    )
    await user.type(days, "7")
    await user.click(view.getByRole("checkbox", { name: "Archive completed issues automatically" }))
    expect(days).toBeDisabled()

    const kept = view.getByRole("spinbutton", { name: "Versions of the configuration to keep" })
    expect(kept).toHaveValue(30)
    await user.click(view.getByRole("checkbox", { name: "Keep every version" }))
    expect(kept).toBeDisabled()

    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await waitFor(() => expect(saves(fake)).toHaveLength(1))
    expect(saves(fake)[0]?.config).toMatchObject({
      fields: {
        priority: { mode: "off", visibility: "card_and_details" },
        due_date: { mode: "optional", visibility: "card_and_details" },
        tags: { mode: "required", visibility: "card_and_details" },
      },
      archiving: { automatic: { enabled: false, after_days: 7 } },
      configuration_history: { max_revisions: null },
    })
  })

  it("saves with Ctrl+S while the Settings tab shows (spec 12.10)", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "Renamed")
    await user.keyboard("{Control>}s{/Control}")
    await waitFor(() => expect(saves(fake)).toHaveLength(1))
    expect(saves(fake)[0]?.config.workspace.name).toBe("Renamed")
  })
})

describe("unsaved settings (spec 12.9)", () => {
  it("asks before the Settings tab closes over changes: Cancel, Discard, or Save", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "Renamed")

    await user.click(screen.getByRole("button", { name: "Close Settings" }))
    const question = await dialog("Unsaved changes")
    expect(question).toHaveTextContent("The settings have changes that are not saved.")
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    expect(screen.getByRole("tab", { name: /^Settings/ })).toBeVisible()
    expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Renamed")

    await user.click(screen.getByRole("button", { name: "Close Settings" }))
    await answer(user, "Unsaved changes", "Discard")
    expect(screen.queryByRole("tab", { name: /^Settings/ })).not.toBeInTheDocument()
    expect(saves(fake)).toEqual([])

    const again = await openSettings(user)
    expect(again.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Board")
    await rename(user, again, "Workspace name", "Kept")
    await user.keyboard("{Control>}w{/Control}")
    await answer(user, "Unsaved changes", "Save")
    await waitFor(() => expect(screen.queryByRole("tab", { name: /^Settings/ })).not.toBeInTheDocument())
    expect(saves(fake)[0]?.config.workspace.name).toBe("Kept")
  })

  it("keeps the changes while the tab is not showing, and asks before the workspace closes", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "Renamed")
    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.click(screen.getByRole("tab", { name: /^Settings/ }))
    expect(
      within(screen.getByRole("region", { name: "Settings" })).getByRole("textbox", { name: "Workspace name" }),
    ).toHaveValue("Renamed")

    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    await answer(user, "Unsaved changes", "Cancel")
    expect(screen.getByRole("tab", { name: "Board" })).toBeVisible()
    expect(fake.calls).not.toContain("close")

    // The same when the window is closed.
    act(() => fake.emitCloseRequested())
    await answer(user, "Unsaved changes", "Cancel")
    await waitFor(() => expect(fake.closeAnswers).toEqual([false]))

    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    await answer(user, "Unsaved changes", "Discard")
    await waitFor(() => expect(fake.calls).toContain("close"))
    expect(saves(fake)).toEqual([])
  })

  it("stays where it is, with the reason, when the save that was asked for fails", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "Renamed")
    await user.click(screen.getByRole("tab", { name: "Board" }))
    fake.failNext("updateConfig", { code: "DISK_FULL", message: "No space left on the disk: .napkid/config.yaml" })

    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    await answer(user, "Unsaved changes", "Save")

    const settings = within(await screen.findByRole("region", { name: "Settings" }))
    expect(await settings.findByRole("alert")).toHaveTextContent("No space left on the disk")
    expect(settings.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Renamed")
    expect(fake.calls).not.toContain("close")
  })
})

describe("the configuration and other programs (spec 7.10)", () => {
  it("INV-1: says so when the configuration changes under the form, and does not save over it", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "From the form")

    act(() =>
      fake.changeConfigOutside((config) => {
        config.workspace.name = "From outside"
      }),
    )

    expect(await bar().findByText(/Your changes belong to the older one and cannot be saved/)).toBeVisible()
    expect(bar().getByRole("button", { name: "Save settings" })).toBeDisabled()
    expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("From the form")
    // More typing does not make the changes belong to the new configuration.
    await user.type(view.getByRole("textbox", { name: "Workspace name" }), "!")
    expect(bar().getByText(/Your changes belong to the older one and cannot be saved/)).toBeVisible()
    expect(bar().getByRole("button", { name: "Save settings" })).toBeDisabled()
    await user.click(bar().getByRole("button", { name: "Discard changes" }))
    expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("From outside")
    expect(saves(fake)).toEqual([])
    // The change of the other program is a version of its own.
    expect(await view.findByRole("button", { name: "Look at version 2" })).toBeVisible()
    expect(view.getByText("Changed by another program")).toBeVisible()
  })

  it("INV-13: says why the settings cannot be changed while config.yaml cannot be used", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    act(() => fake.breakConfig([{ path: "statuses.default", message: 'The default status "nowhere" does not exist.' }]))

    const notice = await view.findByRole("alert")
    expect(notice).toHaveTextContent("Another program changed config.yaml into something napkid cannot use.")
    expect(notice).toHaveTextContent('statuses.default: The default status "nowhere" does not exist.')
    expect(view.getByRole("textbox", { name: "Workspace name" })).toBeDisabled()
    expect(view.getByRole("button", { name: "Delete In Review" })).toBeDisabled()
    expect(view.getByRole("button", { name: "Restore version 1" })).toBeDisabled()
    expect(view.getByText("Nothing can be restored while config.yaml cannot be used.")).toBeVisible()
    // The theme is no part of the workspace, and still changes.
    expect(view.getByRole("radio", { name: "Dark" })).toBeEnabled()

    await user.click(within(notice).getByRole("button", { name: "View problems" }))
    // The banner above the board carries the same name; the view is the one with the heading.
    const heading = await screen.findByRole("heading", { name: "Workspace problems" })
    const problems = within(around(heading, "section"))
    expect(problems.getByText(".napkid/config.yaml")).toBeVisible()
    expect(problems.getByText("Configuration cannot be used")).toBeVisible()

    act(() => fake.breakConfig([]))
    await user.click(screen.getByRole("tab", { name: "Settings" }))
    const again = within(screen.getByRole("region", { name: "Settings" }))
    await waitFor(() => expect(again.getByRole("textbox", { name: "Workspace name" })).toBeEnabled())
    expect(again.queryByRole("alert")).not.toBeInTheDocument()
  })
})

describe("changes that rewrite issues (spec 7.7)", () => {
  async function deleteTodo(user: User, view: View): Promise<void> {
    await user.click(view.getByRole("button", { name: "Delete Todo" }))
    await answer(user, 'Delete "Todo"', "Delete status")
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await answer(user, "Save the settings", "Save and rewrite")
  }

  it("shows how far the change has come, and lets nothing else be started meanwhile", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    const release = fake.holdNext("updateConfig")
    await deleteTodo(user, view)

    act(() => fake.emitProgress({ done: 3, total: 12 }))
    const progress = within(await dialog("Rewriting issues"))
    const meter = progress.getByRole("progressbar", { name: "How far the change has come" })
    expect(meter).toHaveAttribute("value", "3")
    expect(meter).toHaveAttribute("max", "12")
    expect(progress.getByText(/Step 3 of 12\./)).toBeVisible()
    expect(view.getByRole("textbox", { name: "Workspace name" })).toBeDisabled()
    expect(bar().getByRole("button", { name: "Save settings" })).toBeDisabled()
    expect(view.getByRole("button", { name: "Rename the tag a" })).toBeDisabled()

    act(() => fake.emitProgress({ done: 12, total: 12 }))
    expect(progress.getByText(/Step 12 of 12\./)).toBeVisible()
    await act(async () => release())
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Rewriting issues" })).not.toBeInTheDocument())
    expect(await view.findByRole("status")).toHaveTextContent("Saved. 3 issues were rewritten.")
    expect(view.getByRole("textbox", { name: "Workspace name" })).toBeEnabled()
  })

  it("names the issues that are being edited, so that a rewrite leaves them alone", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: /^Issue 1:/ }))
    const panel = screen.getByRole("complementary", { name: "Issue panel" })
    await within(panel).findByLabelText("Title")
    await user.click(within(panel).getByRole("radio", { name: "Write" }))
    typeInEditor(" Still typing.", panel)

    const view = await openSettings(user)
    await deleteTodo(user, view)

    // The change is refused as a whole, and the form keeps what it held.
    expect(await view.findByRole("alert")).toHaveTextContent("#1")
    expect(saves(fake)[0]?.unsaved).toEqual([1])
    expect(fake.issues().find((entry) => entry.id === 2)?.status).toBe("todo")
    expect(statusNames(view)).not.toContain("Todo")
    expect(bar().getByRole("button", { name: "Save settings" })).toBeEnabled()
    await user.click(within(view.getByRole("alert")).getByRole("button", { name: "Dismiss" }))
    expect(view.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("asks again for the issue in view when the configuration changes, though its file did not (spec 6.8)", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: /^Issue 3:/ }))
    await within(screen.getByRole("complementary", { name: "Issue panel" })).findByLabelText("Title")
    const view = await openSettings(user)
    const reads = (): number => fake.calls.filter((call) => call === "get").length
    const before = reads()

    // A field that becomes required gives issues without a value a Warning: the file is the same, the judgment is not.
    await user.selectOptions(view.getByRole("combobox", { name: "Use of the field Priority" }), "Required")
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await view.findByRole("status")

    await waitFor(() => expect(reads()).toBe(before + 1))
  })

  it("shows an issue that a change rewrote as it is now, in the view that has it open", async () => {
    const { user } = renderApp()
    await user.click(await screen.findByRole("button", { name: /^Issue 1:/ }))
    const panel = within(screen.getByRole("complementary", { name: "Issue panel" }))
    expect(await panel.findByLabelText("Status")).toHaveValue("todo")

    const view = await openSettings(user)
    await deleteTodo(user, view)
    await view.findByRole("status")
    await user.click(screen.getByRole("tab", { name: "Board" }))

    await waitFor(() => expect(panel.getByLabelText("Status")).toHaveValue("backlog"))
  })
})

describe("tags in Settings (spec 7.6)", () => {
  const tagRows = (view: View): string[] =>
    view.getAllByRole("checkbox", { name: /^Choose the tag / }).map((box) => around(box, "li").textContent ?? "")

  it("lists the tags of the board and the archive with their use, and renames one after a question", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    // "A" and "a" are two tags. The trashed issue is not counted.
    expect(tagRows(view)).toEqual(["A1 issueRename", "a2 issues, 1 of them archivedRename", "b1 issueRename"])

    await user.click(view.getByRole("button", { name: "Rename the tag a" }))
    const input = view.getByRole("textbox", { name: "New name for the tag a" })
    expect(input).toHaveValue("a")
    await user.clear(input)
    await user.type(input, " area ")
    await user.click(view.getByRole("button", { name: "Rename" }))
    const question = await dialog("Rename tag")
    expect(question).toHaveTextContent('"a" becomes "area" in 2 issues. Each gets a revision.')
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    expect(fake.settingsRequests).toEqual([])

    await user.click(view.getByRole("button", { name: "Rename" }))
    await answer(user, "Rename tag", "Rename")
    expect(await view.findByRole("status")).toHaveTextContent("Saved. 2 issues were rewritten.")
    expect(fake.settingsRequests).toEqual([{ call: "renameTag", request: { from: "a", to: "area", unsaved: [] } }])
    await waitFor(() => expect(tagRows(view).map((row) => row.slice(0, 4))).toEqual(["A1 i", "area", "b1 i"]))
    // No change to the configuration: nothing to save, and no new version.
    expect(screen.queryByRole("region", { name: "Unsaved settings" })).not.toBeInTheDocument()
    expect(view.queryByRole("button", { name: "Look at version 2" })).not.toBeInTheDocument()
  })

  it("leaves a rename that changes nothing, and shows why one is refused", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await user.click(view.getByRole("button", { name: "Rename the tag a" }))
    await user.click(view.getByRole("button", { name: "Rename" }))
    expect(view.queryByRole("textbox", { name: "New name for the tag a" })).not.toBeInTheDocument()
    expect(fake.settingsRequests).toEqual([])

    await user.click(view.getByRole("button", { name: "Rename the tag a" }))
    const input = view.getByRole("textbox", { name: "New name for the tag a" })
    await user.clear(input)
    await user.type(input, "a,b")
    expect(view.getByText("A tag is 1 to 50 characters with no comma and no line break.")).toBeVisible()
    expect(view.getByRole("button", { name: "Rename" })).toBeDisabled()
    await user.clear(input)
    await user.type(input, "B")
    expect(view.getByText('The tag "b" differs from this one only by case. The two stay two tags.')).toBeVisible()
    await user.clear(input)
    await user.type(input, "b")
    await user.click(view.getByRole("button", { name: "Rename" }))
    await answer(user, "Rename tag", "Rename")
    expect(await view.findByRole("alert")).toHaveTextContent('The tag "b" is in use already.')
    // The name is still there to be changed.
    expect(view.getByRole("textbox", { name: "New name for the tag a" })).toHaveValue("b")
    await user.click(view.getByRole("button", { name: "Cancel" }))
    expect(view.getByRole("button", { name: "Rename the tag a" })).toBeVisible()
  })

  it("merges the chosen tags into one after a question", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    expect(view.queryByRole("combobox", { name: "Tag to merge into" })).not.toBeInTheDocument()
    await user.click(view.getByRole("checkbox", { name: "Choose the tag a for merging" }))
    await user.click(view.getByRole("checkbox", { name: "Choose the tag A for merging" }))
    expect(view.getByText("Merge the 2 chosen tags into")).toBeVisible()
    expect(view.getByRole("button", { name: "Merge" })).toBeDisabled()

    await user.type(view.getByRole("combobox", { name: "Tag to merge into" }), "area")
    await user.click(view.getByRole("button", { name: "Merge" }))
    const question = await dialog("Merge tags")
    expect(question).toHaveTextContent('"a", "A" become "area" in up to 3 issues.')
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    expect(fake.settingsRequests).toEqual([])
    expect(view.getByRole("combobox", { name: "Tag to merge into" })).toHaveValue("area")

    await user.click(view.getByRole("button", { name: "Merge" }))
    await answer(user, "Merge tags", "Merge")

    expect(await view.findByRole("status")).toHaveTextContent("Saved. 3 issues were rewritten.")
    expect(fake.settingsRequests).toEqual([
      { call: "mergeTags", request: { from: ["a", "A"], into: "area", unsaved: [] } },
    ])
    await waitFor(() => expect(tagRows(view).map((row) => row.slice(0, 4))).toEqual(["area", "b1 i"]))
    expect(view.queryByRole("combobox", { name: "Tag to merge into" })).not.toBeInTheDocument()
    expect(fake.issues().find((entry) => entry.id === 3)?.tags).toEqual(["area"])
  })

  it("says so when no issue has a tag, and when the field is switched off", async () => {
    const none = renderApp({ issues: [issue(1)] })
    const view = await openSettings(none.user)
    expect(view.getByText("No issue on the board or in the archive has a tag.")).toBeVisible()
    await none.user.selectOptions(view.getByRole("combobox", { name: "Use of the field Tags" }), "Off")
    await none.user.click(bar().getByRole("button", { name: "Save settings" }))
    expect(await view.findByText("The field Tags is switched off.")).toBeVisible()
  })
})

describe("the history of the configuration (spec 7.8)", () => {
  const versions = (view: View): string[][] => {
    const table = around(view.getByRole("button", { name: "Look at version 1" }), "table")
    return within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole("cell")
          .slice(0, 3)
          .map((cell) => cell.textContent ?? ""),
      )
  }

  it("lists the versions, the newest first, and shows the file of one", async () => {
    const { user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "Renamed")
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await view.findByRole("button", { name: "Look at version 2" })

    const rows = versions(view)
    expect(rows.map((row) => [row[0], row[2]])).toEqual([
      ["2Current", "Saved in napkid"],
      ["1", "Saved in napkid"],
    ])
    expect(rows[0]?.[1]).toMatch(/2026/)
    expect(view.getByRole("button", { name: "Restore version 2" })).toBeDisabled()

    await user.click(view.getByRole("button", { name: "Look at version 1" }))
    const shown = within(await view.findByRole("region", { name: "Version 1 of the configuration" }))
    expect(shown.getByText(/name: "Board"/)).toBeVisible()
    await user.click(shown.getByRole("button", { name: "Close" }))
    expect(view.queryByRole("region", { name: "Version 1 of the configuration" })).not.toBeInTheDocument()
  })

  it("restores a version after a question, and not while the form has changes", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await rename(user, view, "Workspace name", "Renamed")
    expect(view.getByRole("button", { name: "Restore version 1" })).toBeDisabled()
    expect(view.getByText("Save or discard the changes above before restoring a version.")).toBeVisible()
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await view.findByRole("button", { name: "Look at version 2" })

    await user.click(view.getByRole("button", { name: "Restore version 1" }))
    const question = await dialog("Restore version 1")
    expect(question).toHaveTextContent("Issues are not changed back.")
    await user.click(within(question).getByRole("button", { name: "Cancel" }))
    expect(fake.settingsRequests.map((entry) => entry.call)).toEqual(["updateConfig"])

    await user.click(view.getByRole("button", { name: "Restore version 1" }))
    await answer(user, "Restore version 1", "Restore")
    await view.findByRole("button", { name: "Look at version 3" })
    expect(fake.settingsRequests.at(-1)).toMatchObject({ call: "restoreConfig", request: { revision: 1, unsaved: [] } })
    expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Board")
    expect(versions(view)[0]?.[0]).toBe("3Current")
  })

  it("shows why a version is not restored (INV-13)", async () => {
    const { fake, user } = renderApp()
    const view = await openSettings(user)
    await user.type(view.getByRole("textbox", { name: "Name of the new status" }), "Blocked")
    await user.click(view.getByRole("button", { name: "Add status" }))
    await user.click(bar().getByRole("button", { name: "Save settings" }))
    await view.findByRole("button", { name: "Look at version 2" })
    act(() => fake.changeIssue(2, { fields: { status: "blocked" } }))

    await user.click(view.getByRole("button", { name: "Restore version 1" }))
    await answer(user, "Restore version 1", "Restore")

    expect(await view.findByRole("alert")).toHaveTextContent(
      'Version 1 cannot be restored: issues carry the status "blocked", which it does not have. Nothing was changed.',
    )
    expect(fake.config().statuses.options.map((option) => option.id)).toContain("blocked")
  })
})
