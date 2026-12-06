import type { IssueUpdate, UpdatesOrder } from "@napkid/contracts"
import { ArrowDownUp } from "lucide-react"
import { useAppStore } from "@/app/AppStoreContext"
import { useIssues, usePrompts, useUi } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { type IssueEntry, NEW_UPDATE, updateKey } from "@/stores/issue-store"
import { MarkdownRegion, type MarkdownRegionProps } from "./MarkdownRegion"

type Shared = Pick<MarkdownRegionProps, "attachments" | "onOpenLink" | "onOpenAttachment">

function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

function UpdateItem(props: { id: number; entry: IssueEntry; update: IssueUpdate } & Shared) {
  const { id, entry, update, ...shared } = props
  const startEditing = useIssues((state) => state.startEditing)
  const deleteUpdate = useIssues((state) => state.deleteUpdate)
  const restoreUpdate = useIssues((state) => state.restoreUpdate)
  const ask = usePrompts((state) => state.ask)
  const readOnly = entry.unavailable !== null
  const when = (
    <p className="text-xs text-muted-foreground">
      <time dateTime={update.at}>{formatTime(update.at)}</time>
      {update.deletedAt !== null ? " (deleted)" : update.editedAt !== null ? " (edited)" : ""}
    </p>
  )

  async function remove() {
    const choice = await ask({
      title: "Delete update",
      message:
        "The update is replaced by a note that it was deleted. Its text stays in the history of the issue, and the update can be restored.",
      actions: [
        { id: "keep", label: "Cancel", variant: "outline" },
        { id: "delete", label: "Delete", variant: "destructive" },
      ],
      cancel: "keep",
    })
    if (choice === "delete") {
      await deleteUpdate(id, update.id)
    }
  }

  if (update.deletedAt !== null) {
    // A tombstone (spec 8.5): the update is still in the list, and its text is in the history.
    return (
      <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3">
        <div>
          {when}
          <p className="text-sm text-muted-foreground italic">This update was deleted.</p>
        </div>
        <Button variant="outline" size="sm" disabled={readOnly} onClick={() => void restoreUpdate(id, update.id)}>
          Restore
        </Button>
      </li>
    )
  }
  return (
    <li className="rounded-md border p-3">
      <MarkdownRegion
        id={id}
        region={{ update: update.id }}
        entry={entry}
        saved={update.text}
        label="Update"
        switcher="editing"
        title={when}
        actions={
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={readOnly}
              onClick={() => startEditing(id, { update: update.id })}
            >
              Edit
            </Button>
            <Button variant="ghost" size="sm" disabled={readOnly} onClick={() => void remove()}>
              Delete
            </Button>
          </div>
        }
        {...shared}
      />
    </li>
  )
}

/**
 * Unsaved text for an update that another program took out of the file while it was being edited. There
 * is nothing left to save it into, so it stays readable until the user lets it go (INV-1).
 */
function RemovedUpdate({ id, updateId, text }: { id: number; updateId: string; text: string }) {
  const discardDraft = useIssues((state) => state.discardDraft)
  const ask = usePrompts((state) => state.ask)

  async function discard() {
    const choice = await ask({
      title: "Discard text",
      message: `Your text for the removed update of issue #${id} is not saved anywhere else. Discard it?`,
      actions: [
        { id: "keep", label: "Keep it", variant: "outline" },
        { id: "discard", label: "Discard", variant: "destructive" },
      ],
      cancel: "keep",
    })
    if (choice === "discard") {
      await discardDraft(id, { update: updateId })
    }
  }

  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive p-3 text-sm">
      <p>
        The update you were editing is no longer in the file: another program removed it. Your text is kept here until
        you discard it. Copy what you still need.
      </p>
      <textarea
        readOnly
        dir="auto"
        aria-label="Your text for the removed update"
        value={text}
        className="min-h-24 rounded-md border border-input bg-muted p-2 font-mono text-xs"
      />
      <div>
        <Button variant="outline" size="sm" onClick={() => void discard()}>
          Discard
        </Button>
      </div>
    </div>
  )
}

export const UPDATES_ORDER_NAMES: Readonly<Record<UpdatesOrder, string>> = {
  "oldest-first": "Oldest first",
  "newest-first": "Newest first",
}

/** The updates in the order they are shown. In the file they are oldest first (spec 8.5). */
export function inUpdatesOrder(updates: readonly IssueUpdate[], order: UpdatesOrder): readonly IssueUpdate[] {
  return order === "oldest-first" ? updates : updates.toReversed()
}

/**
 * The updates of an issue (spec 8.5, 12.5): each with Edit and Delete, a deleted one as a note with
 * Restore, and the editor for a new one where a new update lands, after the list when it is oldest
 * first and before it when it is newest first.
 *
 * The order is the preferred one of the application until somebody changes it here. That choice is for
 * this issue and lasts while it is open; nothing of it is stored.
 */
export function Updates({ id, entry, ...shared }: { id: number; entry: IssueEntry } & Shared) {
  const startEditing = useIssues((state) => state.startEditing)
  const preferred = useAppStore((state) => state.updatesOrder)
  const chosen = useUi((state) => state.updatesOrders[id])
  const setOrder = useUi((state) => state.setUpdatesOrder)
  if (entry.detail === null) {
    return null
  }
  const { updates } = entry.detail
  const order = chosen ?? preferred
  const other: UpdatesOrder = order === "oldest-first" ? "newest-first" : "oldest-first"
  const writing = entry.updateDrafts[updateKey(null)] !== undefined
  const removed = Object.entries(entry.updateDrafts).filter(
    ([key]) => key !== updateKey(null) && !updates.some((update) => update.id === key),
  )
  const newUpdate = (
    <MarkdownRegion
      id={id}
      region={NEW_UPDATE}
      entry={entry}
      saved=""
      label="New update"
      switcher="editing"
      saveLabel="Add update"
      title={writing ? <p className="text-xs font-medium text-muted-foreground">New update</p> : <span />}
      actions={
        <Button
          variant="outline"
          size="sm"
          disabled={entry.unavailable !== null}
          onClick={() => startEditing(id, NEW_UPDATE)}
        >
          Add an update
        </Button>
      }
      {...shared}
    />
  )
  return (
    <section aria-labelledby={`updates-title-${id}`} className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 id={`updates-title-${id}`} className="text-sm font-semibold">
          Updates
        </h3>
        {/* With fewer than two there is no order to change. */}
        {updates.length > 1 && (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            aria-label={`Order of updates: ${UPDATES_ORDER_NAMES[order]}`}
            title={`Show ${UPDATES_ORDER_NAMES[other].toLowerCase()}`}
            onClick={() => setOrder(id, other)}
          >
            <ArrowDownUp aria-hidden="true" />
            {UPDATES_ORDER_NAMES[order]}
          </Button>
        )}
      </div>
      {order === "newest-first" && newUpdate}
      {updates.length === 0 && !writing && <p className="text-sm text-muted-foreground">No updates yet.</p>}
      {updates.length > 0 && (
        <ol aria-label={`Updates, ${UPDATES_ORDER_NAMES[order].toLowerCase()}`} className="flex flex-col gap-2">
          {inUpdatesOrder(updates, order).map((update) => (
            <UpdateItem key={update.id} id={id} entry={entry} update={update} {...shared} />
          ))}
        </ol>
      )}
      {removed.map(([key, draft]) => (
        <RemovedUpdate key={key} id={id} updateId={key} text={draft.text} />
      ))}
      {order === "oldest-first" && newUpdate}
    </section>
  )
}
