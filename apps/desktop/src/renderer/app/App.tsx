import type { NapkidApi } from "@napkid/contracts"
import { useEffect, useState } from "react"
import { knownTags } from "@/features/board/model"
import { createAppStore } from "@/stores/app-store"
import { createIssueStore, dirtyIssues, issuesBeingEdited } from "@/stores/issue-store"
import { createLifecycleStore } from "@/stores/lifecycle-store"
import { createPromptStore } from "@/stores/prompt-store"
import { createSettingsStore } from "@/stores/settings-store"
import { createUiStore } from "@/stores/ui-store"
import { createWorkspaceStore } from "@/stores/workspace-store"
import { AppShell } from "./AppShell"
import { AppStoreProvider } from "./AppStoreContext"
import { createNavigation } from "./navigation"
import { rememberPanelWidth } from "./panel-width"
import { type Stores, StoresProvider } from "./stores"

function createStores(api: NapkidApi): Stores {
  const workspace = createWorkspaceStore(api)
  const ui = createUiStore()
  const issues = createIssueStore(api)
  const prompts = createPromptStore()
  const lifecycle = createLifecycleStore(api)
  const settings = createSettingsStore(api)
  const navigation = createNavigation({ ui, issues, workspace, prompts, lifecycle, settings })
  return { api, workspace, ui, issues, lifecycle, settings, prompts, navigation }
}

/** How often completed issues are looked at for automatic archiving while a workspace is open (spec 8.9). */
const ARCHIVE_CHECK_INTERVAL_MS = 60 * 60 * 1000

/** The API is passed in, not read from `window`, so tests can render the app against a fake one. */
export function App({ api }: { api: NapkidApi }) {
  const [store] = useState(() => createAppStore(api))
  const [stores] = useState(() => createStores(api))

  useEffect(() => {
    const { workspace, ui, issues, lifecycle, settings, navigation } = stores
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
      const unsaved = dirtyIssues(issues.getState()).length > 0 || settings.getState().draft !== null
      if (unsaved !== guarded) {
        guarded = unsaved
        void api.app.setCloseGuard({ armed: unsaved })
      }
    }
    // The main process decides what is due. Only this window knows which issues are being edited, and
    // those stay on the board, so the question comes from here: after opening, and then every hour.
    let archiveTimer: ReturnType<typeof setInterval> | undefined
    const archiveCompleted = () => void lifecycle.getState().archiveCompleted(issuesBeingEdited(issues.getState()))
    const unsubscribe = [
      rememberPanelWidth(api, ui),
      api.app.onThemeChanged((event) => store.getState().themeChanged(event.theme)),
      api.app.onCloseRequested(() => {
        // Whatever goes wrong while asking, the window stays open rather than close over unsaved text.
        navigation.settleAll().then(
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
      api.lifecycle.onChanged((event) => lifecycle.getState().changed(event)),
      api.workspace.onBulkProgress((event) => settings.getState().progressed(event)),
      issues.subscribe(followUnsaved),
      settings.subscribe(followUnsaved),
      // Tabs, drafts, quick find, filters, and sorting belong to one opening of one workspace (spec 12.7).
      workspace.subscribe((state, previous) => {
        if (state.workspace?.id !== previous.workspace?.id) {
          ui.getState().reset()
          issues.getState().reset()
          lifecycle.getState().reset()
          settings.getState().reset()
          clearInterval(archiveTimer)
          if (state.workspace !== null) {
            // The drafts a crash left behind are known to the main process, which leaves their issues alone.
            void issues.getState().loadRecoverable()
            archiveCompleted()
            archiveTimer = setInterval(archiveCompleted, ARCHIVE_CHECK_INTERVAL_MS)
          }
          return
        }
        if (state.workspace !== null && (state.workspace !== previous.workspace || state.issues !== previous.issues)) {
          ui.getState().keepFilters(
            state.workspace.config.priorities.options.map((option) => option.id),
            knownTags(state.issues),
          )
        }
        if (previous.workspace !== null && previous.workspace.pending !== null && state.workspace?.pending === null) {
          // The change that waited is through. While it waited every other change was refused, and each
          // refusal is still on screen where it was asked for: none of them holds any more.
          for (const id of Object.keys(issues.getState().entries)) {
            issues.getState().dismissError(Number(id))
          }
          lifecycle.getState().dismissError()
          settings.getState().dismissError()
          workspace.getState().dismissError()
        }
        if (state.workspace !== null && state.workspace.configVersion !== previous.workspace?.configVersion) {
          settings.getState().configChanged(state.workspace)
          // Another configuration judges the issues differently: the ones in view are asked for again.
          for (const id of Object.keys(issues.getState().entries)) {
            void issues.getState().reload(Number(id))
          }
        }
      }),
    ]
    return () => {
      clearInterval(archiveTimer)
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
