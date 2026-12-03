import type { IssueSummary, StatusOption, WorkspaceConfig } from "@napkid/contracts"

// The board as pure functions of the issue summaries (spec 8.4, 12.2, 12.7). Nothing here is stored:
// quick find, filters, and sorting are views of the session and never change a file.

/** In a filter: the issues that have no value for the field. */
export const NO_VALUE = ""

export type SortKey = "manual" | "priority" | "due" | "updated"

export interface BoardSort {
  readonly key: SortKey
  readonly reversed: boolean
}

export interface BoardView {
  readonly quickFind: string
  readonly priorities: readonly string[]
  readonly tags: readonly string[]
  readonly sort: BoardSort
}

export const MANUAL_ORDER: BoardSort = { key: "manual", reversed: false }

/** Manual order within a column: by rank as plain code units, unranked first, ties by ID (spec 8.4). */
export function compareManual(a: IssueSummary, b: IssueSummary): number {
  if (a.rank === null || b.rank === null) {
    return a.rank === b.rank ? a.id - b.id : a.rank === null ? -1 : 1
  }
  return a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id - b.id
}

/** Quick find: the title contains the text, or the text is the ID, written `42` or `#42` (spec 12.7). */
export function matchesQuickFind(issue: IssueSummary, text: string): boolean {
  const query = text.trim().toLowerCase()
  if (query === "") {
    return true
  }
  const id = /^#?([0-9]+)$/.exec(query)?.[1]
  return (id !== undefined && Number(id) === issue.id) || issue.title.toLowerCase().includes(query)
}

/** Filters: any of the chosen values within a field, all of the fields; a field that is off does not filter. */
export function matchesFilters(issue: IssueSummary, view: BoardView, config: WorkspaceConfig): boolean {
  const priorities = config.fields.priority.mode === "off" ? [] : view.priorities
  const tags = config.fields.tags.mode === "off" ? [] : view.tags
  const priorityFits = priorities.length === 0 || priorities.includes(issue.priority ?? NO_VALUE)
  const tagFits =
    tags.length === 0 ||
    (issue.tags.length === 0 ? tags.includes(NO_VALUE) : issue.tags.some((tag) => tags.includes(tag)))
  return priorityFits && tagFits
}

/** True while the board shows something other than the full manual order: then cards cannot be dragged (spec 8.4). */
export function isArranged(view: BoardView): boolean {
  return (
    view.quickFind.trim() !== "" || view.priorities.length > 0 || view.tags.length > 0 || view.sort.key !== "manual"
  )
}

function compareBy(sort: BoardSort, config: WorkspaceConfig): (a: IssueSummary, b: IssueSummary) => number {
  const direction = sort.reversed ? -1 : 1
  const order = new Map(config.priorities.options.map((option, position) => [option.id, position]))
  // Each key gives a number where smaller comes first in the default direction, or null for "no value".
  const key = (issue: IssueSummary): number | string | null => {
    switch (sort.key) {
      case "priority": {
        const position = issue.priority === null ? undefined : order.get(issue.priority)
        return position === undefined ? null : -position
      }
      case "due":
        return issue.dueDate
      case "updated":
        return -Date.parse(issue.updatedAt)
      default:
        return 0
    }
  }
  return (a, b) => {
    const left = key(a)
    const right = key(b)
    if (left === null || right === null) {
      // Issues without a value come last, whichever way the sort runs.
      return left === right ? compareManual(a, b) : left === null ? 1 : -1
    }
    return left < right ? -direction : left > right ? direction : compareManual(a, b)
  }
}

export interface BoardColumn {
  readonly status: StatusOption
  /** The issues to show, in the order to show them. */
  readonly issues: readonly IssueSummary[]
}

/** The columns of the board in configured order, with the issues that the view lets through. */
export function boardColumns(issues: readonly IssueSummary[], config: WorkspaceConfig, view: BoardView): BoardColumn[] {
  const compare = view.sort.key === "manual" ? compareManual : compareBy(view.sort, config)
  return config.statuses.options.map((status) => ({
    status,
    issues: issues
      .filter(
        (issue) =>
          issue.status === status.id && matchesQuickFind(issue, view.quickFind) && matchesFilters(issue, view, config),
      )
      .sort(compare),
  }))
}

/**
 * The columns with the list of a column taken from `previous` when it holds the same issues in the
 * same order there. A column that did not change is then handed the very list it had, and need not be
 * drawn again.
 */
export function keepUnchangedLists(previous: readonly BoardColumn[], next: readonly BoardColumn[]): BoardColumn[] {
  const before = new Map(previous.map((column) => [column.status.id, column.issues]))
  return next.map((column) => {
    const kept = before.get(column.status.id)
    const unchanged =
      kept !== undefined &&
      kept.length === column.issues.length &&
      kept.every((issue, position) => issue === column.issues[position])
    return unchanged ? { status: column.status, issues: kept } : column
  })
}

/** The tags in use on the board, sorted without regard to case (spec 7.6). */
export function knownTags(issues: readonly IssueSummary[]): string[] {
  return [...new Set(issues.flatMap((issue) => issue.tags))].sort(
    (a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), "en") || (a < b ? -1 : 1),
  )
}

/** Today's date in the local time zone, as `YYYY-MM-DD`. A due date has no zone and is compared as text (spec 6.3). */
export function localToday(now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, "0")
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Overdue: the due date has passed and the issue is not in a completed status (spec 12.3). */
export function isOverdue(issue: IssueSummary, config: WorkspaceConfig, today: string): boolean {
  const category = config.statuses.options.find((option) => option.id === issue.status)?.category
  return issue.dueDate !== null && issue.dueDate < today && category !== "completed"
}

/** The cards directly above and below a position in a column that does not contain the moved card. */
export function neighborsAt(
  column: readonly number[],
  position: number,
): { previousId: number | null; nextId: number | null } {
  return { previousId: column[position - 1] ?? null, nextId: column[position] ?? null }
}

/** Which fields a card shows, by the configuration (spec 7.3, 12.3). */
export function showsOnCard(config: WorkspaceConfig, field: "priority" | "due_date" | "tags"): boolean {
  const setting = config.fields[field]
  return setting.mode !== "off" && setting.visibility === "card_and_details"
}
