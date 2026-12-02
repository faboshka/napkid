import { MigratorError } from "../errors.ts"
import { counting, cursorAfter, errorsByItem, found, toTheEnd, uniqueBy, whole } from "./connection.ts"
import type { QueryVariables } from "./gh.ts"
import type { ApiContext } from "./graphql.ts"
import { ANSWERS, QUERIES, type TimelineEntryAnswer } from "./queries.ts"
import type { ExtractedField, ExtractedHistory, ExtractedProject, ExtractedStatusChange } from "./types.ts"

// The past of the items, as far as the migrator reads it (spec 18): the changes of status that the
// timeline of an issue has. It is optional information (spec 8.6): the project is read in full
// before any of this is asked, and nothing that goes wrong here ends a migration.

/**
 * The field whose changes GitHub records as changes of status: the one that every project has
 * under this name. A change says nothing about any other field, whatever that one is called.
 */
export const STATUS_FIELD = "Status"

/** Whether the changes of status that GitHub records are changes of this field. */
export function recordsChangesOf(field: ExtractedField | null): boolean {
  return field?.name === STATUS_FIELD
}

export interface HistoryContext extends ApiContext {
  /** Told after every page that brought an issue: for how many the question is settled, of how many. */
  readonly onIssues: (settled: number, total: number) => void
}

/**
 * When a change happened, for putting changes in order. A time that cannot be read counts as the
 * latest there is: it must never make an earlier change look like the last one.
 */
function moment(change: ExtractedStatusChange): number {
  const time = Date.parse(change.at)
  return Number.isNaN(time) ? Number.MAX_VALUE : time
}

/** GitHub writes no status as an empty text. */
const statusName = (text: string | null): string | null => (text === null || text === "" ? null : text)

/**
 * The changes of status on a timeline: those of this project, the oldest first, and how many belong
 * to other projects that hold the same issue (spec 18.3). An entry GitHub does not show is passed over.
 */
function changesOn(entries: readonly (TimelineEntryAnswer | null)[], projectId: string) {
  const changes = uniqueBy(
    entries.flatMap((entry) => (entry !== null && entry.kind === "status-change" ? [entry] : [])),
    (change) => change.id,
  )
  const own = changes
    .filter((change) => change.project?.id === projectId)
    .map(
      (change): ExtractedStatusChange => ({
        id: change.id,
        at: change.createdAt,
        from: statusName(change.previousStatus),
        to: statusName(change.status),
      }),
    )
  return { own: own.sort((a, b) => moment(a) - moment(b)), elsewhere: changes.length - own.length }
}

/**
 * Reads the changes of status of every issue of the project: each timeline to its end, and of what
 * is on it only what belongs to this project. Drafts are not asked, because a draft has no
 * timeline. A failure ends the reading and never the migration: the issues that were not reached
 * are named as not read, with the reason. Only a run that the user ended is passed on.
 */
export async function readHistory(context: HistoryContext, project: ExtractedProject): Promise<ExtractedHistory> {
  const { ask } = counting(context)
  const issues = new Map<string, string>()
  for (const item of project.items) {
    if (item.source.kind === "issue") {
      issues.set(item.projectItemId, `Issue ${item.source.repository}#${item.source.number}`)
    }
  }
  const changes = new Map<string, readonly ExtractedStatusChange[]>()
  const unread = new Map<string, string>()
  let ofOtherProjects = 0
  let failure: string | null = null
  let settled = 0
  if (issues.size === 0) {
    return { changes, unread, ofOtherProjects }
  }

  try {
    const cursors = new Set<string>()
    let cursor: string | null = null
    do {
      const variables: QueryVariables = cursor === null ? { project: project.id } : { project: project.id, cursor }
      const answer = await ask(QUERIES.projectHistory, variables, ANSWERS.projectHistory)
      const page = found(answer.data.node, "The project").items
      const errors = errorsByItem(answer.errors, "The changes of status")
      for (const [index, node] of page.nodes.entries()) {
        const what = issues.get(node.id)
        // Not an issue that is migrated, or one that a page brought before.
        if (what === undefined || changes.has(node.id) || unread.has(node.id)) {
          continue
        }
        const error = errors.get(index)
        const content = node.content
        if (error !== undefined || content === null || content.kind !== "issue") {
          unread.set(node.id, error ?? "GitHub no longer shows the issue behind the item.")
          continue
        }
        const entries = await toTheEnd(content.timelineItems, "changes of status", async (after) => {
          const more = await ask(
            QUERIES.issueStatusChanges,
            { issue: content.id, cursor: after },
            ANSWERS.issueStatusChanges,
          )
          return found(whole(more, what).node, what).timelineItems
        })
        const { own, elsewhere } = changesOn(entries, project.id)
        changes.set(node.id, own)
        ofOtherProjects += elsewhere
      }
      // A page of drafts and pull requests settles nothing, and says nothing.
      if (changes.size + unread.size > settled) {
        settled = changes.size + unread.size
        context.onIssues(settled, issues.size)
      }
      cursor = cursorAfter(page, cursors, "items")
    } while (cursor !== null)
  } catch (error) {
    if (!(error instanceof MigratorError) || error.code === "GH_CANCELLED" || error.code === "CANCELLED") {
      throw error
    }
    failure = error.message
  }

  for (const id of issues.keys()) {
    if (!changes.has(id) && !unread.has(id)) {
      unread.set(id, failure ?? "The item was no longer among those of the project when its changes were asked for.")
    }
  }
  return { changes, unread, ofOtherProjects }
}
