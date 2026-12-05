import type { EmergencyDraft } from "@napkid/contracts"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { editorText, replaceEditorText, typeInEditor } from "@/test/editor"
import { createFakeApi, type FakeWorkspace, fakeHash, issue } from "@/test/fake-api"

const WORKSPACE: FakeWorkspace = {
  issues: [
    issue(1, { title: "First", tags: ["backend"], priority: "low" }),
    issue(2, { title: "Second", status: "todo" }),
  ],
  descriptions: { 1: "The saved text of **one**.", 2: "" },
}

function renderApp(workspace: FakeWorkspace = WORKSPACE) {
  const fake = createFakeApi({ workspace })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

const card = (id: number) => screen.findByRole("button", { name: new RegExp(`^Issue ${id}:`) })
const panel = () => screen.getByRole("complementary", { name: "Issue panel" })
const tabs = () => screen.queryAllByRole("tab", { name: /^#\d+/ }).map((tab) => tab.textContent)
const selectedTab = () => screen.getByRole("tab", { selected: true }).textContent
const question = (name = "Unsaved changes") => screen.findByRole("dialog", { name })

/** Opens issue 1 in the side panel and waits for it to be loaded. */
async function openPanel(user: ReturnType<typeof userEvent.setup>, id = 1) {
  await user.click(await card(id))
  await within(panel()).findByLabelText("Title")
  return within(panel())
}

/** Opens the panel and puts unsaved text into the description. */
async function startDraft(user: ReturnType<typeof userEvent.setup>, text = " And unsaved text.") {
  const view = await openPanel(user)
  await user.click(view.getByRole("radio", { name: "Write" }))
  typeInEditor(text, panel())
  return view
}

describe("side panel and issue tabs (spec 12.3, 12.4)", () => {
  it("opens an issue in the side panel on a click, in Preview, and another issue replaces it", async () => {
    const { user } = renderApp()
    const view = await openPanel(user)

    expect(view.getByLabelText("Title")).toHaveValue("First")
    expect(view.getByRole("combobox", { name: "Status" })).toHaveValue("backlog")
    expect(view.getByRole("radio", { name: "Preview" })).toBeChecked()
    expect(view.getByText("one").tagName).toBe("STRONG")
    expect(tabs()).toEqual([])

    await user.click(await card(2))
    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("Second"))
    expect(within(panel()).getByText("No description.")).toBeVisible()
    expect(screen.getAllByRole("complementary")).toHaveLength(1)
  })

  it("opens one tab per issue, whichever way it is asked for", async () => {
    const { user } = renderApp()
    const view = await openPanel(user)

    await user.click(view.getByRole("button", { name: "Open in a tab" }))
    expect(selectedTab()).toBe("#1 First")
    expect(await screen.findByRole("article", { name: "Issue 1" })).toBeVisible()
    // The board, with its panel, is out of sight while a tab shows.
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument()

    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.keyboard("{Control>}")
    await user.click(await card(1))
    await user.keyboard("{/Control}")
    expect(selectedTab()).toBe("#1 First")

    await user.click(screen.getByRole("tab", { name: "Board" }))
    fireEvent(await card(1), new MouseEvent("auxclick", { bubbles: true, button: 1 }))
    expect(selectedTab()).toBe("#1 First")

    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.click(within(await card(2)).getByRole("button", { name: "Open issue 2 in a tab" }))
    expect(selectedTab()).toBe("#2 Second")
    expect(tabs()).toEqual(["#1 First", "#2 Second"])
  })

  it("opens the tab from the context menu of a card, and the click in the menu is not a click on the card", async () => {
    const { user } = renderApp()
    await user.pointer({ keys: "[MouseRight]", target: await card(2) })
    const menu = screen.getByRole("menu", { name: "Issue 2" })
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Open in side panel", "Open in tab", "Archive", "Move to trash"])

    await user.click(within(menu).getByRole("menuitem", { name: "Open in tab" }))

    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
    expect(selectedTab()).toBe("#2 Second")
    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument()

    await user.pointer({ keys: "[MouseRight]", target: await card(2) })
    await user.click(screen.getByRole("menuitem", { name: "Open in side panel" }))
    expect(await within(panel()).findByLabelText("Title")).toHaveValue("Second")
    expect(selectedTab()).toBe("Board")
  })

  it("opens the panel with Enter on a card and closes it with Escape or its close button", async () => {
    const { user } = renderApp()
    ;(await card(1)).focus()
    await user.keyboard("{Enter}")
    await within(panel()).findByLabelText("Title")

    // The first Escape leaves the field that has the focus; the next one closes the panel.
    await user.click(within(panel()).getByLabelText("Add a tag"))
    await user.keyboard("{Escape}")
    expect(panel()).toBeVisible()
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument()

    await openPanel(user)
    await user.click(within(panel()).getByRole("button", { name: "Close the side panel" }))
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument()
  })

  it("closes tabs with their button, the middle button, and Ctrl+W, which never closes the Board", async () => {
    const { user } = renderApp()
    for (const id of [1, 2]) {
      await user.click(within(await card(id)).getByRole("button", { name: `Open issue ${id} in a tab` }))
      await user.click(screen.getByRole("tab", { name: "Board" }))
    }
    await user.keyboard("{Control>}w{/Control}")
    expect(tabs()).toEqual(["#1 First", "#2 Second"])

    fireEvent(screen.getByRole("tab", { name: "#1 First" }), new MouseEvent("auxclick", { bubbles: true, button: 1 }))
    await waitFor(() => expect(tabs()).toEqual(["#2 Second"]))

    await user.click(screen.getByRole("tab", { name: "#2 Second" }))
    await user.keyboard("{Control>}w{/Control}")
    await waitFor(() => expect(tabs()).toEqual([]))
    expect(selectedTab()).toBe("Board")

    await user.click(within(await card(1)).getByRole("button", { name: "Open issue 1 in a tab" }))
    await user.click(screen.getByRole("button", { name: "Close #1 First" }))
    await waitFor(() => expect(tabs()).toEqual([]))
  })

  it("closes a tab with Ctrl+W that goes to the button of a card which opened the tab", async () => {
    const { user } = renderApp()
    const open = within(await card(2)).getByRole("button", { name: "Open issue 2 in a tab" })
    await user.click(open)
    expect(selectedTab()).toBe("#2 Second")

    // In the app the board is out of sight now, and the button keeps the focus until the window has
    // drawn again: a key pressed before that goes to the button. Here the focus leaves at once, so
    // the key is sent to the button by hand.
    fireEvent.keyDown(open, { key: "w", ctrlKey: true })

    await waitFor(() => expect(tabs()).toEqual([]))
    expect(selectedTab()).toBe("Board")
  })

  it("lets the shortcuts of the window through while the button of a card has the focus (spec 12.10)", async () => {
    const { user } = renderApp()
    const open = within(await card(1)).getByRole("button", { name: "Open issue 1 in a tab" })

    open.focus()
    await user.keyboard("{Control>}f{/Control}")
    expect(screen.getByRole("searchbox", { name: "Quick find" })).toHaveFocus()

    open.focus()
    await user.keyboard("{Control>}n{/Control}")
    expect(await screen.findByRole("dialog", { name: "New issue" })).toBeVisible()
  })

  it("opens the tab with Enter or Space on the button of a card: no drag starts and no panel opens", async () => {
    for (const key of ["{Enter}", " "]) {
      const { user } = renderApp()
      within(await card(2))
        .getByRole("button", { name: "Open issue 2 in a tab" })
        .focus()

      await user.keyboard(key)

      expect(selectedTab()).toBe("#2 Second")
      // A card that is picked up with the keyboard says so.
      expect(document.querySelector('[aria-pressed="true"]')).toBeNull()
      await user.click(screen.getByRole("tab", { name: "Board" }))
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument()
      cleanup()
    }
  })

  it("lets the width of the panel be changed with the keyboard", async () => {
    const { user } = renderApp()
    await openPanel(user)
    const handle = screen.getByRole("separator", { name: "Width of the side panel" })
    const before = Number(handle.getAttribute("aria-valuenow"))
    handle.focus()
    await user.keyboard("{ArrowLeft}")
    expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before + 32)
    await user.keyboard("{ArrowRight}{ArrowRight}")
    expect(Number(handle.getAttribute("aria-valuenow"))).toBe(before - 32)
    expect(panel()).toHaveStyle({ width: `${before - 32}px` })
  })
})

describe("fields of an issue (spec 8.3, 12.5)", () => {
  it("saves the title on Enter and when the focus leaves, with the title the user saw", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    const title = view.getByLabelText("Title")

    await user.clear(title)
    await user.type(title, "Renamed{Enter}")
    await waitFor(() => expect(fake.issues()[0]?.title).toBe("Renamed"))
    expect(fake.applyRequests.at(-1)).toEqual({ id: 1, change: { type: "set-title", value: "Renamed", seen: "First" } })
    expect(await screen.findByRole("button", { name: "Issue 1: Renamed" })).toBeVisible()

    await user.type(title, " again")
    await user.click(view.getByLabelText("Add a tag"))
    await waitFor(() => expect(fake.issues()[0]?.title).toBe("Renamed again"))
  })

  it("puts the saved title back on Escape, and sends nothing when nothing changed", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    const title = view.getByLabelText("Title")

    await user.type(title, " draft")
    await user.keyboard("{Escape}")
    expect(title).toHaveValue("First")
    expect(title).not.toHaveFocus()
    // That Escape was the field's: the panel is still open.
    expect(panel()).toBeVisible()

    await user.click(title)
    await user.keyboard("{Enter}")
    await user.type(title, "x{Backspace}{Enter}")
    expect(fake.applyRequests).toEqual([])
  })

  it("keeps the title one line: a line break that is pasted or dropped in becomes a space, and Enter saves", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    const title = view.getByLabelText("Title")
    // It takes the lines it needs to show a long title whole, and holds one line of text all the same.
    expect(title.tagName).toBe("TEXTAREA")

    await user.clear(title)
    await user.click(title)
    await user.paste("Two\r\n  lines\n\nand a third")
    expect(title).toHaveValue("Two lines and a third")

    await user.keyboard("{Enter}")
    await waitFor(() => expect(fake.issues()[0]?.title).toBe("Two lines and a third"))
    expect(title).toHaveValue("Two lines and a third")
  })

  it("INV-4: keeps a title that could not be saved in the field, next to the reason", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    const title = view.getByLabelText("Title")

    await user.clear(title)
    await user.keyboard("{Enter}")
    expect(await view.findByRole("alert")).toHaveTextContent("A title is one line of 1 to 200 characters.")
    expect(title).toHaveValue("")
    expect(fake.issues()[0]?.title).toBe("First")

    await user.click(view.getByRole("button", { name: "Dismiss message" }))
    expect(view.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("names the fields in one column with the status first, and shows the tags in the box they are added in", async () => {
    const { user } = renderApp()
    const view = await openPanel(user)

    const fields = ["Status", "Priority", "Due date", "Add a tag"].map((name) => view.getByLabelText(name))
    for (const [position, field] of fields.slice(1).entries()) {
      const earlier = fields[position] as HTMLElement
      expect(earlier.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
    }
    // The status is among the fields, and not under the title any more.
    expect(view.getByLabelText("Title").compareDocumentPosition(fields[0] as HTMLElement)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )

    await user.type(view.getByLabelText("Add a tag"), "export{Enter}")
    const tags = await view.findByRole("list", { name: "Tags of this issue" })
    expect(within(tags).getByText("export")).toBeVisible()
    expect(tags.parentElement).toBe(view.getByLabelText("Add a tag").parentElement)
  })

  it("saves status, priority, due date, and tags at once", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)

    await user.selectOptions(view.getByLabelText("Priority"), "urgent")
    await waitFor(() => expect(fake.issues()[0]?.priority).toBe("urgent"))
    await user.selectOptions(view.getByLabelText("Priority"), "")
    await waitFor(() => expect(fake.issues()[0]?.priority).toBeNull())

    fireEvent.change(view.getByLabelText("Due date"), { target: { value: "2026-12-24" } })
    await waitFor(() => expect(fake.issues()[0]?.dueDate).toBe("2026-12-24"))
    fireEvent.change(view.getByLabelText("Due date"), { target: { value: "" } })
    await waitFor(() => expect(fake.issues()[0]?.dueDate).toBeNull())

    await user.type(view.getByLabelText("Add a tag"), "export{Enter}")
    await waitFor(() => expect(fake.issues()[0]?.tags).toEqual(["backend", "export"]))
    expect(view.getByLabelText("Add a tag")).toHaveValue("")
    // A tag that differs from one in use only by case is another tag: allowed, and pointed out (spec 7.6).
    await user.type(view.getByLabelText("Add a tag"), "Backend")
    expect(
      view.getByText('The tag "backend" differs from this one only by case. The two would be two tags.'),
    ).toBeVisible()
    await user.clear(view.getByLabelText("Add a tag"))
    expect(view.queryByText(/differs from this one only by case/)).not.toBeInTheDocument()
    // A comma ends a tag as well; a tag the issue already has is not added twice.
    await user.type(view.getByLabelText("Add a tag"), "urgent,")
    await waitFor(() => expect(fake.issues()[0]?.tags).toEqual(["backend", "export", "urgent"]))
    await user.type(view.getByLabelText("Add a tag"), "export{Enter}")
    expect(view.getByLabelText("Add a tag")).toHaveValue("")
    await user.click(view.getByRole("button", { name: "Remove tag backend" }))
    await waitFor(() => expect(fake.issues()[0]?.tags).toEqual(["export", "urgent"]))
    expect(within(view.getByRole("list", { name: "Tags of this issue" })).getAllByRole("listitem")).toHaveLength(2)

    await user.selectOptions(view.getByRole("combobox", { name: "Status" }), "done")
    await waitFor(() => expect(fake.issues().find((entry) => entry.id === 1)?.status).toBe("done"))
    expect(fake.applyRequests.at(-1)).toEqual({ id: 1, change: { type: "set-status", value: "done", seen: "backlog" } })
  })

  it("offers the tags other issues use, and shows the times of the issue", async () => {
    const { user } = renderApp({
      issues: [
        issue(1, { tags: ["a"], completedAt: "2026-11-05T12:00:00Z" }),
        issue(2, { tags: ["a", "zeta", "beta"] }),
      ],
    })
    const view = await openPanel(user)
    const list = panel().querySelector("datalist")
    expect([...(list?.querySelectorAll("option") ?? [])].map((option) => option.value)).toEqual(["beta", "zeta"])
    expect(view.getByText("Created")).toBeVisible()
    expect(view.getByText("Updated")).toBeVisible()
    expect(view.getByText("Completed")).toBeVisible()
  })

  it("follows the configuration: a field that is off is not shown, a required one cannot be cleared", async () => {
    const { user } = renderApp({
      ...WORKSPACE,
      config: (config) => ({
        ...config,
        fields: {
          priority: { mode: "required", visibility: "card_and_details" },
          due_date: { mode: "off", visibility: "details_only" },
          tags: { mode: "off", visibility: "details_only" },
        },
      }),
    })
    const view = await openPanel(user)
    expect(view.queryByLabelText("Due date")).not.toBeInTheDocument()
    expect(view.queryByLabelText("Add a tag")).not.toBeInTheDocument()
    expect(
      within(view.getByLabelText("Priority")).queryByRole("option", { name: "No priority" }),
    ).not.toBeInTheDocument()
  })

  it("shows the Warnings of an issue, and a priority the configuration does not have", async () => {
    const { user } = renderApp({
      issues: [
        issue(1, {
          priority: "blocker",
          warnings: [
            { code: "priority-unknown", field: "priority", message: 'The priority "blocker" is not configured.' },
          ],
        }),
      ],
    })
    const view = await openPanel(user)
    expect(view.getByRole("list", { name: "Warnings" })).toHaveTextContent('The priority "blocker" is not configured.')
    expect(view.getByLabelText("Priority")).toHaveValue("blocker")
    expect(view.getByRole("option", { name: "blocker (not in the configuration)" })).toBeVisible()
  })

  it("INV-1: says so when a field was changed elsewhere in the meantime, and shows the current value", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    fake.failNext("applyChange", {
      code: "ISSUE_CONFLICT",
      message: 'The field "priority" of issue 1 was changed in the meantime. Nothing was saved.',
      details: {
        current: {
          ...issue(1, { title: "First", priority: "high" }),
          description: { text: "x", hash: fakeHash("x") },
          updates: [],
          archivedAt: null,
          unarchivedAt: null,
          trashedAt: null,
          restoredAt: null,
        },
      },
    })
    await user.selectOptions(view.getByLabelText("Priority"), "urgent")

    expect(await view.findByRole("alert")).toHaveTextContent("was changed in the meantime")
    expect(view.getByLabelText("Priority")).toHaveValue("high")
  })

  it("reveals the file and copies its path through the main process, and shows a failure", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)

    await user.click(view.getByRole("button", { name: "More actions" }))
    await user.click(screen.getByRole("menuitem", { name: "Reveal in file manager" }))
    await user.click(view.getByRole("button", { name: "More actions" }))
    await user.click(screen.getByRole("menuitem", { name: "Copy file path" }))
    await waitFor(() => expect(fake.copyPathRequests).toEqual([1]))
    expect(fake.revealRequests).toEqual([1])
    expect(view.queryByRole("alert")).not.toBeInTheDocument()

    fake.failNext("reveal", { code: "INTERNAL_ERROR", message: "The file manager could not be opened." })
    await user.click(view.getByRole("button", { name: "More actions" }))
    await user.click(screen.getByRole("menuitem", { name: "Reveal in file manager" }))
    expect(await view.findByRole("alert")).toHaveTextContent("The file manager could not be opened.")
  })
})

describe("description (spec 12.5, 12.6, 8.3)", () => {
  it("edits in Write mode, marks unsaved text, saves explicitly, and returns to Preview", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    expect(view.queryByRole("button", { name: "Save" })).not.toBeInTheDocument()

    await user.click(view.getByRole("radio", { name: "Write" }))
    expect(editorText(panel())).toBe("The saved text of **one**.")
    expect(view.queryByText("Unsaved changes")).not.toBeInTheDocument()
    typeInEditor("\n\nA second paragraph.", panel())
    expect(view.getByText("Unsaved changes")).toBeVisible()
    expect(
      within(screen.getByRole("tab", { name: /^Board/ })).getByRole("img", { name: "unsaved changes" }),
    ).toBeVisible()
    expect(fake.applyRequests).toEqual([])

    // Preview shows the unsaved text without saving it.
    await user.click(view.getByRole("radio", { name: "Preview" }))
    expect(view.getByText("A second paragraph.")).toBeVisible()
    expect(view.getByRole("button", { name: "Save" })).toBeVisible()
    expect(fake.description(1)).toBe("The saved text of **one**.")

    await user.click(view.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(fake.description(1)).toBe("The saved text of **one**.\n\nA second paragraph."))
    await waitFor(() => expect(view.queryByRole("button", { name: "Save" })).not.toBeInTheDocument())
    expect(view.getByRole("radio", { name: "Preview" })).toBeChecked()
    expect(screen.queryByRole("img", { name: "unsaved changes" })).not.toBeInTheDocument()
  })

  it("saves with Ctrl+S and with Ctrl+Enter, wherever the focus is in the view (spec 12.10)", async () => {
    const { fake, user } = renderApp()
    const view = await startDraft(user, " One.")
    await user.click(view.getByLabelText("Add a tag"))
    await user.keyboard("{Control>}s{/Control}")
    await waitFor(() => expect(fake.description(1)).toBe("The saved text of **one**. One."))

    await user.click(view.getByRole("radio", { name: "Write" }))
    typeInEditor(" Two.", panel())
    await user.keyboard("{Control>}{Enter}{/Control}")
    await waitFor(() => expect(fake.description(1)).toBe("The saved text of **one**. One. Two."))
  })

  it("asks before Cancel throws text away; without changes it leaves Write mode at once", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    await user.click(view.getByRole("radio", { name: "Write" }))
    await user.click(view.getByRole("button", { name: "Cancel" }))
    expect(view.getByRole("radio", { name: "Preview" })).toBeChecked()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.click(view.getByRole("radio", { name: "Write" }))
    typeInEditor(" Unsaved.", panel())
    await user.click(view.getByRole("button", { name: "Cancel" }))
    await user.click(within(await question("Discard changes")).getByRole("button", { name: "Keep editing" }))
    expect(editorText(panel())).toBe("The saved text of **one**. Unsaved.")

    await user.click(view.getByRole("button", { name: "Cancel" }))
    await user.click(within(await question("Discard changes")).getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(view.getByRole("radio", { name: "Preview" })).toBeChecked())
    expect(fake.applyRequests).toEqual([])
    expect(view.queryByText("Unsaved.")).not.toBeInTheDocument()
  })

  it("INV-4: keeps the text in the editor and shows the reason when a save fails", async () => {
    const { fake, user } = renderApp()
    const view = await startDraft(user)
    fake.failNext("applyChange", { code: "DISK_FULL", message: "There is no space left on the disk." })
    await user.click(view.getByRole("button", { name: "Save" }))

    expect(await view.findByRole("alert")).toHaveTextContent("There is no space left on the disk.")
    expect(editorText(panel())).toBe("The saved text of **one**. And unsaved text.")
    expect(view.getByText("Unsaved changes")).toBeVisible()
  })

  it("shows the same draft in the panel and in the tab of an issue, and marks the tab", async () => {
    const { user } = renderApp()
    const view = await startDraft(user, " Typed in the panel.")
    await user.click(view.getByRole("button", { name: "Open in a tab" }))

    const tab = screen.getByRole("tab", { name: /^#1 First/ })
    expect(within(tab).getByRole("img", { name: "unsaved changes" })).toBeVisible()
    const article = await screen.findByRole("article", { name: "Issue 1" })
    // The draft is there, so the tab opens in Write mode.
    expect(within(article).getByRole("radio", { name: "Write" })).toBeChecked()
    expect(editorText(article)).toBe("The saved text of **one**. Typed in the panel.")
    typeInEditor(" Typed in the tab.", article)

    await user.click(screen.getByRole("tab", { name: /^Board/ }))
    expect(editorText(panel())).toBe("The saved text of **one**. Typed in the panel. Typed in the tab.")
  })

  it("hands a clicked link to the main process and never follows it itself (spec 14.6)", async () => {
    const { fake, user } = renderApp({
      issues: [issue(1)],
      descriptions: { 1: "[Docs](https://example.com/docs) and [plain](http://example.com/)" },
    })
    const view = await openPanel(user)
    await user.click(view.getByRole("link", { name: "Docs" }))
    await user.click(view.getByRole("link", { name: "plain" }))
    await waitFor(() => expect(fake.linkRequests).toEqual(["https://example.com/docs", "http://example.com/"]))
    expect(view.queryByRole("alert")).not.toBeInTheDocument()

    fake.failNext("openExternalLink", { code: "INTERNAL_ERROR", message: "The system could not open the link." })
    await user.click(view.getByRole("link", { name: "Docs" }))
    expect(await view.findByRole("alert")).toHaveTextContent("The system could not open the link.")
  })
})

describe("changes by other programs in an open view (spec 11.5)", () => {
  it("scenario A: shows an external edit of the description and saves a field next to it", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    act(() => fake.changeIssue(1, { description: "Rewritten in another editor." }))
    expect(await view.findByText("Rewritten in another editor.")).toBeVisible()

    await user.selectOptions(view.getByLabelText("Priority"), "urgent")
    await waitFor(() => expect(fake.issues()[0]?.priority).toBe("urgent"))
    expect(fake.description(1)).toBe("Rewritten in another editor.")
  })

  it("scenario B: blocks saving a draft whose description changed, and shows both versions side by side", async () => {
    const { fake, user } = renderApp()
    const view = await startDraft(user, " Mine.")
    act(() => fake.changeIssue(1, { description: "Theirs." }))

    const notice = await view.findByRole("alert")
    expect(notice).toHaveTextContent("changed outside napkid")
    expect(view.getByRole("button", { name: "Save" })).toBeDisabled()
    expect(fake.description(1)).toBe("Theirs.")

    await user.click(within(notice).getByRole("button", { name: "Compare versions" }))
    expect(view.getByLabelText("Current version of the description")).toHaveValue("Theirs.")
    expect(editorText(panel())).toBe("The saved text of **one**. Mine.")
    await user.click(within(notice).getByRole("button", { name: "Hide comparison" }))
    expect(view.queryByLabelText("Current version of the description")).not.toBeInTheDocument()
    expect(view.getByRole("button", { name: "Save" })).toBeDisabled()

    // With both in view the user may keep their own: that is a decision, not an overwrite (INV-1).
    await user.click(within(notice).getByRole("button", { name: "Compare versions" }))
    replaceEditorText("Mine, with what I took from theirs.", panel())
    await user.click(view.getByRole("button", { name: "Save my version" }))
    await waitFor(() => expect(fake.description(1)).toBe("Mine, with what I took from theirs."))
    await waitFor(() => expect(view.getByRole("radio", { name: "Preview" })).toBeChecked())
    expect(view.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("scenario B: reloads the current text on request and keeps the user's own text at hand", async () => {
    const { fake, user } = renderApp()
    const view = await startDraft(user, " Mine.")
    act(() => fake.changeIssue(1, { description: "Theirs." }))

    await user.click(await view.findByRole("button", { name: "Reload current text" }))
    expect(editorText(panel())).toBe("Theirs.")
    expect(view.getByLabelText("Your earlier text")).toHaveValue("The saved text of **one**. Mine.")
    expect(view.queryByRole("alert")).not.toBeInTheDocument()
    expect(view.queryByText("Unsaved changes")).not.toBeInTheDocument()
    expect(fake.description(1)).toBe("Theirs.")

    await user.click(view.getByRole("button", { name: "Dismiss" }))
    expect(view.queryByLabelText("Your earlier text")).not.toBeInTheDocument()
  })

  it("shows that the file is gone, keeps what was on screen, and keeps unsaved text as a draft", async () => {
    const { fake, user } = renderApp()
    const view = await startDraft(user, " Unsaved.")
    act(() => fake.removeIssue(1))

    const notice = await view.findByRole("alert")
    expect(notice).toHaveTextContent("The file of issue #1 is gone")
    expect(notice).toHaveTextContent("Your unsaved text is kept as a draft")
    expect(view.getByLabelText("Title")).toBeDisabled()
    expect(view.getByRole("button", { name: "Save" })).toBeDisabled()
    expect(editorText(panel())).toBe("The saved text of **one**. Unsaved.")
    await waitFor(() =>
      expect(fake.drafts()).toMatchObject([{ issueId: 1, text: "The saved text of **one**. Unsaved." }]),
    )
  })

  it("turns the view read-only when the file becomes a Problem, and editable again when it is fixed", async () => {
    const { fake, user } = renderApp()
    const view = await openPanel(user)
    act(() => fake.breakIssue(1, "The frontmatter is not valid YAML."))

    const notice = await view.findByRole("alert")
    expect(notice).toHaveTextContent("The frontmatter is not valid YAML.")
    expect(notice).toHaveTextContent("read-only until the file is fixed")
    expect(view.getByLabelText("Title")).toBeDisabled()
    expect(view.getByRole("combobox", { name: "Status" })).toBeDisabled()
    expect(view.getByLabelText("Priority")).toBeDisabled()
    expect(view.getByRole("radio", { name: "Write" })).toBeDisabled()
    expect(view.getByText("one")).toBeVisible()

    act(() => fake.repairIssue(1))
    await waitFor(() => expect(view.getByLabelText("Title")).toBeEnabled())
    expect(view.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("keeps the tab of an issue whose file is gone, with a notice in place of the issue", async () => {
    const { fake, user } = renderApp()
    await user.click(within(await card(2)).getByRole("button", { name: "Open issue 2 in a tab" }))
    await screen.findByRole("article", { name: "Issue 2" })
    act(() => fake.removeIssue(2))
    expect(await screen.findByRole("alert")).toHaveTextContent("The file of issue #2 is gone")
    // The title the tab last knew stays on it.
    expect(tabs()).toEqual(["#2 Second"])
  })
})

describe("unsaved content (spec 12.9)", () => {
  it("asks Save, Discard, or Cancel before a tab with unsaved text is closed, and Cancel changes nothing", async () => {
    const { fake, user } = renderApp()
    const view = await startDraft(user)
    await user.click(view.getByRole("button", { name: "Open in a tab" }))

    await user.click(screen.getByRole("button", { name: /^Close #1 First/ }))
    const dialog = await question()
    expect(dialog).toHaveTextContent("The description of issue #1 has changes that are not saved.")
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Cancel", "Discard", "Save"])
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(tabs()).toHaveLength(1)
    expect(editorText(screen.getByRole("article", { name: "Issue 1" }))).toContain("And unsaved text.")

    await user.click(screen.getByRole("button", { name: /^Close #1 First/ }))
    await user.click(within(await question()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(tabs()).toEqual([]))
    expect(fake.description(1)).toBe("The saved text of **one**. And unsaved text.")
  })

  it("does not close the panel on Escape while its text is unsaved, and asks when its close button is used", async () => {
    const { fake, user } = renderApp()
    const view = await startDraft(user)
    await user.click(view.getByRole("heading", { name: "Description" }))
    await user.keyboard("{Escape}")
    expect(panel()).toBeVisible()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.click(view.getByRole("button", { name: "Close the side panel" }))
    await user.click(within(await question()).getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument())
    expect(fake.description(1)).toBe("The saved text of **one**.")
  })

  it("keeps unsaved text reachable in a tab when another issue is opened in the panel", async () => {
    const { user } = renderApp()
    await startDraft(user)
    await user.click(await card(2))

    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("Second"))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    const tab = screen.getByRole("tab", { name: /^#1 First/ })
    expect(within(tab).getByRole("img", { name: "unsaved changes" })).toBeVisible()
    await user.click(tab)
    expect(editorText(screen.getByRole("article", { name: "Issue 1" }))).toContain("And unsaved text.")
  })

  it("holds the window open while something is unsaved, and answers a close request with the user's choice", async () => {
    const { fake, user } = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    expect(fake.closeGuardArmed()).toBe(false)
    await startDraft(user)
    await waitFor(() => expect(fake.closeGuardArmed()).toBe(true))

    act(() => fake.emitCloseRequested())
    await user.click(within(await question()).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(fake.closeAnswers).toEqual([false]))
    expect(editorText(panel())).toContain("And unsaved text.")

    act(() => fake.emitCloseRequested())
    await user.click(within(await question()).getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(fake.closeAnswers).toEqual([false, true]))
    await waitFor(() => expect(fake.closeGuardArmed()).toBe(false))
    expect(fake.description(1)).toBe("The saved text of **one**.")
  })

  it("asks before the workspace is closed or another one is opened, from the toolbar and from the menu", async () => {
    const { fake, user } = renderApp()
    await startDraft(user)

    await user.click(screen.getByRole("button", { name: "Close workspace" }))
    await user.click(within(await question()).getByRole("button", { name: "Cancel" }))
    act(() => fake.emitCommand("close-workspace"))
    await user.click(within(await question()).getByRole("button", { name: "Cancel" }))
    act(() => fake.emitOpenRecent("key-other"))
    await user.click(within(await question()).getByRole("button", { name: "Cancel" }))
    fake.chooseNext({ token: "other", folder: "other", workspace: true, empty: false, issueCandidates: 0 })
    act(() => fake.emitCommand("open-workspace"))
    await user.click(within(await question()).getByRole("button", { name: "Cancel" }))
    act(() => fake.emitCommand("new-workspace"))
    await user.click(within(await question()).getByRole("button", { name: "Cancel" }))

    expect(fake.calls.filter((call) => ["close", "open", "create", "chooseFolder"].includes(call))).toEqual([])
    expect(editorText(panel())).toContain("And unsaved text.")

    act(() => fake.emitOpenRecent("key-other"))
    await user.click(within(await question()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(fake.openRequests).toEqual([{ recentKey: "key-other" }]))
    expect(fake.applyRequests).toHaveLength(1)
    // The new workspace starts without the tabs and drafts of the old one.
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument())
    expect(screen.queryByRole("img", { name: "unsaved changes" })).not.toBeInTheDocument()
  })
})

describe("recovered drafts (spec 10.7, scenario G)", () => {
  type DescriptionDraftFile = Extract<EmergencyDraft, { type: "description" }>
  const draft = (overrides: Partial<DescriptionDraftFile> = {}): DescriptionDraftFile => ({
    issueId: 1,
    type: "description",
    baseHash: fakeHash("The saved text of **one**."),
    savedAt: "2026-11-12T09:00:00Z",
    text: "Typed before the crash.",
    ...overrides,
  })

  it("offers a draft that was found on disk, with Recover and Discard, and changes nothing by itself", async () => {
    const { fake } = renderApp({ ...WORKSPACE, drafts: [draft()] })
    const region = await screen.findByRole("region", { name: "Recovered drafts" })
    expect(region).toHaveTextContent("#1 First")
    expect(within(region).getByRole("button", { name: "Recover" })).toBeVisible()
    expect(within(region).getByRole("button", { name: "Discard" })).toBeVisible()
    expect(fake.description(1)).toBe("The saved text of **one**.")
    expect(fake.applyRequests).toEqual([])
  })

  it("puts a recovered draft into the editor; the file changes only when the user saves", async () => {
    const { fake, user } = renderApp({ ...WORKSPACE, drafts: [draft()] })
    const region = await screen.findByRole("region", { name: "Recovered drafts" })
    await user.click(within(region).getByRole("button", { name: "Recover" }))

    await waitFor(() => expect(editorText(panel())).toBe("Typed before the crash."))
    expect(screen.queryByRole("region", { name: "Recovered drafts" })).not.toBeInTheDocument()
    expect(within(panel()).getByText("Unsaved changes")).toBeVisible()
    expect(fake.description(1)).toBe("The saved text of **one**.")

    await user.click(within(panel()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(fake.description(1)).toBe("Typed before the crash."))
    expect(fake.drafts()).toEqual([])
  })

  it("shows a recovered draft together with the current text when the description changed since", async () => {
    const { fake, user } = renderApp({ ...WORKSPACE, drafts: [draft({ baseHash: fakeHash("An older text.") })] })
    await user.click(await screen.findByRole("button", { name: "Recover" }))

    expect(await within(panel()).findByRole("alert")).toHaveTextContent("changed outside napkid")
    expect(within(panel()).getByRole("button", { name: "Save" })).toBeDisabled()
    await user.click(within(panel()).getByRole("button", { name: "Compare versions" }))
    expect(within(panel()).getByLabelText("Current version of the description")).toHaveValue(
      "The saved text of **one**.",
    )
    expect(editorText(panel())).toBe("Typed before the crash.")
    expect(fake.description(1)).toBe("The saved text of **one**.")
  })

  it("discards a draft only after a second yes, and shows why when it cannot be removed", async () => {
    const { fake, user } = renderApp({ ...WORKSPACE, drafts: [draft(), draft({ issueId: 2, text: "Second draft." })] })
    const region = await screen.findByRole("region", { name: "Recovered drafts" })
    const first = within(within(region).getAllByRole("listitem")[0] as HTMLElement)

    await user.click(first.getByRole("button", { name: "Discard" }))
    await user.click(within(await question("Discard recovered text")).getByRole("button", { name: "Keep it" }))
    expect(fake.drafts()).toHaveLength(2)

    fake.failNext("discardDraft", { code: "FILE_BUSY", message: "Another program is using the file." })
    await user.click(first.getByRole("button", { name: "Discard" }))
    await user.click(within(await question("Discard recovered text")).getByRole("button", { name: "Discard" }))
    expect(await within(region).findByRole("alert")).toHaveTextContent("Another program is using the file.")
    expect(fake.drafts()).toHaveLength(2)

    await user.click(first.getByRole("button", { name: "Discard" }))
    await user.click(within(await question("Discard recovered text")).getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(fake.drafts().map((entry) => entry.issueId)).toEqual([2]))
    expect(within(region).getAllByRole("listitem")).toHaveLength(1)
    expect(fake.description(1)).toBe("The saved text of **one**.")
  })

  it("lets the text of a draft be read when its issue is gone, since it cannot be put back into it", async () => {
    const { user } = renderApp({
      ...WORKSPACE,
      drafts: [draft({ issueId: 9, text: "For an issue that was deleted." })],
    })
    const region = await screen.findByRole("region", { name: "Recovered drafts" })
    expect(region).toHaveTextContent("#9 (this issue is not on the board any more)")

    await user.click(within(region).getByRole("button", { name: "Recover" }))
    expect(await within(region).findByRole("alert")).toHaveTextContent("Issue #9 cannot be edited right now")
    expect(within(region).getByLabelText("Recovered text of issue 9")).toHaveValue("For an issue that was deleted.")
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument()

    await user.click(within(region).getByRole("button", { name: "Hide text" }))
    expect(within(region).queryByLabelText("Recovered text of issue 9")).not.toBeInTheDocument()
    await user.click(within(region).getByRole("button", { name: "Show text" }))
    expect(within(region).getByLabelText("Recovered text of issue 9")).toBeVisible()
  })
})
