import { describe, expect, it } from "vitest"
import { createIssueStore, isDirty } from "@/stores/issue-store"
import { createPromptStore } from "@/stores/prompt-store"
import { createUiStore } from "@/stores/ui-store"
import { createWorkspaceStore } from "@/stores/workspace-store"
import { createFakeApi, fakeHash, issue } from "@/test/fake-api"
import { createNavigation } from "./navigation"

async function setup() {
  const fake = createFakeApi({
    workspace: {
      issues: [issue(1), issue(2), issue(3)],
      descriptions: { 1: "One.", 2: "Two.", 3: "Three." },
    },
  })
  const ui = createUiStore()
  const issues = createIssueStore(fake.api)
  const workspace = createWorkspaceStore(fake.api)
  const prompts = createPromptStore()
  const navigation = createNavigation({ ui, issues, workspace, prompts })
  await workspace.getState().load()
  /** Opens an issue and types into its description. */
  async function edit(id: number, text: string) {
    await issues.getState().open(id)
    issues.getState().startEditing(id)
    issues.getState().setDraftText(id, text)
  }
  /** Answers the question that is on screen, once it is there. */
  async function answer(id: string) {
    await expect.poll(() => prompts.getState().current).not.toBeNull()
    const asked = prompts.getState().current
    prompts.getState().answer(id)
    return asked
  }
  const loaded = (id: number) => expect.poll(() => issues.getState().entries[id]?.detail ?? null).not.toBeNull()
  return { fake, ui, issues, workspace, prompts, navigation, edit, answer, loaded }
}

describe("opening issues (spec 12.3, 12.4)", () => {
  it("loads an issue for the panel and forgets the one the panel showed before", async () => {
    const { ui, issues, navigation, loaded } = await setup()
    navigation.openInPanel(1)
    await loaded(1)
    navigation.openInPanel(2)
    await loaded(2)

    expect(ui.getState().panelIssue).toBe(2)
    expect(Object.keys(issues.getState().entries)).toEqual(["2"])
    expect(navigation.currentIssue()).toBe(2)
  })

  it("keeps the issue when its tab is still open, and one tab per issue", async () => {
    const { ui, issues, navigation, loaded } = await setup()
    navigation.openInTab(1)
    navigation.openInTab(1)
    await loaded(1)
    navigation.openInPanel(1)
    navigation.openInPanel(2)
    await loaded(2)

    expect(ui.getState().issueTabs).toEqual([1])
    expect(Object.keys(issues.getState().entries)).toEqual(["1", "2"])
    expect(navigation.currentIssue()).toBe(2)
    ui.getState().showTab("issue:1")
    expect(navigation.currentIssue()).toBe(1)
    ui.getState().showTab("problems")
    expect(navigation.currentIssue()).toBeNull()
  })

  it("gives unsaved text a tab of its own when the panel moves on to another issue", async () => {
    const { ui, issues, prompts, navigation, edit } = await setup()
    navigation.openInPanel(1)
    await edit(1, "One. And unsaved.")
    navigation.openInPanel(2)

    // Nothing is asked and nothing is lost: the draft stays reachable, marked as unsaved.
    expect(prompts.getState().current).toBeNull()
    expect(ui.getState()).toMatchObject({ panelIssue: 2, issueTabs: [1], activeTab: "board" })
    expect(isDirty(issues.getState().entries[1])).toBe(true)
  })
})

describe("unsaved content (spec 12.9)", () => {
  it("closes a tab without asking when nothing is unsaved", async () => {
    const { ui, issues, prompts, navigation, loaded } = await setup()
    navigation.openInTab(1)
    await loaded(1)
    await navigation.closeTab(1)

    expect(prompts.getState().current).toBeNull()
    expect(ui.getState()).toMatchObject({ issueTabs: [], activeTab: "board" })
    expect(issues.getState().entries[1]).toBeUndefined()
  })

  it("asks before closing a tab with unsaved text, and Cancel leaves everything as it was", async () => {
    const { fake, ui, issues, navigation, edit, answer } = await setup()
    navigation.openInTab(1)
    await edit(1, "One. Unsaved.")
    const closing = navigation.closeTab(1)
    const asked = await answer("cancel")
    await closing

    expect(asked).toMatchObject({ title: "Unsaved changes", cancel: "cancel" })
    expect(asked?.message).toContain("issue #1")
    expect(asked?.actions.map((action) => action.label)).toEqual(["Cancel", "Discard", "Save"])
    expect(ui.getState()).toMatchObject({ issueTabs: [1], activeTab: "issue:1" })
    expect(issues.getState().entries[1]?.draft?.text).toBe("One. Unsaved.")
    expect(fake.applyRequests).toEqual([])
  })

  it("asks also while the side panel shows the same issue; Discard drops the draft everywhere", async () => {
    const { fake, ui, issues, navigation, edit, answer } = await setup()
    navigation.openInPanel(1)
    navigation.openInTab(1)
    await edit(1, "One. Unsaved.")
    const closing = navigation.closeTab(1)
    await answer("discard")
    await closing

    expect(ui.getState()).toMatchObject({ issueTabs: [], panelIssue: 1, activeTab: "board" })
    expect(issues.getState().entries[1]).toMatchObject({ draft: null, detail: { id: 1 } })
    expect(fake.description(1)).toBe("One.")
  })

  it("saves on the way out, and a successful save clears the unsaved state", async () => {
    const { fake, ui, issues, navigation, edit, answer } = await setup()
    navigation.openInTab(1)
    await edit(1, "One. Saved on closing.")
    const closing = navigation.closeTab(1)
    await answer("save")
    await closing

    expect(fake.description(1)).toBe("One. Saved on closing.")
    expect(ui.getState().issueTabs).toEqual([])
    expect(issues.getState().entries[1]).toBeUndefined()
  })

  it("asks about the issue, not its description, when an update is unsaved, and saves every text of it", async () => {
    const { fake, ui, issues, navigation, edit, answer } = await setup()
    navigation.openInTab(1)
    await edit(1, "One. Saved on closing.")
    issues.getState().startEditing(1, { update: null })
    issues.getState().setDraftText(1, "An update, saved on closing.", { update: null })

    const closing = navigation.closeTab(1)
    const asked = await answer("save")
    await closing

    expect(asked?.message).toBe("Issue #1 has text that is not saved.")
    expect(fake.description(1)).toBe("One. Saved on closing.")
    expect(fake.updates(1).map((update) => update.text)).toEqual(["An update, saved on closing."])
    expect(ui.getState().issueTabs).toEqual([])
  })

  it("discards every unsaved text of an issue when the user says so", async () => {
    const { fake, ui, issues, navigation, edit, answer } = await setup()
    navigation.openInTab(1)
    await edit(1, "One. Unsaved.")
    issues.getState().startEditing(1, { update: null })
    issues.getState().setDraftText(1, "An unsaved update.", { update: null })

    const closing = navigation.closeTab(1)
    await answer("discard")
    await closing

    expect(fake.description(1)).toBe("One.")
    expect(fake.updates(1)).toEqual([])
    expect(fake.applyRequests).toEqual([])
    expect(ui.getState().issueTabs).toEqual([])
    expect(issues.getState().entries[1]).toBeUndefined()
  })

  it("INV-4: calls the action off when the save fails, keeps the text, and shows the issue", async () => {
    const { fake, ui, issues, navigation, edit, answer } = await setup()
    navigation.openInTab(1)
    navigation.openInTab(2)
    await edit(1, "One. Not saved.")
    fake.failNext("applyChange", { code: "DISK_FULL", message: "There is no space left on the disk." })
    const closing = navigation.closeTab(1)
    await answer("save")
    await closing

    expect(ui.getState()).toMatchObject({ issueTabs: [1, 2], activeTab: "issue:1" })
    expect(issues.getState().entries[1]).toMatchObject({
      draft: { text: "One. Not saved." },
      error: "There is no space left on the disk.",
    })
  })

  it("asks before closing the panel, and closes it once the text is dealt with", async () => {
    const { ui, navigation, edit, answer } = await setup()
    await navigation.closePanel()
    navigation.openInPanel(1)
    await edit(1, "One. Unsaved.")
    const first = navigation.closePanel()
    await answer("cancel")
    await first
    expect(ui.getState().panelIssue).toBe(1)

    const second = navigation.closePanel()
    await answer("discard")
    await second
    expect(ui.getState().panelIssue).toBeNull()
  })

  it("asks once about every unsaved description before the workspace is closed", async () => {
    const { fake, workspace, navigation, edit, answer } = await setup()
    navigation.openInTab(1)
    navigation.openInTab(3)
    await edit(1, "One. Unsaved.")
    await edit(3, "Three. Unsaved.")

    const cancelled = navigation.closeWorkspace()
    const asked = await answer("cancel")
    await cancelled
    expect(asked?.message).toContain("#1, #3")
    expect(asked?.actions.map((action) => action.label)).toEqual(["Cancel", "Discard all", "Save all"])
    expect(workspace.getState().workspace).not.toBeNull()
    expect(fake.calls).not.toContain("close")

    const saved = navigation.closeWorkspace()
    await answer("save")
    await saved
    expect(fake.description(1)).toBe("One. Unsaved.")
    expect(fake.description(3)).toBe("Three. Unsaved.")
    expect(workspace.getState().workspace).toBeNull()
  })

  it("closes the workspace at once when nothing is unsaved", async () => {
    const { workspace, prompts, navigation } = await setup()
    await navigation.closeWorkspace()
    expect(prompts.getState().current).toBeNull()
    expect(workspace.getState().workspace).toBeNull()
  })
})

describe("shortcuts and recovery", () => {
  it("closes the tab that is showing, the Problems tab too, and never the Board (spec 12.10)", async () => {
    const { ui, navigation, loaded } = await setup()
    await navigation.closeActiveTab()
    expect(ui.getState().activeTab).toBe("board")

    ui.getState().showTab("problems")
    await navigation.closeActiveTab()
    expect(ui.getState()).toMatchObject({ problemsTabOpen: false, activeTab: "board" })

    navigation.openInTab(2)
    await loaded(2)
    await navigation.closeActiveTab()
    expect(ui.getState()).toMatchObject({ issueTabs: [], activeTab: "board" })
  })

  it("saves the description that is being edited in the view the user is looking at", async () => {
    const { fake, navigation, edit } = await setup()
    await navigation.saveCurrent()
    navigation.openInPanel(1)
    navigation.openInTab(2)
    await edit(1, "One. In the panel.")
    await edit(2, "Two. In the tab.")

    await navigation.saveCurrent()
    expect(fake.description(2)).toBe("Two. In the tab.")
    expect(fake.description(1)).toBe("One.")
  })

  it("puts a recovered draft into the panel, and forgets an issue whose draft could not be recovered", async () => {
    const { ui, issues, navigation } = await setup()
    const draft = {
      issueId: 2,
      type: "description",
      baseHash: fakeHash("Two."),
      savedAt: "2026-11-12T09:00:00Z",
      text: "Two. Recovered.",
    } as const

    expect(await navigation.recover(draft)).toBe(true)
    expect(ui.getState().panelIssue).toBe(2)
    expect(issues.getState().entries[2]?.draft?.text).toBe("Two. Recovered.")

    expect(await navigation.recover({ ...draft, issueId: 9 })).toBe(false)
    expect(issues.getState().entries[9]).toBeUndefined()
  })
})
