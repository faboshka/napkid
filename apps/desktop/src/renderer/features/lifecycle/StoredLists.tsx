import type { StoredIssue, StoredLocation } from "@napkid/contracts"
import { useEffect } from "react"
import { useLifecycle, usePrompts, useUi, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatSize } from "@/features/issue/Attachments"
import { cn } from "@/lib/utils"
import { formatTime, StoredIssueView, useBringBack, useDeletePermanently } from "./StoredIssue"

const TEXTS = {
  archive: {
    title: "Archive",
    about:
      "Archived issues are off the board and kept for as long as you like. They stay in step with the workspace: bring one back with Unarchive.",
    empty: "Nothing is archived.",
    when: "Archived",
    find: "Find in the archive",
    none: "Nothing in the archive matches.",
  },
  trash: {
    title: "Trash",
    about:
      "Issues in the trash stay here until you delete them. Nothing is ever deleted automatically. Restore brings an issue back to the board.",
    empty: "The trash is empty.",
    when: "Moved to trash",
    find: "Find in the trash",
    none: "Nothing in the trash matches.",
  },
} as const

const timeOf = (row: StoredIssue, location: StoredLocation): string | null =>
  location === "archive" ? row.archivedAt : row.trashedAt

/** Newest first; rows without a time, which are files that cannot be read, last. */
function inOrder(rows: readonly StoredIssue[], location: StoredLocation): StoredIssue[] {
  return [...rows].sort((a, b) => {
    const [first, second] = [timeOf(a, location), timeOf(b, location)]
    if (first === second) {
      return a.id - b.id
    }
    if (first === null || second === null) {
      return first === null ? 1 : -1
    }
    return first < second ? 1 : -1
  })
}

/**
 * The search of a list (spec 12.8), which is quick find for what is off the board: the title contains
 * the text, or the text is the ID, written `42` or `#42`. A file that cannot be read has no title, and
 * is found by its name.
 */
export function matchesStoredFind(row: StoredIssue, text: string): boolean {
  const query = text.trim().toLowerCase()
  if (query === "") {
    return true
  }
  const id = /^#?([0-9]+)$/.exec(query)?.[1]
  return (id !== undefined && Number(id) === row.id) || (row.title ?? row.name).toLowerCase().includes(query)
}

/** The name napkid gives the file of an issue. Only a file under that name is one it can act on. */
const canonicalName = (id: number): string => `${String(id).padStart(6, "0")}.md`

function Usage() {
  const usage = useLifecycle((state) => state.usage)
  if (usage === null) {
    return null
  }
  const parts: ReadonlyArray<readonly [string, string]> = [
    ["Issues", String(usage.count)],
    ["Markdown", formatSize(usage.markdownBytes)],
    ["History", formatSize(usage.historyBytes)],
    ["Attachments", formatSize(usage.attachmentBytes)],
    ["Total", formatSize(usage.totalBytes)],
  ]
  return (
    <dl aria-label="Storage used by the trash" className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
      {parts.map(([label, value]) => (
        <div key={label} className="flex gap-1.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The Archive tab and the Trash tab (spec 8.8, 8.10, 12.8): a list that is read from disk when the tab
 * opens and on Refresh, with the actions of each row, and the issue of the selected row in full beside it.
 * A find box narrows the list; the issue beside it stays while its row is not among what was found.
 */
function StoredList({ location }: { location: StoredLocation }) {
  const rows = useLifecycle((state) => state.lists[location])
  const selected = useLifecycle((state) => state.selected[location])
  const usage = useLifecycle((state) => state.usage)
  const error = useLifecycle((state) => state.error)
  const loadList = useLifecycle((state) => state.loadList)
  const loadUsage = useLifecycle((state) => state.loadUsage)
  const release = useLifecycle((state) => state.release)
  const select = useLifecycle((state) => state.select)
  const trash = useLifecycle((state) => state.trash)
  const emptyTrash = useLifecycle((state) => state.emptyTrash)
  const dismissError = useLifecycle((state) => state.dismissError)
  const config = useWorkspace((state) => state.workspace?.config)
  const ask = usePrompts((state) => state.ask)
  const find = useUi((state) => state.storedFind[location])
  const setFind = useUi((state) => state.setStoredFind)
  const { start, dialog } = useBringBack()
  const deletePermanently = useDeletePermanently()
  const texts = TEXTS[location]
  const titleId = `${location}-title`

  useEffect(() => {
    void loadList(location)
    if (location === "trash") {
      void loadUsage()
    }
    // A list that is not on screen is not kept: the folder is read only while its view is open (spec 5.1).
    return () => release(location)
  }, [location, loadList, loadUsage, release])

  async function empty() {
    const size = usage === null ? "" : ` (${formatSize(usage.totalBytes)})`
    const number = rows?.filter((row) => row.name === canonicalName(row.id)).length ?? 0
    const choice = await ask({
      title: "Empty trash",
      message: `${number === 1 ? "The 1 issue" : `All ${number} issues`} in the trash will be deleted for good, with attachments and history${size}. This cannot be undone.`,
      actions: [
        { id: "cancel", label: "Cancel", variant: "outline" },
        { id: "empty", label: "Empty trash", variant: "destructive" },
      ],
      cancel: "cancel",
    })
    if (choice === "empty") {
      await emptyTrash()
    }
  }

  const ordered = rows === null ? [] : inOrder(rows, location)
  const found = ordered.filter((row) => matchesStoredFind(row, find))
  const shown =
    selected !== null && ordered.some((row) => row.id === selected && row.problem === null) ? selected : null
  const statusName = (status: string | null): string =>
    status === null ? "" : (config?.statuses.options.find((option) => option.id === status)?.name ?? status)

  return (
    <div className="flex h-full min-h-0">
      <section aria-labelledby={titleId} className="min-w-0 flex-1 overflow-auto p-6">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 id={titleId} className="flex-1 text-lg font-semibold">
            {texts.title}
          </h2>
          {location === "trash" && (
            <Button variant="destructive" size="sm" disabled={ordered.length === 0} onClick={() => void empty()}>
              Empty trash
            </Button>
          )}
        </div>
        <p className="mb-4 text-sm text-muted-foreground">{texts.about}</p>
        {error !== null && (
          <p
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-md border border-destructive px-3 py-2 text-sm"
          >
            <span className="flex-1">{error}</span>
            <Button variant="ghost" size="sm" onClick={dismissError}>
              Dismiss
            </Button>
          </p>
        )}
        {location === "trash" && <Usage />}
        {rows === null ? (
          <p className="text-sm text-muted-foreground">Loading...</p>
        ) : ordered.length === 0 ? (
          <p className="text-sm text-muted-foreground">{texts.empty}</p>
        ) : (
          <>
            <div className="mb-3 flex items-center gap-3">
              <Input
                type="search"
                aria-label={texts.find}
                placeholder="Find by title or #ID"
                className="h-8 w-64"
                value={find}
                onChange={(event) => setFind(location, event.target.value)}
              />
              {find.trim() !== "" && (
                <p role="status" className="text-sm text-muted-foreground">
                  {found.length === 0 ? texts.none : `${found.length} of ${ordered.length}`}
                </p>
              )}
            </div>
            {found.length > 0 && (
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      ID
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Title
                    </th>
                    {location === "archive" && (
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Status
                      </th>
                    )}
                    <th scope="col" className="py-2 pr-3 font-medium">
                      {texts.when}
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {found.map((row) => (
                    <tr
                      key={row.name}
                      aria-selected={shown === row.id && row.problem === null}
                      className={cn("border-b align-top", shown === row.id && row.problem === null && "bg-accent")}
                    >
                      <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">#{row.id}</td>
                      <td className="py-2 pr-3">
                        {row.problem === null ? (
                          <button
                            type="button"
                            dir="auto"
                            className="rounded-sm text-left font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            onClick={() => select(location, row.id)}
                          >
                            {row.title}
                          </button>
                        ) : (
                          <>
                            <code className="font-semibold">{row.name}</code>
                            <p className="text-destructive">{row.problem}</p>
                          </>
                        )}
                      </td>
                      {location === "archive" && <td className="py-2 pr-3">{statusName(row.status)}</td>}
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {row.problem === null ? formatTime(timeOf(row, location)) : ""}
                      </td>
                      <td className="py-1">
                        <div className="flex flex-wrap justify-end gap-1">
                          {row.problem === null && (
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={`${location === "archive" ? "Unarchive" : "Restore"} issue ${row.id}`}
                              onClick={() => void start(row.id, location)}
                            >
                              {location === "archive" ? "Unarchive" : "Restore"}
                            </Button>
                          )}
                          {location === "archive" && row.problem === null && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Move issue ${row.id} to the trash`}
                              onClick={() => void trash(row.id, "archive")}
                            >
                              Move to trash
                            </Button>
                          )}
                          {/* A file that cannot be read can still be deleted, as long as its name says which issue it is. */}
                          {location === "trash" && row.name === canonicalName(row.id) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete issue ${row.id} permanently`}
                              onClick={() => void deletePermanently(row.id, row.name)}
                            >
                              Delete permanently
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>
      {shown !== null && (
        <aside
          aria-label={location === "archive" ? "Archived issue" : "Trashed issue"}
          className="w-[min(32rem,45%)] shrink-0 overflow-auto border-l"
        >
          <StoredIssueView key={shown} id={shown} onClose={() => select(location, null)} />
        </aside>
      )}
      {dialog}
    </div>
  )
}

export function ArchiveView() {
  return <StoredList location="archive" />
}

export function TrashView() {
  return <StoredList location="trash" />
}

/**
 * Says that completed issues were archived automatically (spec 8.9). It does not interrupt anything:
 * it sits above the board until it is dismissed or followed to the Archive tab.
 */
export function ArchiveNotice() {
  const archived = useLifecycle((state) => state.autoArchived)
  const dismiss = useLifecycle((state) => state.dismissAutoArchived)
  const showTab = useUi((state) => state.showTab)
  if (archived.length === 0) {
    return null
  }
  return (
    <section aria-label="Automatic archiving" className="flex items-center gap-3 border-b px-3 py-2 text-sm">
      <span role="status">
        {archived.length === 1
          ? "1 completed issue was archived automatically."
          : `${archived.length} completed issues were archived automatically.`}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          dismiss()
          showTab("archive")
        }}
      >
        View archive
      </Button>
      <span className="flex-1" />
      <Button variant="ghost" size="sm" onClick={dismiss}>
        Dismiss
      </Button>
    </section>
  )
}
