import { X } from "lucide-react"
import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Board } from "@/features/board/Board"
import { NewIssueDialog } from "@/features/board/NewIssueDialog"
import { Toolbar } from "@/features/board/Toolbar"
import { ProblemsBanner, ProblemsView } from "@/features/problems/Problems"
import { cn } from "@/lib/utils"
import { useUi, useWorkspace } from "./stores"

function Tab(props: { label: string; selected: boolean; onSelect: () => void; onClose?: () => void }) {
  return (
    <div className={cn("flex items-center rounded-md", props.selected && "bg-accent text-accent-foreground")}>
      <Button role="tab" aria-selected={props.selected} variant="ghost" size="sm" onClick={props.onSelect}>
        {props.label}
      </Button>
      {props.onClose !== undefined && (
        <Button variant="ghost" size="icon" aria-label={`Close ${props.label}`} onClick={props.onClose}>
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

/** An open workspace (spec 12.1, 12.2): the tab bar, the toolbar, and the board or the Problems tab. */
export function WorkspaceView({ onCloseWorkspace }: { onCloseWorkspace: () => void }) {
  const activeTab = useUi((state) => state.activeTab)
  const problemsTabOpen = useUi((state) => state.problemsTabOpen)
  const showTab = useUi((state) => state.showTab)
  const closeProblemsTab = useUi((state) => state.closeProblemsTab)
  const creating = useUi((state) => state.newIssueStatus)
  const startNewIssue = useUi((state) => state.startNewIssue)
  const focusQuickFind = useUi((state) => state.focusQuickFind)
  const defaultStatus = useWorkspace((state) => state.workspace?.config.statuses.default)

  // The shortcuts of spec 12.10 that this phase has something to do for.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === "n" && defaultStatus !== undefined) {
        event.preventDefault()
        startNewIssue(defaultStatus)
      } else if (key === "f") {
        event.preventDefault()
        focusQuickFind()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [defaultStatus, startNewIssue, focusQuickFind])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" aria-label="Views" className="flex items-center gap-1 border-b px-3 py-1">
        <Tab label="Board" selected={activeTab === "board"} onSelect={() => showTab("board")} />
        {problemsTabOpen && (
          <Tab
            label="Problems"
            selected={activeTab === "problems"}
            onSelect={() => showTab("problems")}
            onClose={closeProblemsTab}
          />
        )}
      </div>
      <Toolbar onCloseWorkspace={onCloseWorkspace} />
      <ProblemsBanner />
      <main className="min-h-0 flex-1 overflow-auto">{activeTab === "board" ? <Board /> : <ProblemsView />}</main>
      {creating !== null && <NewIssueDialog key={creating} />}
    </div>
  )
}
