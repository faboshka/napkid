import { useAppStore } from "@/app/AppStoreContext"

/** Placeholder for the welcome screen of spec 12.1. Creating and opening workspaces arrives with the board. */
export function WelcomeScreen() {
  const info = useAppStore((state) => state.info)

  return (
    <section
      aria-labelledby="welcome-title"
      className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center"
    >
      <h1 id="welcome-title" className="text-3xl font-semibold tracking-tight">
        napkid
      </h1>
      <p className="text-muted-foreground">Offline Markdown Kanban. Your issues. Your files. Your board.</p>
      <p className="text-sm text-muted-foreground">
        No workspace is open. Workspaces are not available in this build yet.
      </p>
      {info !== null && <p className="text-xs text-muted-foreground">Version {info.version}</p>}
    </section>
  )
}
