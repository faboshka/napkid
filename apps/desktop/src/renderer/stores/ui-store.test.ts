import { describe, expect, it } from "vitest"
import { createUiStore, issueOfTab, issueTab, PANEL_DEFAULT_WIDTH, PANEL_MIN_WIDTH } from "./ui-store"

describe("tabs (spec 12.1, 12.4)", () => {
  it("names the tab of an issue and reads the issue back from the name", () => {
    expect(issueTab(42)).toBe("issue:42")
    expect(issueOfTab("issue:42")).toBe(42)
    expect(issueOfTab("board")).toBeNull()
    expect(issueOfTab("problems")).toBeNull()
  })

  it("opens one tab per issue: opening it again goes to the tab it has", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(3)
    ui.getState().openIssueTab(5)
    ui.getState().openIssueTab(3)
    expect(ui.getState()).toMatchObject({ issueTabs: [3, 5], activeTab: "issue:3" })
  })

  it("can open a tab in the background", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(3, { activate: false })
    expect(ui.getState()).toMatchObject({ issueTabs: [3], activeTab: "board" })
  })

  it("shows the tab that takes the place of a closed one, or the one before it, or the Board", () => {
    const ui = createUiStore()
    for (const id of [1, 2, 3]) {
      ui.getState().openIssueTab(id)
    }
    ui.getState().openIssueTab(2)
    ui.getState().closeIssueTab(2)
    expect(ui.getState()).toMatchObject({ issueTabs: [1, 3], activeTab: "issue:3" })
    ui.getState().closeIssueTab(3)
    expect(ui.getState()).toMatchObject({ issueTabs: [1], activeTab: "issue:1" })
    ui.getState().closeIssueTab(1)
    expect(ui.getState()).toMatchObject({ issueTabs: [], activeTab: "board" })
  })

  it("leaves the view alone when a tab that is not showing is closed, or one that does not exist", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(1)
    ui.getState().openIssueTab(2)
    ui.getState().closeIssueTab(1)
    ui.getState().closeIssueTab(9)
    expect(ui.getState()).toMatchObject({ issueTabs: [2], activeTab: "issue:2" })
  })

  it("closes the Problems tab without leaving the tab that is showing", () => {
    const ui = createUiStore()
    ui.getState().showTab("problems")
    ui.getState().openIssueTab(1)
    ui.getState().closeViewTab("problems")
    expect(ui.getState()).toMatchObject({ viewTabs: [], activeTab: "issue:1" })
    ui.getState().showTab("problems")
    ui.getState().closeViewTab("problems")
    expect(ui.getState().activeTab).toBe("board")
  })

  it("has one tab each for Archive, Trash, and Problems, in the order they were opened (spec 12.1)", () => {
    const ui = createUiStore()
    ui.getState().showTab("trash")
    ui.getState().showTab("archive")
    ui.getState().showTab("trash")
    expect(ui.getState()).toMatchObject({ viewTabs: ["trash", "archive"], activeTab: "trash" })
    ui.getState().showTab("board")
    expect(ui.getState()).toMatchObject({ viewTabs: ["trash", "archive"], activeTab: "board" })
    ui.getState().closeViewTab("trash")
    expect(ui.getState()).toMatchObject({ viewTabs: ["archive"], activeTab: "board" })
    ui.getState().reset()
    expect(ui.getState().viewTabs).toEqual([])
  })
})

describe("side panel (spec 12.4)", () => {
  it("shows one issue beside the board; another issue replaces it", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(1)
    ui.getState().openPanel(4)
    expect(ui.getState()).toMatchObject({ panelIssue: 4, activeTab: "board" })
    ui.getState().openPanel(5)
    expect(ui.getState().panelIssue).toBe(5)
    ui.getState().closePanel()
    expect(ui.getState().panelIssue).toBeNull()
  })

  it("keeps its width for the session, never below the minimum", () => {
    const ui = createUiStore()
    expect(ui.getState().panelWidth).toBe(PANEL_DEFAULT_WIDTH)
    ui.getState().setPanelWidth(612.4)
    expect(ui.getState().panelWidth).toBe(612)
    ui.getState().setPanelWidth(10)
    expect(ui.getState().panelWidth).toBe(PANEL_MIN_WIDTH)
  })

  it("starts a new workspace without tabs or panel, at the width the user chose", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(1)
    ui.getState().openPanel(2)
    ui.getState().setPanelWidth(600)
    ui.getState().reset()
    expect(ui.getState()).toMatchObject({ issueTabs: [], panelIssue: null, activeTab: "board", panelWidth: 600 })
  })
})

describe("the order of updates chosen for an issue (spec 12.5)", () => {
  it("lasts while the issue has a view, in the side panel or in a tab, and goes with the last one", () => {
    const ui = createUiStore()
    ui.getState().openPanel(4)
    ui.getState().setUpdatesOrder(4, "newest-first")
    ui.getState().openIssueTab(4)
    ui.getState().closePanel()
    ui.getState().showTab("board")
    expect(ui.getState().updatesOrders).toEqual({ 4: "newest-first" })

    ui.getState().closeIssueTab(4)
    expect(ui.getState().updatesOrders).toEqual({})
  })

  it("goes when another issue takes the side panel, and stays for an issue that keeps its tab", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(7)
    ui.getState().setUpdatesOrder(7, "newest-first")
    ui.getState().openPanel(4)
    ui.getState().setUpdatesOrder(4, "newest-first")

    ui.getState().openPanel(5)
    expect(ui.getState().updatesOrders).toEqual({ 7: "newest-first" })
    ui.getState().closePanel()
    expect(ui.getState().updatesOrders).toEqual({ 7: "newest-first" })
  })

  it("is the same object while nothing was dropped, so that nothing is drawn again for it", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(7)
    ui.getState().setUpdatesOrder(7, "newest-first")
    const before = ui.getState().updatesOrders
    ui.getState().openPanel(4)
    ui.getState().closePanel()
    expect(ui.getState().updatesOrders).toBe(before)
  })

  it("is forgotten with the workspace", () => {
    const ui = createUiStore()
    ui.getState().openIssueTab(7)
    ui.getState().setUpdatesOrder(7, "newest-first")
    ui.getState().reset()
    expect(ui.getState().updatesOrders).toEqual({})
  })
})

describe("what is looked for in the Archive and in the Trash (spec 12.8)", () => {
  it("is kept for each list while its tab is open, and goes with the tab or with the workspace", () => {
    const ui = createUiStore()
    ui.getState().showTab("archive")
    ui.getState().setStoredFind("archive", "ship")
    ui.getState().showTab("trash")
    ui.getState().setStoredFind("trash", "gone")
    ui.getState().showTab("board")
    expect(ui.getState().storedFind).toEqual({ archive: "ship", trash: "gone" })

    ui.getState().closeViewTab("archive")
    expect(ui.getState().storedFind).toEqual({ archive: "", trash: "gone" })
    ui.getState().closeViewTab("settings")
    expect(ui.getState().storedFind).toEqual({ archive: "", trash: "gone" })
    ui.getState().reset()
    expect(ui.getState().storedFind).toEqual({ archive: "", trash: "" })
  })
})

describe("filters and what they name (spec 12.7)", () => {
  it("drops a filter for a priority or a tag that is not offered any more, and keeps the others", () => {
    const ui = createUiStore()
    for (const priority of ["high", "low", ""]) {
      ui.getState().toggleFilter("priorities", priority)
    }
    for (const tag of ["a", "b", ""]) {
      ui.getState().toggleFilter("tags", tag)
    }

    ui.getState().keepFilters(["low", "medium"], ["b", "c"])

    // The filter for "no value" names nothing that can go away.
    expect(ui.getState().priorities).toEqual(["low", ""])
    expect(ui.getState().tags).toEqual(["b", ""])
  })

  it("leaves the filters as they are when everything they name is still there", () => {
    const ui = createUiStore()
    ui.getState().toggleFilter("priorities", "high")
    ui.getState().toggleFilter("tags", "a")
    const before = ui.getState()
    ui.getState().keepFilters(["high"], ["a", "b"])
    // The same state, not an equal one: what shows the filters is not drawn again for nothing.
    expect(ui.getState()).toBe(before)
  })
})
