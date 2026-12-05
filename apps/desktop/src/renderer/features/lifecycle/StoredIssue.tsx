import type { StoredIssueDetail, StoredLocation } from "@napkid/contracts"
import { X } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { useAppStore } from "@/app/AppStoreContext"
import { useApi, useLifecycle, usePrompts, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Dialog, DialogActions } from "@/components/ui/dialog"
import { Select } from "@/components/ui/input"
import { MarkdownPreview } from "@/features/issue/MarkdownPreview"
import { inUpdatesOrder } from "@/features/issue/Updates"
import { type MissingValue, missingValueOf, type Replacements } from "@/stores/lifecycle-store"

export function formatTime(timestamp: string | null): string {
  return timestamp === null
    ? "Unknown"
    : new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

const count = (number: number, one: string, many: string): string => `${number} ${number === 1 ? one : many}`

/** What a permanent deletion of one issue removes, in words (spec 8.11). */
export function deletionMessage(id: number, name: string, detail: StoredIssueDetail | null): string {
  if (detail === null) {
    return `"${name}" cannot be read as an issue. The file, its attachment folder, and the history of issue #${id} will be deleted for good. This cannot be undone.`
  }
  const attachments =
    detail.attachments.length === 0 ? "" : `, its ${count(detail.attachments.length, "attachment", "attachments")}`
  return `Issue #${id} "${detail.issue.title}" will be deleted for good: its file${attachments}, and its history of ${count(detail.revisions, "revision", "revisions")}. This cannot be undone.`
}

interface Waiting {
  readonly id: number
  readonly from: StoredLocation
  readonly missing: MissingValue
  readonly replacements: Replacements
}

function ReturnDialog(props: { waiting: Waiting; onChoose: (value: string | null) => void; onCancel: () => void }) {
  const { id, from, missing } = props.waiting
  const config = useWorkspace((state) => state.workspace?.config)
  const [value, setValue] = useState(missing.field === "status" ? (config?.statuses.default ?? "") : "")
  if (config === undefined) {
    return null
  }
  const action = from === "archive" ? "Unarchive" : "Restore"
  const options = missing.field === "status" ? config.statuses.options : config.priorities.options
  return (
    <Dialog title={`${action} issue #${id}`} onClose={props.onCancel}>
      <p className="text-sm">
        {missing.field === "status"
          ? `The status "${missing.value}" of this issue is not in the workspace any more. Choose the status it comes back with.`
          : `The priority "${missing.value}" of this issue is not in the workspace any more. Choose another one, or none.`}
      </p>
      <label className="mt-4 flex flex-col gap-1 text-sm font-medium">
        {missing.field === "status" ? "Status" : "Priority"}
        <Select value={value} onChange={(event) => setValue(event.target.value)}>
          {missing.field === "priority" && <option value="">No priority</option>}
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </Select>
      </label>
      <DialogActions>
        <Button variant="outline" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button onClick={() => props.onChoose(value === "" ? null : value)}>{action}</Button>
      </DialogActions>
    </Dialog>
  )
}

/**
 * Brings an issue back to the board, from the archive or from the trash. One click in the normal case
 * (spec 8.8). When its status or its priority is gone, the dialog asks for a replacement and the issue
 * stays where it is until it has one (spec 8.10).
 */
export function useBringBack(): { start: (id: number, from: StoredLocation) => Promise<boolean>; dialog: ReactNode } {
  const bringBack = useLifecycle((state) => state.bringBack)
  const [waiting, setWaiting] = useState<Waiting | null>(null)

  const attempt = useCallback(
    async (id: number, from: StoredLocation, replacements: Replacements): Promise<boolean> => {
      const result = await bringBack(id, from, replacements)
      const missing = result.ok ? null : missingValueOf(result.error)
      setWaiting(missing === null ? null : { id, from, missing, replacements })
      return result.ok
    },
    [bringBack],
  )
  const start = useCallback((id: number, from: StoredLocation) => attempt(id, from, {}), [attempt])

  const dialog =
    waiting === null ? null : (
      <ReturnDialog
        // A second question, for the other field, starts with its own default.
        key={`${waiting.id}:${waiting.missing.field}`}
        waiting={waiting}
        onCancel={() => setWaiting(null)}
        onChoose={(value) =>
          void attempt(
            waiting.id,
            waiting.from,
            waiting.missing.field === "status"
              ? { ...waiting.replacements, ...(value === null ? {} : { status: value }) }
              : { ...waiting.replacements, priority: value },
          )
        }
      />
    )
  return { start, dialog }
}

/** Asks before an issue is deleted for good, naming what will be lost (spec 8.11). */
export function useDeletePermanently(): (id: number, name: string) => Promise<void> {
  const locate = useLifecycle((state) => state.locate)
  const deletePermanently = useLifecycle((state) => state.deletePermanently)
  const ask = usePrompts((state) => state.ask)
  return useCallback(
    async (id, name) => {
      const choice = await ask({
        title: "Delete permanently",
        message: deletionMessage(id, name, await locate(id)),
        actions: [
          { id: "cancel", label: "Cancel", variant: "outline" },
          { id: "delete", label: "Delete permanently", variant: "destructive" },
        ],
        cancel: "cancel",
      })
      if (choice === "delete") {
        await deletePermanently(id)
      }
    },
    [ask, locate, deletePermanently],
  )
}

function Field(props: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{props.label}</dt>
      <dd dir="auto">{props.children}</dd>
    </>
  )
}

export interface StoredIssueViewProps {
  readonly id: number
  /** Present where the view is beside a list and can be put away. */
  readonly onClose?: () => void
}

/**
 * An archived or trashed issue (spec 12.5): everything it holds, read-only, with the way back to the
 * board. The same view serves the lists and a panel or tab whose issue has left the board.
 */
export function StoredIssueView({ id, onClose }: StoredIssueViewProps) {
  const api = useApi()
  const detail = useLifecycle((state) => state.details[id])
  const updatesOrder = useAppStore((state) => state.updatesOrder)
  const trash = useLifecycle((state) => state.trash)
  const fail = useLifecycle((state) => state.fail)
  const error = useLifecycle((state) => state.error)
  const dismissError = useLifecycle((state) => state.dismissError)
  const locate = useLifecycle((state) => state.locate)
  const forget = useLifecycle((state) => state.forget)
  const config = useWorkspace((state) => state.workspace?.config)
  const workspaceId = useWorkspace((state) => state.workspace?.id ?? "")
  const { start, dialog } = useBringBack()
  const deletePermanently = useDeletePermanently()
  const names = useMemo(() => new Set(detail?.attachments ?? []), [detail])
  const unknown = detail === undefined

  useEffect(() => {
    if (unknown) {
      void locate(id)
    }
  }, [id, unknown, locate])
  // The issue is kept only while a view shows it.
  useEffect(() => () => forget(id), [id, forget])

  if (detail === undefined || config === undefined) {
    return <p className="p-4 text-sm text-muted-foreground">Loading issue #{id}...</p>
  }
  if (detail === null) {
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Issue #{id} is not in the archive or in the trash, or its file cannot be read.
      </p>
    )
  }
  const { issue, location } = detail
  const archived = location === "archive"
  const status = config.statuses.options.find((option) => option.id === issue.status)
  const priority = config.priorities.options.find((option) => option.id === issue.priority)
  const missing = " (not in the workspace any more)"

  async function openLink(url: string) {
    const result = await api.app.openExternalLink({ url }).catch(() => null)
    if (result === null || !result.ok) {
      fail(result?.error.message ?? "The link could not be opened.")
    }
  }
  const texts = {
    attachments: { workspaceId, issueId: id, names },
    onOpenLink: (url: string) => void openLink(url),
  }

  return (
    <article aria-label={`Issue ${id}, ${archived ? "archived" : "in the trash"}`} className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
        <p role="status" className="min-w-0 flex-1">
          {archived
            ? "This issue is archived. It is read-only until it is back on the board."
            : "This issue is in the trash. It is read-only until it is restored."}
        </p>
        <Button size="sm" onClick={() => void start(id, location)}>
          {archived ? "Unarchive" : "Restore"}
        </Button>
        {archived ? (
          <Button variant="outline" size="sm" onClick={() => void trash(id, "archive")}>
            Move to trash
          </Button>
        ) : (
          <Button variant="destructive" size="sm" onClick={() => void deletePermanently(id, `Issue #${id}`)}>
            Delete permanently
          </Button>
        )}
        {onClose !== undefined && (
          <Button variant="ghost" size="icon" aria-label="Close the issue" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      {/* Beside a list, the list shows what went wrong. On its own, this view has to (INV-13). */}
      {onClose === undefined && error !== null && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive px-3 py-2 text-sm">
          <span className="flex-1">{error}</span>
          <Button variant="ghost" size="sm" onClick={dismissError}>
            Dismiss
          </Button>
        </p>
      )}
      <header className="flex items-baseline gap-2">
        <span className="shrink-0 text-sm text-muted-foreground">#{id}</span>
        <h3 dir="auto" className="min-w-0 text-base font-semibold break-words">
          {issue.title}
        </h3>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <Field label="Status">{status?.name ?? `${issue.status}${missing}`}</Field>
        {config.fields.priority.mode !== "off" && issue.priority !== null && (
          <Field label="Priority">{priority?.name ?? `${issue.priority}${missing}`}</Field>
        )}
        {config.fields.due_date.mode !== "off" && issue.dueDate !== null && (
          <Field label="Due date">{issue.dueDate}</Field>
        )}
        {config.fields.tags.mode !== "off" && issue.tags.length > 0 && (
          <Field label="Tags">{issue.tags.join(", ")}</Field>
        )}
        <Field label="Created">{formatTime(issue.createdAt)}</Field>
        <Field label="Updated">{formatTime(issue.updatedAt)}</Field>
        {issue.completedAt !== null && <Field label="Completed">{formatTime(issue.completedAt)}</Field>}
        {issue.archivedAt !== null && <Field label="Archived">{formatTime(issue.archivedAt)}</Field>}
        {issue.trashedAt !== null && <Field label="Moved to trash">{formatTime(issue.trashedAt)}</Field>}
        <Field label="History">{count(detail.revisions, "revision", "revisions")}</Field>
      </dl>
      <section aria-label="Description" className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">Description</h4>
        {issue.description.text === "" ? (
          <p className="text-sm text-muted-foreground">No description.</p>
        ) : (
          <MarkdownPreview text={issue.description.text} {...texts} />
        )}
      </section>
      {issue.updates.length > 0 && (
        <section aria-label="Updates" className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold">Updates</h4>
          <ol className="flex flex-col gap-2">
            {inUpdatesOrder(issue.updates, updatesOrder).map((update) => (
              <li key={update.id} className="rounded-md border p-3">
                <p className="mb-1 text-xs text-muted-foreground">
                  <time dateTime={update.at}>{formatTime(update.at)}</time>
                  {update.deletedAt !== null ? " (deleted)" : update.editedAt !== null ? " (edited)" : ""}
                </p>
                <MarkdownPreview text={update.text} {...texts} />
              </li>
            ))}
          </ol>
        </section>
      )}
      {detail.attachments.length > 0 && (
        <section aria-label="Attachments" className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold">Attachments</h4>
          <ul className="flex flex-col gap-1 text-sm">
            {detail.attachments.map((name) => (
              <li key={name} dir="auto">
                {name}
              </li>
            ))}
          </ul>
        </section>
      )}
      {dialog}
    </article>
  )
}
