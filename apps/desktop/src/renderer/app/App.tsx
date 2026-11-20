import type { NapkidApi } from "@napkid/contracts"
import { useEffect, useState } from "react"
import { createAppStore } from "@/stores/app-store"
import { createIssueStore, dirtyIssues } from "@/stores/issue-store"
import { createPromptStore } from "@/stores/prompt-store"
import { createUiStore } from "@/stores/ui-store"
import { createWorkspaceStore } from "@/stores/workspace-store"
import { AppShell } from "./AppShell"
import { AppStoreProvider } from "./AppStoreContext"
import { createNavigation } from "./navigation"
import { type Stores, StoresProvider } from "./stores"

function createStores(api: NapkidApi): Stores {
  const workspace = createWorkspaceStore(api)
  const ui = createUiStore()
  const issues = createIssueStore(api)
  const prompts = createPromptStore()
  return { api, workspace, ui, issues, prompts, navigation: createNavigation({ ui, issues, workspace, prompts }) }
}

/** The API is passed in, not read from `window`, so tests can render the app against a fake one. */
export function App({ api }: { api: NapkidApi }) {
  const [store] = useState(() => createAppStore(api))
  const [stores] = useState(() => createStores(api))

  useEffect(() => {
    const { workspace, ui, issues, navigation } = stores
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
    // The main process holds the window open only while something here is unsaved (spec 12.9).
    let guarded = false
    const followUnsaved = () => {
      const unsaved = dirtyIssues(issues.getState()).length > 0
      if (unsaved !== guarded) {
        guarded = unsaved
        void api.app.setCloseGuard({ armed: unsaved })
      }
    }
    const unsubscribe = [
      api.app.onThemeChanged((event) => store.getState().themeChanged(event.theme)),
      api.app.onCloseRequested(() => {
        // Whatever goes wrong while asking, the window stays open rather than close over unsaved text.
        navigation.settleUnsaved().then(
          (proceed) => api.app.answerCloseRequest({ proceed }),
          () => api.app.answerCloseRequest({ proceed: false }),
        )
      }),
      api.workspace.onChanged((state) => void workspace.getState().stateChanged(state)),
      api.workspace.onStopped((event) => workspace.getState().stopped(event.message)),
      api.workspace.onProblemsChanged(() => void workspace.getState().reloadProblems()),
      api.issues.onChanged((event) => {
        reloadIssues()
        issues.getState().issuesChanged(event)
      }),
      api.attachments.onChanged((event) => {
        // A file that came or went can change a Warning on the board as well as in the open view.
        reloadIssues()
        issues.getState().attachmentsChanged(event)
      }),
      issues.subscribe(followUnsaved),
      // Tabs, drafts, quick find, filters, and sorting belong to one opening of one workspace (spec 12.7).
      workspace.subscribe((state, previous) => {
        if (state.workspace?.id !== previous.workspace?.id) {
          ui.getState().reset()
          issues.getState().reset()
          if (state.workspace !== null) {
            void issues.getState().loadRecoverable()
          }
        }
      }),
    ]
    return () => {
      for (const stop of unsubscribe) {
        stop()
      }
    }
  }, [api, store, stores])

  return (
    <AppStoreProvider store={store}>
      <StoresProvider stores={stores}>
        <AppShell api={api} />
      </StoresProvider>
    </AppStoreProvider>
  )
}
