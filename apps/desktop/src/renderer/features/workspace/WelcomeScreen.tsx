import { FolderOpen, FolderPlus, X } from "lucide-react"
import { useAppStore } from "@/app/AppStoreContext"
import { useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import type { WorkspaceFlows } from "./use-workspace-flows"

/** What the window shows while no workspace is open (spec 12.1). */
export function WelcomeScreen({ flows }: { flows: WorkspaceFlows }) {
  const info = useAppStore((state) => state.info)
  const recent = useWorkspace((state) => state.recent)
  const forgetRecent = useWorkspace((state) => state.forgetRecent)

  return (
    <section aria-labelledby="welcome-title" className="mx-auto flex h-full max-w-xl flex-col justify-center gap-6 p-8">
      <div className="text-center">
        <h1 id="welcome-title" className="text-3xl font-semibold tracking-tight">
          napkid
        </h1>
        <p className="mt-2 text-muted-foreground">Offline Markdown Kanban. Your issues. Your files. Your board.</p>
      </div>
      <div className="flex justify-center gap-3">
        <Button onClick={() => void flows.startCreate()}>
          <FolderPlus aria-hidden="true" />
          Create workspace
        </Button>
        <Button variant="outline" onClick={() => void flows.startOpen()}>
          <FolderOpen aria-hidden="true" />
          Open workspace
        </Button>
      </div>
      {recent.length > 0 && (
        <nav aria-labelledby="recent-title">
          <h2 id="recent-title" className="mb-2 text-sm font-medium text-muted-foreground">
            Recent workspaces
          </h2>
          <ul className="flex flex-col gap-1">
            {recent.map((entry) => (
              <li key={entry.key} className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  className="h-auto flex-1 justify-between py-2 text-left"
                  onClick={() => void flows.open({ recentKey: entry.key })}
                >
                  <span dir="auto" className="truncate font-medium">
                    {entry.name}
                  </span>
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    {entry.parent === "" ? entry.folder : `${entry.parent} / ${entry.folder}`}
                  </span>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${entry.name} from the list`}
                  onClick={() => void forgetRecent(entry.key)}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {info !== null && <p className="text-center text-xs text-muted-foreground">Version {info.version}</p>}
    </section>
  )
}
