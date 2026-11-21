import type { NapkidApi } from "@napkid/contracts"
import { createContext, type ReactNode, useContext } from "react"
import { useStore } from "zustand"
import type { IssueStore, IssueStoreState } from "@/stores/issue-store"
import type { LifecycleStore, LifecycleStoreState } from "@/stores/lifecycle-store"
import type { PromptState, PromptStore } from "@/stores/prompt-store"
import type { SettingsStore, SettingsStoreState } from "@/stores/settings-store"
import type { UiState, UiStore } from "@/stores/ui-store"
import type { WorkspaceStore, WorkspaceStoreState } from "@/stores/workspace-store"
import type { Navigation } from "./navigation"

export interface Stores {
  readonly api: NapkidApi
  readonly workspace: WorkspaceStore
  readonly ui: UiStore
  readonly issues: IssueStore
  readonly lifecycle: LifecycleStore
  readonly settings: SettingsStore
  readonly prompts: PromptStore
  readonly navigation: Navigation
}

const StoresContext = createContext<Stores | null>(null)

export function StoresProvider(props: { stores: Stores; children: ReactNode }) {
  return <StoresContext.Provider value={props.stores}>{props.children}</StoresContext.Provider>
}

function useStores(): Stores {
  const stores = useContext(StoresContext)
  if (stores === null) {
    throw new Error("The stores are available only inside StoresProvider.")
  }
  return stores
}

/** Reads one thing from the workspace store. Keep selectors narrow: a component re-renders when its slice changes. */
export function useWorkspace<T>(selector: (state: WorkspaceStoreState) => T): T {
  return useStore(useStores().workspace, selector)
}

export function useUi<T>(selector: (state: UiState) => T): T {
  return useStore(useStores().ui, selector)
}

export function useIssues<T>(selector: (state: IssueStoreState) => T): T {
  return useStore(useStores().issues, selector)
}

export function useLifecycle<T>(selector: (state: LifecycleStoreState) => T): T {
  return useStore(useStores().lifecycle, selector)
}

export function useSettings<T>(selector: (state: SettingsStoreState) => T): T {
  return useStore(useStores().settings, selector)
}

export function usePrompts<T>(selector: (state: PromptState) => T): T {
  return useStore(useStores().prompts, selector)
}

export function useNavigation(): Navigation {
  return useStores().navigation
}

export function useApi(): NapkidApi {
  return useStores().api
}
