import { Archive, CircleAlert, type LucideIcon, RefreshCw, Settings, Trash2 } from "lucide-react"
import { useLifecycle, useUi, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import type { ViewTab } from "@/stores/ui-store"

const VIEWS: ReadonlyArray<readonly [ViewTab, string, LucideIcon]> = [
  ["archive", "Archive", Archive],
  ["trash", "Trash", Trash2],
  ["settings", "Settings", Settings],
]

/**
 * What belongs to the workspace as a whole (spec 12.1): the way to its Archive, Trash, Settings, and
 * Problems, Refresh, and closing it. It sits in the header beside the name of the workspace, on every
 * tab, so that the toolbar under the tabs holds only what acts on the board.
 */
export function WorkspaceActions({ onCloseWorkspace }: { onCloseWorkspace: () => void }) {
  const problemCount = useWorkspace((state) => state.problems.length)
  const refresh = useWorkspace((state) => state.refresh)
  const reloadStored = useLifecycle((state) => state.reload)
  const showTab = useUi((state) => state.showTab)
  const quiet = "text-muted-foreground"
  return (
    <div className="flex shrink-0 items-center gap-1">
      {problemCount > 0 && (
        <Button variant="outline" size="sm" className="mr-1" onClick={() => showTab("problems")}>
          <CircleAlert aria-hidden="true" className="text-destructive" />
          Problems ({problemCount})
        </Button>
      )}
      {VIEWS.map(([tab, label, Icon]) => (
        <Button key={tab} variant="ghost" size="sm" className={quiet} title={label} onClick={() => showTab(tab)}>
          <Icon aria-hidden="true" />
          {/* On a narrow window the picture alone is left; the name stays for assistive technology. */}
          <span className="max-lg:sr-only">{label}</span>
        </Button>
      ))}
      <Button
        variant="ghost"
        size="icon"
        className={quiet}
        aria-label="Refresh"
        title="Refresh"
        onClick={() => {
          // Refresh looks at the folder anew: the board, and the archive and the trash where they show.
          void refresh()
          reloadStored()
        }}
      >
        <RefreshCw aria-hidden="true" />
      </Button>
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
      <Button variant="ghost" size="sm" className={quiet} onClick={onCloseWorkspace}>
        Close workspace
      </Button>
    </div>
  )
}
