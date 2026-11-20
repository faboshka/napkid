import { createContext, type ReactNode, useContext } from "react"
import { useStore } from "zustand"
import type { UiState, UiStore } from "@/stores/ui-store"
import type { WorkspaceStore, WorkspaceStoreState } from "@/stores/workspace-store"

const WorkspaceStoreContext = createContext<WorkspaceStore | null>(null)
const UiStoreContext = createContext<UiStore | null>(null)

export function StoresProvider(props: { workspace: WorkspaceStore; ui: UiStore; children: ReactNode }) {
  return (
    <WorkspaceStoreContext.Provider value={props.workspace}>
      <UiStoreContext.Provider value={props.ui}>{props.children}</UiStoreContext.Provider>
    </WorkspaceStoreContext.Provider>
  )
}

/** Reads one thing from the workspace store. Keep selectors narrow: a component re-renders when its slice changes. */
export function useWorkspace<T>(selector: (state: WorkspaceStoreState) => T): T {
  const store = useContext(WorkspaceStoreContext)
  if (store === null) {
    throw new Error("useWorkspace must be used inside StoresProvider.")
  }
  return useStore(store, selector)
}

export function useUi<T>(selector: (state: UiState) => T): T {
  const store = useContext(UiStoreContext)
  if (store === null) {
    throw new Error("useUi must be used inside StoresProvider.")
  }
  return useStore(store, selector)
}
