import { createStore, type StoreApi } from "zustand/vanilla"
import { type BoardSort, type BoardView, MANUAL_ORDER } from "@/features/board/model"

export type TabId = "board" | "problems"

/** What the window shows and how (spec 12.14). Session-only: none of it is stored anywhere (spec 12.7). */
export interface UiState extends BoardView {
  readonly activeTab: TabId
  readonly problemsTabOpen: boolean
  readonly bannerDismissed: boolean
  readonly collapsed: readonly string[]
  /** The status a new issue is being created in, or null while the dialog is closed. */
  readonly newIssueStatus: string | null
  /** Changes whenever quick find should take the focus. */
  readonly findRequests: number
  readonly showTab: (tab: TabId) => void
  readonly closeProblemsTab: () => void
  readonly dismissBanner: () => void
  readonly setQuickFind: (text: string) => void
  readonly toggleFilter: (field: "priorities" | "tags", value: string) => void
  readonly clearFilters: () => void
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
  problemsTabOpen: false,
  bannerDismissed: false,
  collapsed: [] as readonly string[],
  newIssueStatus: null as string | null,
  quickFind: "",
  priorities: [] as readonly string[],
  tags: [] as readonly string[],
  sort: MANUAL_ORDER,
}

export function createUiStore(): UiStore {
  return createStore<UiState>()((set) => ({
    ...INITIAL,
    findRequests: 0,
    showTab: (tab) =>
      set((state) => ({ activeTab: tab, problemsTabOpen: state.problemsTabOpen || tab === "problems" })),
    closeProblemsTab: () => set({ problemsTabOpen: false, activeTab: "board" }),
    dismissBanner: () => set({ bannerDismissed: true }),
    setQuickFind: (quickFind) => set({ quickFind }),
    toggleFilter: (field, value) =>
      set((state) => ({
        [field]: state[field].includes(value)
          ? state[field].filter((other) => other !== value)
          : [...state[field], value],
      })),
    clearFilters: () => set({ priorities: [], tags: [], quickFind: "", sort: MANUAL_ORDER }),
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
