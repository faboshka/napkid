import type { NapkidApi } from "@napkid/contracts"
import { X } from "lucide-react"
import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { PromptHost } from "@/features/prompts/PromptHost"
import { ThemeSwitcher } from "@/features/theme/ThemeSwitcher"
import { useWorkspaceFlows } from "@/features/workspace/use-workspace-flows"
import { WelcomeScreen } from "@/features/workspace/WelcomeScreen"
import { WorkspaceActions } from "@/features/workspace/WorkspaceActions"
import { WorkspaceDialogs } from "@/features/workspace/WorkspaceDialogs"
import { useAppStore } from "./AppStoreContext"
import { useNavigation, useUi, useWorkspace } from "./stores"
import { WorkspaceView } from "./WorkspaceView"

function Notice(props: { message: string; onDismiss?: () => void }) {
  return (
    <p role="alert" className="flex items-center gap-2 border-b border-destructive px-4 py-2 text-sm text-destructive">
      <span className="flex-1">{props.message}</span>
      {props.onDismiss !== undefined && (
        <Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={props.onDismiss}>
          <X aria-hidden="true" />
        </Button>
      )}
    </p>
  )
}

export function AppShell({ api }: { api: NapkidApi }) {
  const appError = useAppStore((state) => state.error)
  const ready = useWorkspace((state) => state.ready)
  const workspace = useWorkspace((state) => state.workspace)
  const error = useWorkspace((state) => state.error)
  const notice = useWorkspace((state) => state.notice)
  const dismissError = useWorkspace((state) => state.dismissError)
  const dismissNotice = useWorkspace((state) => state.dismissNotice)
  const refresh = useWorkspace((state) => state.refresh)
  const navigation = useNavigation()
  const startNewIssue = useUi((state) => state.startNewIssue)
  const focusQuickFind = useUi((state) => state.focusQuickFind)
  const flows = useWorkspaceFlows(navigation.settleAll)
  const { startCreate, startOpen, open } = flows
  const defaultStatus = workspace?.config.statuses.default

  // What the application menu asks for (spec 12.13) runs through the same flows as the buttons.
  useEffect(
    () =>
      api.app.onCommand((command) => {
        if (command === "new-workspace") {
          void startCreate()
        } else if (command === "open-workspace") {
          void startOpen()
        } else if (command === "close-workspace") {
          void navigation.closeWorkspace()
        } else if (command === "refresh") {
          void refresh()
        } else if (command === "new-issue" && defaultStatus !== undefined) {
          startNewIssue(defaultStatus)
        } else if (command === "find") {
          focusQuickFind()
        }
      }),
    [api, startCreate, startOpen, navigation, refresh, startNewIssue, focusQuickFind, defaultStatus],
  )
  useEffect(() => api.workspace.onOpenRecentRequested((event) => void open({ recentKey: event.key })), [api, open])

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b px-4">
        <span dir="auto" className="min-w-0 truncate text-sm font-semibold">
          {workspace === null ? "napkid" : workspace.config.workspace.name}
        </span>
        {/* With a workspace open the theme is in Settings (spec 12.8). */}
        {workspace === null ? (
          <ThemeSwitcher />
        ) : (
          <WorkspaceActions onCloseWorkspace={() => void navigation.closeWorkspace()} />
        )}
      </header>
      {appError !== null && <Notice message={appError.message} />}
      {error !== null && <Notice message={error.message} onDismiss={dismissError} />}
      {notice !== null && <Notice message={notice} onDismiss={dismissNotice} />}
      {flows.failure !== null && <Notice message={flows.failure} onDismiss={flows.dismissFailure} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {!ready ? null : workspace === null ? <WelcomeScreen flows={flows} /> : <WorkspaceView />}
      </div>
      <WorkspaceDialogs flows={flows} />
      <PromptHost />
    </div>
  )
}
