import { PANEL_WIDTH_MIN, type StoredLocation, type UpdatesOrder } from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"
import { type BoardSort, type BoardView, MANUAL_ORDER, NO_VALUE } from "@/features/board/model"

/** The tabs that are a view of the workspace, one of each at most (spec 12.1). */
export type ViewTab = "problems" | "archive" | "trash" | "settings"

export type TabId = "board" | ViewTab | `issue:${number}`

export function isViewTab(tab: TabId): tab is ViewTab {
  return tab === "problems" || tab === "archive" || tab === "trash" || tab === "settings"
}

export function issueTab(id: number): TabId {
  return `issue:${id}`
}

/** The issue a tab shows, or `null` for the Board and the view tabs. */
export function issueOfTab(tab: TabId): number | null {
  return tab.startsWith("issue:") ? Number(tab.slice("issue:".length)) : null
}

export const PANEL_MIN_WIDTH = PANEL_WIDTH_MIN
export const PANEL_DEFAULT_WIDTH = 480

/** What the window shows and how (spec 12.14). Session-only: none of it is stored anywhere (spec 12.7). */
export interface UiState extends BoardView {
  readonly activeTab: TabId
  /** The view tabs that are open, in the order they were opened. */
  readonly viewTabs: readonly ViewTab[]
  /** The issues that have a tab, in the order of the tab bar. One tab per issue (spec 12.4). */
  readonly issueTabs: readonly number[]
  /** The issue in the side panel, or `null` while the panel is closed. */
  readonly panelIssue: number | null
  /** In pixels. It lasts for the session. */
  readonly panelWidth: number
  /**
   * The order of updates that was chosen for an issue, where it is not the preferred one (spec 12.5).
   * It lasts while the issue has a view: once the last one is closed, the issue opens as preferred again.
   */
  readonly updatesOrders: Readonly<Record<number, UpdatesOrder>>
  /** What is looked for in the Archive and in the Trash (spec 12.8). Each lasts while its tab is open. */
  readonly storedFind: Readonly<Record<StoredLocation, string>>
  readonly bannerDismissed: boolean
  readonly collapsed: readonly string[]
  /** The status a new issue is being created in, or null while the dialog is closed. */
  readonly newIssueStatus: string | null
  /** Changes whenever quick find should take the focus. */
  readonly findRequests: number
  readonly showTab: (tab: TabId) => void
  readonly closeViewTab: (tab: ViewTab) => void
  readonly openPanel: (id: number) => void
  readonly closePanel: () => void
  /** Opens the tab of an issue, or goes to the one it already has. `activate: false` leaves the view where it is. */
  readonly openIssueTab: (id: number, options?: { readonly activate?: boolean }) => void
  /** Closes the tab. If it was showing, the tab that takes its place shows, or the one before it. */
  readonly closeIssueTab: (id: number) => void
  readonly setPanelWidth: (width: number) => void
  readonly setUpdatesOrder: (id: number, order: UpdatesOrder) => void
  readonly setStoredFind: (location: StoredLocation, text: string) => void
  readonly dismissBanner: () => void
  readonly setQuickFind: (text: string) => void
  readonly toggleFilter: (field: "priorities" | "tags", value: string) => void
  readonly clearFilters: () => void
  /**
   * Drops the filters for priorities and tags that are not offered any more, for example after one
   * was deleted or renamed in Settings: a filter nobody can see would hide issues for no visible reason.
   */
  readonly keepFilters: (priorities: readonly string[], tags: readonly string[]) => void
  readonly setSort: (sort: BoardSort) => void
  readonly toggleCollapsed: (status: string) => void
  readonly startNewIssue: (status: string) => void
  readonly cancelNewIssue: () => void
  readonly focusQuickFind: () => void
  /** Back to the state of a freshly opened workspace. */
  readonly reset: () => void
}

export type UiStore = StoreApi<UiState>

const INITIAL = {
  activeTab: "board" as TabId,
  viewTabs: [] as readonly ViewTab[],
  issueTabs: [] as readonly number[],
  panelIssue: null as number | null,
  updatesOrders: {} as Readonly<Record<number, UpdatesOrder>>,
  storedFind: { archive: "", trash: "" } as Readonly<Record<StoredLocation, string>>,
  bannerDismissed: false,
  collapsed: [] as readonly string[],
  newIssueStatus: null as string | null,
  quickFind: "",
  priorities: [] as readonly string[],
  tags: [] as readonly string[],
  sort: MANUAL_ORDER,
}

type UpdatesOrders = UiState["updatesOrders"]

/** The chosen orders of the issues that still have a view. */
function ordersOfShown(orders: UpdatesOrders, issueTabs: readonly number[], panelIssue: number | null): UpdatesOrders {
  const kept = Object.entries(orders).filter(([id]) => Number(id) === panelIssue || issueTabs.includes(Number(id)))
  return kept.length === Object.keys(orders).length ? orders : Object.fromEntries(kept)
}

export function createUiStore(): UiStore {
  return createStore<UiState>()((set) => ({
    ...INITIAL,
    panelWidth: PANEL_DEFAULT_WIDTH,
    findRequests: 0,
    showTab: (tab) =>
      set((state) => ({
        activeTab: tab,
        viewTabs: isViewTab(tab) && !state.viewTabs.includes(tab) ? [...state.viewTabs, tab] : state.viewTabs,
      })),
    closeViewTab: (tab) =>
      set((state) => ({
        viewTabs: state.viewTabs.filter((other) => other !== tab),
        activeTab: state.activeTab === tab ? "board" : state.activeTab,
        storedFind: tab === "archive" || tab === "trash" ? { ...state.storedFind, [tab]: "" } : state.storedFind,
      })),
    openPanel: (id) =>
      set((state) => ({
        panelIssue: id,
        activeTab: "board",
        updatesOrders: ordersOfShown(state.updatesOrders, state.issueTabs, id),
      })),
    closePanel: () =>
      set((state) => ({
        panelIssue: null,
        updatesOrders: ordersOfShown(state.updatesOrders, state.issueTabs, null),
      })),
    openIssueTab: (id, options = {}) =>
      set((state) => ({
        issueTabs: state.issueTabs.includes(id) ? state.issueTabs : [...state.issueTabs, id],
        activeTab: options.activate === false ? state.activeTab : issueTab(id),
      })),
    closeIssueTab: (id) =>
      set((state) => {
        const position = state.issueTabs.indexOf(id)
        if (position === -1) {
          return {}
        }
        const issueTabs = state.issueTabs.filter((other) => other !== id)
        const updatesOrders = ordersOfShown(state.updatesOrders, issueTabs, state.panelIssue)
        if (state.activeTab !== issueTab(id)) {
          return { issueTabs, updatesOrders }
        }
        const neighbor = issueTabs[position] ?? issueTabs[position - 1]
        return { issueTabs, updatesOrders, activeTab: neighbor === undefined ? "board" : issueTab(neighbor) }
      }),
    setPanelWidth: (panelWidth) => set({ panelWidth: Math.max(PANEL_MIN_WIDTH, Math.round(panelWidth)) }),
    setUpdatesOrder: (id, order) => set((state) => ({ updatesOrders: { ...state.updatesOrders, [id]: order } })),
    setStoredFind: (location, text) => set((state) => ({ storedFind: { ...state.storedFind, [location]: text } })),
    dismissBanner: () => set({ bannerDismissed: true }),
    setQuickFind: (quickFind) => set({ quickFind }),
    toggleFilter: (field, value) =>
      set((state) => ({
        [field]: state[field].includes(value)
          ? state[field].filter((other) => other !== value)
          : [...state[field], value],
      })),
    clearFilters: () => set({ priorities: [], tags: [], quickFind: "", sort: MANUAL_ORDER }),
    keepFilters: (priorities, tags) =>
      set((state) => {
        const kept = {
          priorities: state.priorities.filter((id) => id === NO_VALUE || priorities.includes(id)),
          tags: state.tags.filter((tag) => tag === NO_VALUE || tags.includes(tag)),
        }
        // With nothing to drop the state stays the one it is, so that nothing that watches it is told of a change.
        const same = kept.priorities.length === state.priorities.length && kept.tags.length === state.tags.length
        return same ? state : kept
      }),
    setSort: (sort) => set({ sort }),
    toggleCollapsed: (status) =>
      set((state) => ({
        collapsed: state.collapsed.includes(status)
          ? state.collapsed.filter((other) => other !== status)
          : [...state.collapsed, status],
      })),
    startNewIssue: (status) => set({ newIssueStatus: status }),
    cancelNewIssue: () => set({ newIssueStatus: null }),
    focusQuickFind: () => set((state) => ({ activeTab: "board", findRequests: state.findRequests + 1 })),
    reset: () => set(INITIAL),
  }))
}
