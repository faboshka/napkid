import { EMPTY_REGION_HASH, type EmergencyDraft } from "@napkid/contracts"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { editorText, editorView, pressInEditor, replaceEditorText, typeInEditor } from "@/test/editor"
import { createFakeApi, type FakeWorkspace, fakeHash, issue, update } from "@/test/fake-api"

const FIRST = update("u-a", "The **first** update.")
const SECOND = update("u-b", "The second update.", { at: "2026-11-03T10:00:00Z", editedAt: "2026-11-04T10:00:00Z" })

const WORKSPACE: FakeWorkspace = {
  issues: [issue(1, { title: "First" }), issue(2, { title: "Second" })],
  descriptions: { 1: "The description." },
  updates: { 1: [FIRST, SECOND] },
}

function renderApp(workspace: FakeWorkspace = WORKSPACE) {
  const fake = createFakeApi({ workspace })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

const panel = () => screen.getByRole("complementary", { name: "Issue panel" })
const section = () => within(panel()).getByRole("region", { name: "Updates" })
const items = () =>
  within(within(section()).getByRole("list", { name: "Updates, oldest first" })).getAllByRole("listitem")
const item = (position: number) => items()[position] as HTMLElement
const question = (name: string) => screen.findByRole("dialog", { name })

/** Opens an issue in the side panel and waits for its updates to be on screen. */
async function openPanel(user: ReturnType<typeof userEvent.setup>, id = 1) {
  await user.click(await screen.findByRole("button", { name: new RegExp(`^Issue ${id}:`) }))
  await within(panel()).findByRole("region", { name: "Updates" })
}

/** Starts editing the first update and replaces its text. */
async function editFirst(user: ReturnType<typeof userEvent.setup>, text = "Mine.") {
  await openPanel(user)
  await user.click(within(item(0)).getByRole("button", { name: "Edit" }))
  replaceEditorText(text, item(0))
}

describe("updates of an issue (spec 8.5, 12.5)", () => {
  it("lists the updates oldest first, rendered, with their time and whether they were edited", async () => {
    const { user } = renderApp()
    await openPanel(user)

    expect(items()).toHaveLength(2)
    expect(within(item(0)).getByText("first").tagName).toBe("STRONG")
    expect(item(0).querySelector("time")).toHaveAttribute("datetime", "2026-11-02T10:00:00Z")
    expect(item(0)).not.toHaveTextContent("(edited)")
    expect(item(1)).toHaveTextContent("The second update.")
    expect(item(1)).toHaveTextContent("(edited)")
    // Nothing is in an editor until the user asks for one.
    expect(section().querySelector('[data-slot="markdown-editor"]')).toBeNull()
  })

  it("says so when an issue has no updates", async () => {
    const { user } = renderApp()
    await openPanel(user, 2)

    expect(within(section()).getByText("No updates yet.")).toBeVisible()
    expect(within(section()).queryByRole("list")).not.toBeInTheDocument()
  })

  it("adds an update from an editor at the end of the list, saved explicitly", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)

    await user.click(within(section()).getByRole("button", { name: "Add an update" }))
    expect(editorView(section()).contentDOM).toHaveAttribute("aria-label", "New update")
    expect(within(section()).queryByRole("button", { name: "Add an update" })).not.toBeInTheDocument()
    typeInEditor("A _third_ one.", section())
    expect(within(section()).getByText("Unsaved changes")).toBeVisible()
    expect(fake.applyRequests).toEqual([])

    await user.click(within(section()).getByRole("button", { name: "Add update" }))

    await waitFor(() => expect(items()).toHaveLength(3))
    expect(fake.applyRequests.at(-1)?.change).toEqual({ type: "add-update", text: "A _third_ one." })
    expect(within(item(2)).getByText("third").tagName).toBe("EM")
    expect(section().querySelector('[data-slot="markdown-editor"]')).toBeNull()
    expect(within(section()).getByRole("button", { name: "Add an update" })).toBeVisible()
  })

  it("shows the preview of an update that is being written", async () => {
    const { user } = renderApp()
    await openPanel(user, 2)
    await user.click(within(section()).getByRole("button", { name: "Add an update" }))
    typeInEditor("Some **bold** text.", section())

    await user.click(within(section()).getByRole("radio", { name: "Preview" }))

    expect(within(section()).getByText("bold").tagName).toBe("STRONG")
    await user.click(within(section()).getByRole("radio", { name: "Write" }))
    expect(editorText(section())).toBe("Some **bold** text.")
  })

  it("edits an update in place, against the text the user saw, and marks it as edited", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)

    await user.click(within(item(0)).getByRole("button", { name: "Edit" }))
    expect(editorView(item(0)).contentDOM).toHaveAttribute("aria-label", "Update")
    expect(editorText(item(0))).toBe("The **first** update.")
    replaceEditorText("Reworded.", item(0))
    await user.click(within(item(0)).getByRole("button", { name: "Save" }))

    await waitFor(() => expect(item(0)).toHaveTextContent("Reworded."))
    expect(fake.applyRequests.at(-1)?.change).toEqual({
      type: "edit-update",
      updateId: "u-a",
      text: "Reworded.",
      seenHash: FIRST.hash,
    })
    expect(item(0)).toHaveTextContent("(edited)")
    expect(item(0).querySelector('[data-slot="markdown-editor"]')).toBeNull()
    expect(items()).toHaveLength(2)
  })

  it("saves the update that is being edited with Ctrl+S in its editor (spec 12.10)", async () => {
    const { fake, user } = renderApp()
    await editFirst(user, "Reworded.")

    pressInEditor("s", { ctrl: true }, item(0))

    await waitFor(() => expect(fake.updates(1)[0]?.text).toBe("Reworded."))
    expect(fake.applyRequests).toHaveLength(1)
  })

  it("asks before Cancel throws the text of an update away", async () => {
    const { fake, user } = renderApp()
    await editFirst(user)

    await user.click(within(item(0)).getByRole("button", { name: "Cancel" }))
    const dialog = await question("Discard changes")
    expect(dialog).toHaveTextContent("The text of this update of issue #1 is not saved. Discard it?")
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }))
    expect(editorText(item(0))).toBe("Mine.")

    await user.click(within(item(0)).getByRole("button", { name: "Cancel" }))
    await user.click(within(await question("Discard changes")).getByRole("button", { name: "Discard" }))

    await waitFor(() => expect(item(0).querySelector('[data-slot="markdown-editor"]')).toBeNull())
    expect(item(0)).toHaveTextContent("The first update.")
    expect(fake.applyRequests).toEqual([])
  })

  it("deletes an update only after a yes, leaves a note in its place, and restores it", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)

    await user.click(within(item(0)).getByRole("button", { name: "Delete" }))
    const dialog = await question("Delete update")
    expect(dialog).toHaveTextContent("Its text stays in the history of the issue")
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(fake.applyRequests).toEqual([])

    await user.click(within(item(0)).getByRole("button", { name: "Delete" }))
    await user.click(within(await question("Delete update")).getByRole("button", { name: "Delete" }))

    await waitFor(() => expect(item(0)).toHaveTextContent("This update was deleted."))
    expect(item(0)).toHaveTextContent("(deleted)")
    expect(item(0)).not.toHaveTextContent("first")
    expect(within(item(0)).queryByRole("button", { name: "Edit" })).not.toBeInTheDocument()
    expect(items()).toHaveLength(2)
    expect(fake.applyRequests.at(-1)?.change).toMatchObject({ type: "delete-update", updateId: "u-a" })

    await user.click(within(item(0)).getByRole("button", { name: "Restore" }))

    await waitFor(() => expect(within(item(0)).getByText("first").tagName).toBe("STRONG"))
    expect(fake.applyRequests.at(-1)?.change).toMatchObject({ type: "restore-update", updateId: "u-a" })
    expect(item(0)).not.toHaveTextContent("(deleted)")
  })

  it("INV-4: keeps the text of an update in its editor and shows the reason when it cannot be saved", async () => {
    const { fake, user } = renderApp()
    await editFirst(user)
    fake.failNext("applyChange", { code: "PERMISSION_DENIED", message: "The file cannot be written." })

    await user.click(within(item(0)).getByRole("button", { name: "Save" }))

    expect(await within(panel()).findByText("The file cannot be written.")).toBeVisible()
    expect(editorText(item(0))).toBe("Mine.")
    expect(fake.updates(1)[0]?.text).toBe("The **first** update.")
  })

  it("turns read-only with the issue: no update can be added, edited, deleted, or restored", async () => {
    const deleted = update("u-c", "*This update was deleted.*", { deletedAt: "2026-11-05T10:00:00Z" })
    const { fake, user } = renderApp({ ...WORKSPACE, updates: { 1: [FIRST, deleted] } })
    await openPanel(user)

    fake.breakIssue(1, "The front matter is not valid.")

    await waitFor(() => expect(within(item(0)).getByRole("button", { name: "Edit" })).toBeDisabled())
    expect(within(item(0)).getByRole("button", { name: "Delete" })).toBeDisabled()
    expect(within(item(1)).getByRole("button", { name: "Restore" })).toBeDisabled()
    expect(within(section()).getByRole("button", { name: "Add an update" })).toBeDisabled()
  })
})

describe("changes by other programs to an update that is being edited (spec 11.5)", () => {
  it("scenario B: blocks saving, shows both versions side by side, and saves the one the user chooses", async () => {
    const { fake, user } = renderApp()
    await editFirst(user)

    fake.changeIssue(1, { updates: [update("u-a", "Theirs."), SECOND] })

    expect(await within(item(0)).findByRole("alert")).toHaveTextContent(
      "The update was changed outside napkid while you were editing it.",
    )
    expect(within(item(0)).getByRole("button", { name: "Save" })).toBeDisabled()
    await user.click(within(item(0)).getByRole("button", { name: "Compare versions" }))
    expect(within(item(0)).getByLabelText("Current version of the update")).toHaveValue("Theirs.")
    expect(editorView(item(0)).contentDOM).toHaveAttribute("aria-label", "Your version of the update")
    expect(fake.applyRequests).toEqual([])

    await user.click(within(item(0)).getByRole("button", { name: "Save my version" }))

    await waitFor(() => expect(fake.updates(1)[0]?.text).toBe("Mine."))
    expect(fake.applyRequests.at(-1)?.change).toMatchObject({ seenHash: fakeHash("Theirs.") })
  })

  it("scenario B: reloads the current text of the update on request and keeps the user's own at hand", async () => {
    const { fake, user } = renderApp()
    await editFirst(user)
    fake.changeIssue(1, { updates: [update("u-a", "Theirs."), SECOND] })

    await user.click(await within(item(0)).findByRole("button", { name: "Reload current text" }))

    expect(editorText(item(0))).toBe("Theirs.")
    expect(within(item(0)).getByLabelText("Your earlier text")).toHaveValue("Mine.")
    await user.click(within(item(0)).getByRole("button", { name: "Dismiss" }))
    expect(within(item(0)).queryByLabelText("Your earlier text")).not.toBeInTheDocument()
    expect(fake.applyRequests).toEqual([])
  })

  it("INV-1: keeps unsaved text on screen when its update was removed from the file, until the user discards it", async () => {
    const { fake, user } = renderApp()
    await editFirst(user)

    fake.changeIssue(1, { updates: [SECOND] })

    const kept = await within(section()).findByLabelText("Your text for the removed update")
    expect(kept).toHaveValue("Mine.")
    expect(items()).toHaveLength(1)
    expect(within(section()).getByRole("alert")).toHaveTextContent("another program removed it")

    await user.click(within(within(section()).getByRole("alert")).getByRole("button", { name: "Discard" }))
    await user.click(within(await question("Discard text")).getByRole("button", { name: "Keep it" }))
    expect(within(section()).getByLabelText("Your text for the removed update")).toHaveValue("Mine.")

    await user.click(within(within(section()).getByRole("alert")).getByRole("button", { name: "Discard" }))
    await user.click(within(await question("Discard text")).getByRole("button", { name: "Discard" }))

    await waitFor(() => expect(within(section()).queryByRole("alert")).not.toBeInTheDocument())
    expect(fake.applyRequests).toEqual([])
  })
})

describe("unsaved updates (spec 12.9)", () => {
  it("asks about unsaved text of an update before its view is closed, and Save saves it", async () => {
    const { fake, user } = renderApp()
    await editFirst(user)

    await user.click(within(panel()).getByRole("button", { name: "Close the side panel" }))
    const dialog = await question("Unsaved changes")
    expect(dialog).toHaveTextContent("Issue #1 has text that is not saved.")
    await user.click(within(dialog).getByRole("button", { name: "Save" }))

    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument())
    expect(fake.updates(1)[0]?.text).toBe("Mine.")
  })
})

describe("recovered drafts of updates (spec 10.7, scenario G)", () => {
  const draft = (updateId: string | null, baseHash: string): EmergencyDraft => ({
    issueId: 1,
    type: "update",
    updateId,
    baseHash,
    savedAt: "2026-11-12T09:00:00Z",
    text: "Typed before the crash.",
  })

  it("names what each draft was, and puts a recovered one back into the editor of its update", async () => {
    const { fake, user } = renderApp({
      ...WORKSPACE,
      drafts: [draft("u-a", FIRST.hash), draft(null, EMPTY_REGION_HASH)],
    })
    const region = await screen.findByRole("region", { name: "Recovered drafts" })
    const rows = within(region).getAllByRole("listitem")
    expect(rows.map((row) => row.querySelector("span")?.textContent)).toEqual([
      "#1 First - update",
      "#1 First - new update",
    ])

    await user.click(within(rows[0] as HTMLElement).getByRole("button", { name: "Recover" }))
    await waitFor(() => expect(editorText(item(0))).toBe("Typed before the crash."))
    expect(fake.applyRequests).toEqual([])

    await user.click(
      within(screen.getByRole("region", { name: "Recovered drafts" })).getByRole("button", { name: "Recover" }),
    )
    await waitFor(() => expect(section().querySelectorAll('[data-slot="markdown-editor"]')).toHaveLength(2))
    expect(screen.queryByRole("region", { name: "Recovered drafts" })).not.toBeInTheDocument()
    expect(fake.updates(1).map((entry) => entry.text)).toEqual(["The **first** update.", "The second update."])
  })

  it("lets the text be read when its update is gone, and says that it cannot be put back", async () => {
    const { user } = renderApp({ ...WORKSPACE, drafts: [draft("u-gone", FIRST.hash)] })
    const region = await screen.findByRole("region", { name: "Recovered drafts" })

    await user.click(within(region).getByRole("button", { name: "Recover" }))

    expect(await within(region).findByRole("alert")).toHaveTextContent(
      "The update of issue #1 cannot be edited right now, so the text cannot be put back into it.",
    )
    expect(within(region).getByLabelText("Recovered text of issue 1")).toHaveValue("Typed before the crash.")
    expect(within(region).getByRole("button", { name: "Discard" })).toBeVisible()
  })
})
