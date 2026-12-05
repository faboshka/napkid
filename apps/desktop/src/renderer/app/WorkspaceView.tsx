import { X } from "lucide-react"
import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Board } from "@/features/board/Board"
import { NewIssueDialog } from "@/features/board/NewIssueDialog"
import { Toolbar } from "@/features/board/Toolbar"
import { IssueView } from "@/features/issue/IssueView"
import { SidePanel } from "@/features/issue/SidePanel"
import { ArchiveNotice, ArchiveView, TrashView } from "@/features/lifecycle/StoredLists"
import { ProblemsBanner, ProblemsView } from "@/features/problems/Problems"
import { SettingsView } from "@/features/settings/SettingsView"
import { PendingChange } from "@/features/recovery/PendingChange"
import { RecoveredDrafts } from "@/features/recovery/RecoveredDrafts"
import { cn } from "@/lib/utils"
import { isDirty } from "@/stores/issue-store"
import { issueOfTab, issueTab, type ViewTab } from "@/stores/ui-store"
import { useIssues, useNavigation, useSettings, useUi, useWorkspace } from "./stores"

interface TabProps {
  readonly label: string
  readonly selected: boolean
  readonly unsaved?: boolean
  readonly onSelect: () => void
  readonly onClose?: () => void
}

function Tab({ label, selected, unsaved = false, onSelect, onClose }: TabProps) {
  return (
    // One box for a tab and its close button: the selection and the pointer color both of them
    // together. The two buttons inside have no color of their own under the pointer.
    <div
      className={cn(
        "group flex min-w-0 items-center rounded-md transition-colors",
        selected
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground focus-within:text-foreground",
      )}
    >
      <Button
        role="tab"
        aria-selected={selected}
        variant="ghost"
        size="sm"
        className={cn("max-w-56 min-w-0 hover:bg-transparent hover:text-inherit", onClose !== undefined && "pr-1.5")}
        onClick={onSelect}
        // The middle button closes a tab, as it does in browsers and editors.
        onAuxClick={(event) => {
          if (event.button === 1 && onClose !== undefined) {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <span dir="auto" className="truncate">
          {label}
        </span>
        {unsaved && (
          <span role="img" aria-label="unsaved changes" className="size-2 shrink-0 rounded-full bg-foreground" />
        )}
      </Button>
      {onClose !== undefined && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Close ${label}`}
          // It keeps its place while it is not shown, so a tab is as wide with it as without. It shows
          // for the pointer and for the focus alike: the keyboard must not land on a button nobody sees.
          className={cn(
            "mr-1 size-6 rounded-sm hover:bg-foreground/10 hover:text-inherit",
            !selected && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
          )}
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-3.5" />
        </Button>
      )}
    </div>
  )
}

/** The tab of an issue (spec 12.4): its ID and title, and a mark while its description has unsaved text. */
function IssueTab({ id, selected }: { id: number; selected: boolean }) {
  const navigation = useNavigation()
  const title = useWorkspace((state) => state.issues.find((issue) => issue.id === id)?.title)
  const lastKnown = useIssues((state) => state.entries[id]?.detail?.title)
  const unsaved = useIssues((state) => isDirty(state.entries[id]))
  const name = title ?? lastKnown
  return (
    <Tab
      label={name === undefined ? `#${id}` : `#${id} ${name}`}
      selected={selected}
      unsaved={unsaved}
      onSelect={() => navigation.openInTab(id)}
      onClose={() => void navigation.closeTab(id)}
    />
  )
}

const VIEW_TAB_LABELS: Readonly<Record<ViewTab, string>> = {
  problems: "Problems",
  archive: "Archive",
  trash: "Trash",
  settings: "Settings",
}

function isTextField(element: Element | null): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    (element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement ||
      element.isContentEditable)
  )
}

/**
 * An open workspace (spec 12.1, 12.2): the tab bar, and under it the board with its side panel, one of
 * the Problems, Archive, and Trash tabs, or the tab of an issue.
 */
export function WorkspaceView() {
  const activeTab = useUi((state) => state.activeTab)
  const viewTabs = useUi((state) => state.viewTabs)
  const issueTabs = useUi((state) => state.issueTabs)
  const panelIssue = useUi((state) => state.panelIssue)
  const showTab = useUi((state) => state.showTab)
  const settingsUnsaved = useSettings((state) => state.draft !== null)
  const creating = useUi((state) => state.newIssueStatus)
  const startNewIssue = useUi((state) => state.startNewIssue)
  const focusQuickFind = useUi((state) => state.focusQuickFind)
  const defaultStatus = useWorkspace((state) => state.workspace?.config.statuses.default)
  const panelUnsaved = useIssues((state) => panelIssue !== null && isDirty(state.entries[panelIssue]))
  const navigation = useNavigation()
  const activeIssue = issueOfTab(activeTab)

  // The shortcuts of spec 12.10.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // A key that something closer to the focus has dealt with, or that belongs to an open dialog.
      if (event.defaultPrevented || document.querySelector("dialog[open]") !== null) {
        return
      }
      if (event.key === "Escape") {
        // Leave the field first; with nothing focused, close the side panel if nothing in it is unsaved.
        if (isTextField(document.activeElement)) {
          document.activeElement.blur()
        } else if (activeTab === "board" && panelIssue !== null && !panelUnsaved) {
          void navigation.closePanel()
        }
        return
      }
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
      } else if (key === "s" || key === "enter") {
        event.preventDefault()
        void navigation.saveCurrent()
      } else if (key === "w") {
        event.preventDefault()
        void navigation.closeActiveTab()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [activeTab, panelIssue, panelUnsaved, defaultStatus, startNewIssue, focusQuickFind, navigation])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" aria-label="Views" className="flex items-center gap-1 overflow-x-auto border-b px-3 py-1">
        <Tab label="Board" selected={activeTab === "board"} unsaved={panelUnsaved} onSelect={() => showTab("board")} />
        {viewTabs.map((tab) => (
          <Tab
            key={tab}
            label={VIEW_TAB_LABELS[tab]}
            selected={activeTab === tab}
            unsaved={tab === "settings" && settingsUnsaved}
            onSelect={() => showTab(tab)}
            onClose={() => void navigation.closeViewTab(tab)}
          />
        ))}
        {issueTabs.map((id) => (
          <IssueTab key={id} id={id} selected={activeTab === issueTab(id)} />
        ))}
      </div>
      <PendingChange />
      {/* The toolbar acts on the board, so it shows with the board (spec 12.2). */}
      {activeTab === "board" && <Toolbar />}
      {activeIssue === null && (
        <>
          <ProblemsBanner />
          <ArchiveNotice />
          <RecoveredDrafts />
        </>
      )}
      {/* The board stays in place while another tab shows, so it is found as it was left. */}
      <div hidden={activeTab !== "board"} className="flex min-h-0 flex-1">
        <main className="min-h-0 min-w-0 flex-1 overflow-auto">
          <Board />
        </main>
        <SidePanel />
      </div>
      {activeTab === "problems" && (
        <main className="min-h-0 flex-1 overflow-auto">
          <ProblemsView />
        </main>
      )}
      {activeTab === "settings" && (
        <main className="min-h-0 flex-1 overflow-auto">
          <SettingsView />
        </main>
      )}
      {(activeTab === "archive" || activeTab === "trash") && (
        <main className="min-h-0 flex-1">{activeTab === "archive" ? <ArchiveView /> : <TrashView />}</main>
      )}
      {activeIssue !== null && (
        <main className="min-h-0 flex-1 overflow-auto">
          <IssueView key={activeIssue} id={activeIssue} variant="tab" />
        </main>
      )}
      {creating !== null && <NewIssueDialog key={creating} />}
    </div>
  )
}
