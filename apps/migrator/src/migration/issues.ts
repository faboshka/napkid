import { isValidDueDate, normalizeTimestamp } from "@napkid/contracts"
import type { PopulateIssue, PopulateUpdate } from "@napkid/core"
import type {
  ExtractedComment,
  ExtractedHistory,
  ExtractedItem,
  ExtractedProject,
  GitHubSource,
} from "../github/types.ts"
import type { MappedConfiguration } from "../mapping/configuration.ts"
import type { FieldMapping } from "../mapping/fields.ts"
import { oneLine, tagOf } from "../mapping/names.ts"
import { hasRawHtml, storableText, type TextChange } from "./text.ts"

// The items of a project as the issues napkid gets (migrator spec 14 to 17, 19): what the core is
// asked to write, and beside each issue what was changed or filled in, for the report.

const TITLE_MAX = 200

export type FallbackTime = "created_at" | "updated_at" | "completed_at" | "archived_at"

/**
 * Where the time of completion of an issue in a completed status comes from (spec 18.5, 19.4): a
 * change of status on GitHub, or, for one of the other reasons, the time of the migration.
 */
export type Completion =
  | "change of status"
  /** The changes of status of the project were not read. */
  | "changes not read"
  /** A draft has no timeline on GitHub. */
  | "draft"
  /** The changes of this issue could not be read. */
  | "issue not read"
  /** GitHub has no change of status of this project for the issue. */
  | "no change"
  /** The last change went to another name than the status of the item has today. */
  | "another name"
  /** A change has a time that cannot be used, so that it is not known which one was the last. */
  | "unusable time"

export interface IssueNotes {
  /** The title as GitHub has it, when napkid's is another. */
  readonly fullTitle: string | null
  /** Labels that became another tag, or none (`to` null). */
  readonly labels: readonly { readonly from: string; readonly to: string | null }[]
  /** Where a text was changed so that napkid can store it: the description, or a comment by its ID. */
  readonly texts: readonly { readonly where: "description" | string; readonly changes: readonly TextChange[] }[]
  /** The item had no status, or one that the field does not have, and got the default (spec 12.4). */
  readonly defaultStatus: boolean
  /** Times that GitHub did not give and that are the time of the migration (spec 19.4). */
  readonly fallbackTimes: readonly FallbackTime[]
  /** Null for an issue that is not in a completed status. */
  readonly completion: Completion | null
  /** A date in the due date field that is no date napkid can keep. */
  readonly unusableDueDate: string | null
  readonly rawHtml: boolean
  readonly unknownAuthors: number
}

export interface PreparedIssue {
  readonly issue: PopulateIssue
  readonly projectItemId: string
  readonly source: GitHubSource
  readonly notes: IssueNotes
}

/** In the order of time; equal times fall in the order of the IDs, so that the order is always the same (spec 15.4, 17.2). */
function byTimeThenId<T>(time: (value: T) => string, id: (value: T) => string) {
  return (a: T, b: T): number => {
    const [first, second] = [time(a), time(b)]
    return first < second ? -1 : first > second ? 1 : id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0
  }
}

/** A login as it can stand on a marker: one line without a double quote. Null for one that cannot. */
function attributeValue(login: string): string | null {
  return login !== "" && !login.includes('"') && oneLine(login, 200) === login ? login : null
}

function updateOf(comment: ExtractedComment, migratedAt: string, notes: { texts: IssueNotes["texts"][number][] }) {
  const body = storableText(comment.body)
  if (body.changes.length > 0) {
    notes.texts.push({ where: comment.id, changes: body.changes })
  }
  // napkid has no author of an update: the name is kept on the marker and said in the text (spec 17.3).
  const login = comment.author === null ? null : oneLine(comment.author, 200)
  const line = login === null || login === "" ? "**Unknown author** on GitHub:" : `**@${login}** on GitHub:`
  const author = comment.author === null ? null : attributeValue(comment.author)
  const edited = comment.lastEditedAt === null ? null : normalizeTimestamp(comment.lastEditedAt)
  const update: PopulateUpdate = {
    id: comment.id,
    at: normalizeTimestamp(comment.createdAt) ?? migratedAt,
    editedAt: edited,
    attributes: author === null ? [] : [{ name: "author", value: author }],
    text: body.text.trim() === "" ? line : `${line}\n\n${body.text}`,
  }
  return update
}

/**
 * The time of completion of an item in a completed status, as far as GitHub has it (spec 18.5): the
 * time of its last change of status, when that change went to the name its status has today. Then
 * it is the way into that status. A status that was renamed since, or an item whose status was set
 * with no change on record, leaves the time open, and nothing is put in its place here.
 */
function completionOf(
  item: ExtractedItem,
  statusName: string | undefined,
  history: ExtractedHistory | null,
): { readonly at: string | null; readonly from: Completion } {
  const open = (from: Completion) => ({ at: null, from })
  if (history === null) {
    return open("changes not read")
  }
  if (item.source.kind === "draft") {
    return open("draft")
  }
  const changes = history.changes.get(item.projectItemId)
  if (changes === undefined) {
    return open("issue not read")
  }
  const last = changes.at(-1)
  if (last === undefined) {
    return open("no change")
  }
  // Which change was the last is known only when every time is: one that cannot be read could be it.
  const times = changes.map((change) => normalizeTimestamp(change.at))
  const at = times.at(-1) ?? null
  if (at === null || times.includes(null)) {
    return open("unusable time")
  }
  return last.to === statusName ? { at, from: "change of status" } : open("another name")
}

function sourceIdentity(item: ExtractedItem, fullTitle: string | null): Record<string, string | number> {
  const { source } = item
  const more = {
    ...(source.author === null ? {} : { author: source.author }),
    ...(fullTitle === null ? {} : { title: fullTitle }),
  }
  if (source.kind === "draft") {
    return { project_item_id: item.projectItemId, draft_issue_id: source.draftIssueId, ...more }
  }
  return {
    repository: source.repository,
    issue_number: source.number,
    issue_node_id: source.nodeId,
    project_item_id: item.projectItemId,
    url: source.url,
    ...more,
  }
}

/**
 * The issues of the new workspace, in the order they get their IDs: by time of creation, then by
 * the ID of the project item (spec 15.4). The first gets ID 1. `history` is what was read of the
 * changes of status, or null when they were not read.
 */
export function prepareIssues(
  project: ExtractedProject,
  fields: FieldMapping,
  configuration: MappedConfiguration,
  migratedAt: string,
  history: ExtractedHistory | null,
): PreparedIssue[] {
  const { config } = configuration
  const items = [...project.items].sort(
    byTimeThenId(
      (item) => normalizeTimestamp(item.createdAt) ?? migratedAt,
      (item) => item.projectItemId,
    ),
  )
  return items.map((item, index): PreparedIssue => {
    const fallbackTimes: FallbackTime[] = []
    const time = (key: FallbackTime, given: string): string => {
      const usable = normalizeTimestamp(given)
      if (usable === null) {
        fallbackTimes.push(key)
      }
      return usable ?? migratedAt
    }
    const createdAt = time("created_at", item.createdAt)
    const updatedAt = time("updated_at", item.updatedAt)

    const title = oneLine(item.title, TITLE_MAX) || "Untitled"
    const fullTitle = title === item.title ? null : item.title

    const chosen = item.fieldValues.find(
      (value) => value.kind === "single-select" && value.fieldId === fields.status?.id,
    )
    const mappedStatus =
      chosen?.kind === "single-select"
        ? configuration.statuses.find((one) => one.githubId === chosen.optionId)
        : undefined
    const status = mappedStatus?.id ?? config.statuses.default
    const category = config.statuses.options.find((option) => option.id === status)?.category
    const completion = category === "completed" ? completionOf(item, mappedStatus?.githubName, history) : null
    if (completion !== null && completion.at === null) {
      // GitHub does not say when the work was finished: the time of the migration stands in.
      fallbackTimes.push("completed_at")
    }
    if (item.archived) {
      // GitHub records no time of archiving.
      fallbackTimes.push("archived_at")
    }

    const rank = item.fieldValues.find(
      (value) => value.kind === "single-select" && value.fieldId === fields.priority?.id,
    )
    const priority =
      rank?.kind === "single-select"
        ? (configuration.priorities.find((one) => one.githubId === rank.optionId)?.id ?? null)
        : null

    const due = item.fieldValues.find((value) => value.kind === "date" && value.fieldId === fields.dueDate?.id)
    // The date as it is written, never a time read in a zone (spec 14.1).
    const dueText = due?.kind === "date" ? due.date : null
    const dueDate = dueText !== null && isValidDueDate(dueText.slice(0, 10)) ? dueText.slice(0, 10) : null

    const labels: IssueNotes["labels"][number][] = []
    const tags: string[] = []
    for (const label of item.labels) {
      const tag = tagOf(label)
      if (tag !== label) {
        labels.push({ from: label, to: tag === "" ? null : tag })
      }
      if (tag !== "" && !tags.includes(tag)) {
        tags.push(tag)
      }
    }

    const texts: IssueNotes["texts"][number][] = []
    const description = storableText(item.body)
    if (description.changes.length > 0) {
      texts.push({ where: "description", changes: description.changes })
    }
    const comments = [...item.comments].sort(
      byTimeThenId(
        (comment) => normalizeTimestamp(comment.createdAt) ?? migratedAt,
        (comment) => comment.id,
      ),
    )
    const updates = comments.map((comment) => updateOf(comment, migratedAt, { texts }))

    return {
      projectItemId: item.projectItemId,
      source: item.source,
      issue: {
        id: index + 1,
        title,
        status,
        priority,
        dueDate,
        tags,
        createdAt,
        updatedAt,
        completedAt: completion === null ? null : (completion.at ?? migratedAt),
        archivedAt: item.archived ? migratedAt : null,
        description: description.text,
        updates,
        extra: { github: sourceIdentity(item, fullTitle) },
        attachments: [],
      },
      notes: {
        fullTitle,
        labels,
        texts,
        defaultStatus: fields.status !== null && mappedStatus === undefined,
        fallbackTimes,
        completion: completion?.from ?? null,
        unusableDueDate: dueText !== null && dueDate === null ? dueText : null,
        rawHtml: hasRawHtml(item.body) || item.comments.some((comment) => hasRawHtml(comment.body)),
        unknownAuthors: item.comments.filter((comment) => comment.author === null).length,
      },
    }
  })
}
