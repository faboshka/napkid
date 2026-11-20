import type { NapkidApi } from "@napkid/contracts"
import { useEffect, useState } from "react"
import { createAppStore } from "@/stores/app-store"
import { createUiStore } from "@/stores/ui-store"
import { createWorkspaceStore } from "@/stores/workspace-store"
import { AppShell } from "./AppShell"
import { AppStoreProvider } from "./AppStoreContext"
import { StoresProvider } from "./stores"

/** The API is passed in, not read from `window`, so tests can render the app against a fake one. */
export function App({ api }: { api: NapkidApi }) {
  const [store] = useState(() => createAppStore(api))
  const [workspace] = useState(() => createWorkspaceStore(api))
  const [ui] = useState(() => createUiStore())

  useEffect(() => {
    // The stores report failures themselves; their actions never reject.
    void store.getState().load()
    void workspace.getState().load()

    // Events say that something changed, not what (spec 13.3): the store asks again, once per burst.
    let reloading = false
    const reloadIssues = () => {
      if (!reloading) {
        reloading = true
        queueMicrotask(() => {
          reloading = false
          void workspace.getState().reloadIssues()
        })
      }
    }
    const unsubscribe = [
      api.app.onThemeChanged((event) => store.getState().themeChanged(event.theme)),
      api.workspace.onChanged((state) => void workspace.getState().stateChanged(state)),
      api.workspace.onStopped((event) => workspace.getState().stopped(event.message)),
      api.workspace.onProblemsChanged(() => void workspace.getState().reloadProblems()),
      api.issues.onChanged(reloadIssues),
      // Quick find, filters, sorting, and tabs belong to one opening of one workspace (spec 12.7).
      workspace.subscribe((state, previous) => {
        if (state.workspace?.id !== previous.workspace?.id) {
          ui.getState().reset()
        }
      }),
    ]
    return () => {
      for (const stop of unsubscribe) {
        stop()
      }
    }
  }, [api, store, workspace, ui])

  return (
    <AppStoreProvider store={store}>
      <StoresProvider workspace={workspace} ui={ui}>
        <AppShell api={api} />
      </StoresProvider>
    </AppStoreProvider>
  )
}
