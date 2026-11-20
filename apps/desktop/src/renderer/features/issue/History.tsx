import type { Revision, RevisionInfo, WorkspaceConfig } from "@napkid/contracts"
import { ChevronDown, ChevronRight, TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { useIssues, usePrompts, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { type IssueEntry, isDirty } from "@/stores/issue-store"
import { DiffView } from "./DiffView"
import { formatRevisionTime, isReorderOnly, SOURCE_LABELS, summarize } from "./history-model"
import { MarkdownPreview, type MarkdownPreviewProps } from "./MarkdownPreview"

// Attachments have no history: a reference in an old revision is shown with the file as it is now.
type Shared = Pick<MarkdownPreviewProps, "onOpenLink" | "attachments" | "onOpenAttachment">

/** What happened to the issue, newest first, from the metadata of its revisions alone (spec 9.4). */
function Activity({ revisions, config }: { revisions: readonly RevisionInfo[]; config: WorkspaceConfig }) {
  const [showMoves, setShowMoves] = useState(false)
  const moves = revisions.filter(isReorderOnly).length
  const shown = showMoves ? revisions : revisions.filter((revision) => !isReorderOnly(revision))
  return (
    <div className="flex flex-col gap-2">
      <ol aria-label="Activity, newest first" className="flex flex-col gap-1 text-sm">
        {shown.map((revision) => (
          <li key={revision.revision} className="flex gap-3">
            <time className="w-40 shrink-0 text-xs text-muted-foreground" dateTime={revision.timestamp ?? undefined}>
              {formatRevisionTime(revision.timestamp)}
            </time>
            <span dir="auto" className="min-w-0 flex-1">
              {summarize(revision, config)}
            </span>
          </li>
        ))}
      </ol>
      {moves > 0 && (
        <div>
          <Button variant="ghost" size="sm" aria-expanded={showMoves} onClick={() => setShowMoves(!showMoves)}>
            {showMoves ? "Hide" : "Show"} {moves} {moves === 1 ? "move" : "moves"} within a column
          </Button>
        </div>
      )}
    </div>
  )
}

/** What a snapshot holds, read-only: the fields, the description, and the updates as they were. */
function Snapshot({ revision, config, ...texts }: { revision: Revision; config: WorkspaceConfig } & Shared) {
  const { issue } = revision
  if (issue === null) {
    // Not an issue file: shown as the text it is.
    return (
      <pre dir="auto" className="overflow-auto rounded-md border bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
        {revision.markdown}
      </pre>
    )
  }
  const status = config.statuses.options.find((option) => option.id === issue.status)?.name ?? issue.status
  const priority =
    issue.priority === null
      ? null
      : (config.priorities.options.find((option) => option.id === issue.priority)?.name ?? issue.priority)
  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      <p dir="auto" className="text-base font-semibold">
        {issue.title}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Status</dt>
        <dd>{status}</dd>
        {priority !== null && (
          <>
            <dt className="text-muted-foreground">Priority</dt>
            <dd>{priority}</dd>
          </>
        )}
        {issue.dueDate !== null && (
          <>
            <dt className="text-muted-foreground">Due date</dt>
            <dd>{issue.dueDate}</dd>
          </>
        )}
        {issue.tags.length > 0 && (
          <>
            <dt className="text-muted-foreground">Tags</dt>
            <dd dir="auto">{issue.tags.join(", ")}</dd>
          </>
        )}
      </dl>
      {issue.description === "" ? (
        <p className="text-sm text-muted-foreground">No description.</p>
      ) : (
        <MarkdownPreview text={issue.description} {...texts} />
      )}
      {issue.updates.length > 0 && (
        <ol aria-label="Updates in this revision" className="flex flex-col gap-2">
          {issue.updates.map((update) => (
            <li key={update.id} className="rounded-md border p-2">
              <p className="text-xs text-muted-foreground">
                {formatRevisionTime(update.at)}
                {update.deletedAt !== null ? " (deleted)" : update.editedAt !== null ? " (edited)" : ""}
              </p>
              <MarkdownPreview text={update.text} {...texts} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** A value of a revision that the configuration no longer has, and what to restore with instead. */
interface Replacements {
  readonly status?: { readonly was: string; readonly use: string }
  readonly priority?: { readonly was: string; readonly use: string }
}

function Versions(props: { id: number; entry: IssueEntry; config: WorkspaceConfig } & Shared) {
  const { id, entry, config, ...texts } = props
  const getRevision = useIssues((state) => state.getRevision)
  const restoreRevision = useIssues((state) => state.restoreRevision)
  const ask = usePrompts((state) => state.ask)
  const revisions = entry.revisions ?? []
  const newest = revisions.at(-1)?.revision ?? 0
  const [selected, setSelected] = useState<number | null>(null)
  const [loaded, setLoaded] = useState<Revision | null>(null)
  const [mode, setMode] = useState<"preview" | "difference">("preview")
  const [compareWith, setCompareWith] = useState<number | null>(null)
  const [other, setOther] = useState<Revision | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [replacements, setReplacements] = useState<Replacements>({})
  const [busy, setBusy] = useState(false)
  const current = entry.detail?.version

  // The snapshot is read when its revision is chosen, and its hash is checked then (spec 9.2).
  useEffect(() => {
    let stale = false
    setLoaded(null)
    setReplacements({})
    if (selected === null) {
      return
    }
    void getRevision(id, selected).then((result) => {
      if (!stale) {
        setLoaded(result.ok ? result.data : null)
        setFailure(result.ok ? null : result.error.message)
      }
    })
    return () => {
      stale = true
    }
  }, [id, selected, getRevision])

  useEffect(() => {
    let stale = false
    setOther(null)
    if (compareWith === null || mode !== "difference") {
      return
    }
    void getRevision(id, compareWith).then((result) => {
      if (!stale) {
        setOther(result.ok ? result.data : null)
        setFailure(result.ok ? null : result.error.message)
      }
    })
    return () => {
      stale = true
    }
  }, [id, compareWith, mode, getRevision])

  function choose(revision: number) {
    setSelected(revision)
    setFailure(null)
    // Compared with the revision before it by default, or the one after it for the first.
    setCompareWith(
      revisions.find((entry) => entry.revision === revision - 1)?.revision ?? (revision < newest ? revision + 1 : null),
    )
  }

  async function restore(revision: Revision) {
    const choice = await ask({
      title: `Restore revision ${revision.revision}`,
      message:
        "The issue is set back to this revision: title, status, priority, due date, tags, description, and updates. That is recorded as a new revision. Nothing is removed from the history.",
      actions: [
        { id: "keep", label: "Cancel", variant: "outline" },
        { id: "restore", label: "Restore" },
      ],
      cancel: "keep",
    })
    if (choice !== "restore") {
      return
    }
    setBusy(true)
    const result = await restoreRevision(id, revision.revision, {
      ...(replacements.status === undefined ? {} : { status: replacements.status.use }),
      ...(replacements.priority === undefined
        ? {}
        : { priority: replacements.priority.use === "" ? null : replacements.priority.use }),
    })
    setBusy(false)
    if (result.ok) {
      setFailure(null)
      setReplacements({})
      return
    }
    setFailure(result.error.message)
    // A status or priority that is not configured any more has to be replaced by the user (spec 9.6).
    const details = result.error.details
    if (typeof details === "object" && details !== null && "field" in details && "value" in details) {
      const was = String(details.value)
      if (details.field === "status") {
        setReplacements({ ...replacements, status: { was, use: config.statuses.default } })
      } else if (details.field === "priority") {
        setReplacements({ ...replacements, priority: { was, use: "" } })
      }
    }
  }

  const [older, newer] =
    loaded !== null && other !== null
      ? loaded.revision < other.revision
        ? [loaded, other]
        : [other, loaded]
      : [null, null]
  const unsaved = isDirty(entry)

  return (
    <div className="flex flex-col gap-3">
      <ol aria-label="Versions, newest first" className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {[...revisions].reverse().map((revision) => (
          <li key={revision.revision}>
            <button
              type="button"
              // The parts stand side by side on screen; read out, they need the words between them.
              aria-label={`Revision ${revision.revision}, ${formatRevisionTime(revision.timestamp)}${
                revision.source === null ? "" : `, by ${SOURCE_LABELS[revision.source]}`
              }: ${summarize(revision, config)}${revision.damaged ? ". Damaged" : ""}`}
              aria-pressed={selected === revision.revision}
              className={cn(
                "flex w-full flex-wrap items-baseline gap-x-3 rounded-md border px-2 py-1 text-left text-sm outline-none",
                "hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
                selected === revision.revision && "bg-accent text-accent-foreground",
              )}
              onClick={() => choose(revision.revision)}
            >
              <span className="font-medium">Revision {revision.revision}</span>
              <span className="text-xs text-muted-foreground">
                {formatRevisionTime(revision.timestamp)}
                {revision.source === null ? "" : `, by ${SOURCE_LABELS[revision.source]}`}
              </span>
              <span dir="auto" className="min-w-0 flex-1">
                {summarize(revision, config)}
              </span>
              {revision.damaged && <span className="text-xs font-medium text-destructive">Damaged</span>}
            </button>
          </li>
        ))}
      </ol>

      {failure !== null && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}

      {loaded !== null && (
        <section aria-label={`Revision ${loaded.revision}`} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">
              Revision {loaded.revision}
              {loaded.revision === newest ? " (current)" : ""}
            </p>
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              aria-label="How to show the revision"
              value={mode}
              onValueChange={(next) => {
                if (next === "preview" || next === "difference") {
                  setMode(next)
                }
              }}
            >
              <ToggleGroupItem value="preview">Preview</ToggleGroupItem>
              <ToggleGroupItem value="difference" disabled={revisions.length < 2}>
                Difference
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {loaded.damaged && (
            <p role="alert" className="flex gap-2 rounded-md border border-destructive p-2 text-sm">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
              This revision is damaged: its content is not what was recorded when it was made, or its record cannot be
              read. It is shown as it is and cannot be restored.
            </p>
          )}

          {mode === "preview" ? (
            <Snapshot revision={loaded} config={config} {...texts} />
          ) : (
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm">
                Compare with
                <Select
                  className="h-8 w-auto"
                  value={compareWith ?? ""}
                  onChange={(event) => setCompareWith(event.target.value === "" ? null : Number(event.target.value))}
                >
                  {revisions
                    .filter((revision) => revision.revision !== loaded.revision)
                    .reverse()
                    .map((revision) => (
                      <option key={revision.revision} value={revision.revision}>
                        Revision {revision.revision}
                        {revision.revision === newest ? " (current)" : ""}
                      </option>
                    ))}
                </Select>
              </label>
              {older !== null && newer !== null && (
                <>
                  <p className="text-xs text-muted-foreground">
                    From revision {older.revision} to revision {newer.revision}. What revision {older.revision} had
                    instead is shown above each change.
                  </p>
                  {older.markdown === newer.markdown ? (
                    <p className="text-sm text-muted-foreground">The two revisions hold the same text.</p>
                  ) : (
                    <DiffView
                      before={older.markdown}
                      after={newer.markdown}
                      label={`Difference from revision ${older.revision} to revision ${newer.revision}`}
                    />
                  )}
                </>
              )}
            </div>
          )}

          {replacements.status !== undefined && (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              Status to restore with, in place of "{replacements.status.was}"
              <Select
                className="h-8 w-auto"
                value={replacements.status.use}
                onChange={(event) =>
                  setReplacements({
                    ...replacements,
                    status: { was: replacements.status?.was ?? "", use: event.target.value },
                  })
                }
              >
                {config.statuses.options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {replacements.priority !== undefined && (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              Priority to restore with, in place of "{replacements.priority.was}"
              <Select
                className="h-8 w-auto"
                value={replacements.priority.use}
                onChange={(event) =>
                  setReplacements({
                    ...replacements,
                    priority: { was: replacements.priority?.was ?? "", use: event.target.value },
                  })
                }
              >
                <option value="">No priority</option>
                {config.priorities.options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </Select>
            </label>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={busy || loaded.damaged || entry.unavailable !== null || unsaved || current === undefined}
              onClick={() => void restore(loaded)}
            >
              Restore this revision
            </Button>
            {unsaved && <span className="text-xs text-muted-foreground">Save or discard your unsaved text first.</span>}
          </div>
        </section>
      )}
    </div>
  )
}

/**
 * The history of an issue (spec 9.4 to 9.6): Activity from the metadata of its revisions, and Versions
 * with a preview, the difference between two of them, and Restore. It is read from disk only when the
 * user opens it.
 */
export function History({ id, entry, ...texts }: { id: number; entry: IssueEntry } & Shared) {
  const config = useWorkspace((state) => state.workspace?.config)
  const loadRevisions = useIssues((state) => state.loadRevisions)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<"activity" | "versions">("activity")

  useEffect(() => {
    if (open) {
      void loadRevisions(id)
    }
  }, [id, open, loadRevisions])

  if (config === undefined || entry.detail === null) {
    return null
  }
  const revisions = entry.revisions
  return (
    <section aria-labelledby={`history-title-${id}`} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`history-title-${id}`} className="text-sm font-semibold">
          <button
            type="button"
            aria-expanded={open}
            className="inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            onClick={() => setOpen(!open)}
          >
            {open ? (
              <ChevronDown aria-hidden="true" className="size-4" />
            ) : (
              <ChevronRight aria-hidden="true" className="size-4" />
            )}
            History
          </button>
        </h3>
        {open && (
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            aria-label="History view"
            value={view}
            onValueChange={(next) => {
              if (next === "activity" || next === "versions") {
                setView(next)
              }
            }}
          >
            <ToggleGroupItem value="activity">Activity</ToggleGroupItem>
            <ToggleGroupItem value="versions">Versions</ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>
      {open && revisions !== null && revisions.length === 0 && (
        <p className="text-sm text-muted-foreground">
          This issue has no history yet. Its file was written outside napkid; the first change records it.
        </p>
      )}
      {open && revisions !== null && revisions.length > 0 && view === "activity" && (
        <Activity revisions={[...revisions].reverse()} config={config} />
      )}
      {open && revisions !== null && revisions.length > 0 && view === "versions" && (
        <Versions id={id} entry={entry} config={config} {...texts} />
      )}
    </section>
  )
}
