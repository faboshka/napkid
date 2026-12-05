import { Ellipsis, Maximize2, X } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useApi, useIssues, useLifecycle, useNavigation, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Menu } from "@/components/ui/menu"
import { StoredIssueView } from "@/features/lifecycle/StoredIssue"
import { cn } from "@/lib/utils"
import { isDirty } from "@/stores/issue-store"
import { Attachments, referencesTo } from "./Attachments"
import { Description } from "./Description"
import { History } from "./History"
import { Metadata, TitleField } from "./Metadata"
import { Updates } from "./Updates"

function Notice(props: { children: React.ReactNode; onDismiss?: () => void }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive px-3 py-2 text-sm">
      <span className="flex-1">{props.children}</span>
      {props.onDismiss !== undefined && (
        <Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={props.onDismiss}>
          <X aria-hidden="true" />
        </Button>
      )}
    </p>
  )
}

/**
 * One issue (spec 12.5), in the side panel or in a tab. Both show the same functions and the same
 * state: everything comes from the issue store, by ID.
 */
export function IssueView({ id, variant }: { id: number; variant: "panel" | "tab" }) {
  const api = useApi()
  const navigation = useNavigation()
  const entry = useIssues((state) => state.entries[id])
  const dismissError = useIssues((state) => state.dismissError)
  const fail = useIssues((state) => state.fail)
  const config = useWorkspace((state) => state.workspace?.config)
  const workspaceId = useWorkspace((state) => state.workspace?.id ?? "")
  const loadAttachments = useIssues((state) => state.loadAttachments)
  const importFiles = useIssues((state) => state.importFiles)
  const insertText = useIssues((state) => state.insertText)
  const revealAttachment = useIssues((state) => state.revealAttachment)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const locate = useLifecycle((state) => state.locate)
  const stored = useLifecycle((state) => state.details[id])
  const loaded = entry?.detail != null
  const gone = entry?.unavailable?.kind === "gone"
  const listed = entry?.attachments ?? null
  const names = useMemo(() => (listed === null ? null : new Set(listed.map((attachment) => attachment.name))), [listed])

  useEffect(() => {
    if (loaded) {
      void loadAttachments(id)
    }
  }, [id, loaded, loadAttachments])

  // An issue that left the board may have gone to the archive or to the trash, by this window or by
  // automatic archiving. Then its place says so and offers the way back (spec 12.5).
  const unlocated = stored === undefined
  useEffect(() => {
    if (gone && unlocated) {
      void locate(id)
    }
  }, [id, gone, unlocated, locate])

  if (entry === undefined || config === undefined || (entry.detail === null && entry.unavailable === null)) {
    return <p className="p-4 text-sm text-muted-foreground">Loading issue #{id}...</p>
  }
  const { detail, unavailable } = entry
  const panelControls = variant === "panel" && (
    <>
      <Button variant="ghost" size="icon" aria-label="Open in a tab" onClick={() => navigation.openInTab(id)}>
        <Maximize2 aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Close the side panel"
        onClick={() => void navigation.closePanel()}
      >
        <X aria-hidden="true" />
      </Button>
    </>
  )
  if (gone && stored != null) {
    return (
      <div className={cn(variant === "tab" && "mx-auto max-w-6xl")}>
        {panelControls !== false && <div className="flex justify-end px-4 pt-2">{panelControls}</div>}
        {isDirty(entry) && (
          <p role="alert" className="mx-4 mt-2 rounded-md border border-destructive px-3 py-2 text-sm">
            Your unsaved text for this issue is kept as a draft and is offered again when the workspace is opened.
          </p>
        )}
        <StoredIssueView id={id} />
      </div>
    )
  }
  const unavailableText =
    unavailable === null
      ? null
      : unavailable.kind === "gone"
        ? `The file of issue #${id} is gone: another program deleted or moved it.`
        : unavailable.kind === "read-only"
          ? `${unavailable.message} It is listed under Problems, and this view is read-only until the file is fixed.`
          : unavailable.message
  const draftKept =
    unavailable !== null && isDirty(entry)
      ? " Your unsaved text is kept as a draft and is offered again when the workspace is opened."
      : ""

  async function openLink(url: string) {
    const result = await api.app.openExternalLink({ url }).catch(() => null)
    if (result === null || !result.ok) {
      fail(id, result?.error.message ?? "The link could not be opened.")
    }
  }

  /** Attaches dropped or pasted files and puts their references where the cursor is (spec 8.6). */
  async function attach(files: readonly File[]) {
    const added = await importFiles(id, files)
    if (added.length > 0) {
      insertText(id, referencesTo(added))
    }
  }

  const texts = {
    attachments: { workspaceId, issueId: id, names },
    onOpenLink: (url: string) => void openLink(url),
    onOpenAttachment: (name: string) => void revealAttachment(id, name),
  }

  async function act(action: "reveal" | "copyPath") {
    const result = await api.issues[action]({ id }).catch(() => null)
    if (result === null || !result.ok) {
      fail(id, result?.error.message ?? "The application did not answer.")
    }
  }

  const controls = (
    <div className="flex shrink-0 items-center">
      {detail !== null && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="More actions"
          aria-haspopup="menu"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            setMenu({ x: box.left, y: box.bottom + 4 })
          }}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      )}
      {panelControls}
    </div>
  )

  return (
    <article
      aria-label={`Issue ${id}`}
      className={cn("flex flex-col gap-4 p-4", variant === "tab" && "mx-auto max-w-6xl")}
      // In the capture phase, before the editor sees the event: it would insert a dropped file as text.
      onDragOverCapture={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault()
        }
      }}
      onDropCapture={(event) => {
        const files = [...event.dataTransfer.files]
        if (files.length > 0 && unavailable === null) {
          event.preventDefault()
          event.stopPropagation()
          void attach(files)
        }
      }}
      onPasteCapture={(event) => {
        const files = [...event.clipboardData.files]
        if (files.length > 0 && unavailable === null) {
          event.preventDefault()
          event.stopPropagation()
          void attach(files)
        }
      }}
    >
      {unavailableText !== null && (
        <Notice>
          {unavailableText}
          {draftKept}
        </Notice>
      )}
      {entry.error !== null && <Notice onDismiss={() => dismissError(id)}>{entry.error}</Notice>}
      {detail === null ? (
        <div className="flex justify-end">{controls}</div>
      ) : (
        <>
          <header className="flex items-start gap-2">
            <span className="shrink-0 pt-2 text-sm text-muted-foreground">#{id}</span>
            <TitleField id={id} detail={detail} disabled={unavailable !== null} />
            {controls}
          </header>
          <div className={cn("flex flex-col", variant === "tab" && "lg:grid lg:grid-cols-[minmax(0,1fr)_19rem]")}>
            {/* On a wide tab the fields form a sidebar beside the description (spec 12.4). A line parts
                the two: beside the text there, under the fields everywhere else. */}
            <div
              className={cn(
                "border-b pb-6",
                variant === "tab" && "lg:col-start-2 lg:row-start-1 lg:border-b-0 lg:border-l lg:pb-0 lg:pl-6",
              )}
            >
              <Metadata id={id} detail={detail} config={config} disabled={unavailable !== null} />
            </div>
            <div
              className={cn(
                "flex min-w-0 flex-col divide-y *:py-6 *:last:pb-0",
                variant === "tab" && "lg:col-start-1 lg:row-start-1 lg:pr-6 lg:*:first:pt-0",
              )}
            >
              <Description id={id} entry={entry} {...texts} />
              <Updates id={id} entry={entry} {...texts} />
              <Attachments id={id} entry={entry} />
              <History id={id} entry={entry} {...texts} />
            </div>
          </div>
        </>
      )}
      {menu !== null && (
        <Menu
          label={`Actions for issue ${id}`}
          position={menu}
          onClose={() => setMenu(null)}
          items={[
            // An issue whose file cannot be changed right now cannot be moved either.
            ...(unavailable === null
              ? [
                  { id: "archive", label: "Archive", onSelect: () => void navigation.sendAway(id, "archive") },
                  { id: "trash", label: "Move to trash", onSelect: () => void navigation.sendAway(id, "trash") },
                ]
              : []),
            { id: "reveal", label: "Reveal in file manager", onSelect: () => void act("reveal") },
            { id: "copy-path", label: "Copy file path", onSelect: () => void act("copyPath") },
          ]}
        />
      )}
    </article>
  )
}
