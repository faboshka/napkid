import { MigratorError } from "../errors.ts"
import {
  type Ask,
  counting,
  cursorAfter,
  errorsByItem,
  found,
  incomplete,
  toTheEnd,
  uniqueBy,
  whole,
} from "./connection.ts"
import type { QueryVariables } from "./gh.ts"
import type { ApiContext } from "./graphql.ts"
import { type ProjectReference, projectUrl } from "./project-url.ts"
import { ANSWERS, type CommentAnswer, type FieldValueAnswer, type ItemAnswer, QUERIES } from "./queries.ts"
import type {
  ExtractedComment,
  ExtractedField,
  ExtractedFieldValue,
  ExtractedItem,
  ExtractedProject,
  SkippedItem,
} from "./types.ts"

export interface ExtractionContext extends ApiContext {
  /** Told after every page of items: how many are read, of how many. */
  readonly onItems: (read: number, total: number) => void
}

function fieldValues(values: readonly FieldValueAnswer[]): ExtractedFieldValue[] {
  const kept: ExtractedFieldValue[] = []
  for (const value of values) {
    if (value.kind === "single-select" && value.optionId !== null) {
      kept.push({ kind: "single-select", fieldId: value.fieldId, optionId: value.optionId })
    } else if (value.kind === "date" && value.date !== null) {
      kept.push({ kind: "date", fieldId: value.fieldId, date: value.date })
    }
  }
  return uniqueBy(kept, (value) => value.fieldId)
}

function comment(answer: CommentAnswer): ExtractedComment {
  return {
    id: answer.id,
    body: answer.body,
    createdAt: answer.createdAt,
    lastEditedAt: answer.lastEditedAt,
    author: answer.author?.login ?? null,
    url: answer.url,
  }
}

async function readItem(ask: Ask, node: ItemAnswer, error: string | null): Promise<ExtractedItem | SkippedItem> {
  const skipped = (reason: SkippedItem["reason"], detail: string): SkippedItem => ({
    projectItemId: node.id,
    archived: node.isArchived,
    reason,
    detail,
  })
  const content = node.content
  if (error !== null || content === null) {
    return skipped("inaccessible", error ?? "GitHub does not show this item to the signed-in account.")
  }
  if (content.kind === "pull-request") {
    return skipped("pull-request", content.url)
  }
  if (content.kind === "other") {
    return skipped("unsupported", content.typename)
  }

  const what =
    content.kind === "issue" ? `Issue ${content.repository.nameWithOwner}#${content.number}` : "A draft issue"
  const values = await toTheEnd(node.fieldValues, "field values", async (cursor) => {
    const answer = await ask(QUERIES.itemFieldValues, { item: node.id, cursor }, ANSWERS.itemFieldValues)
    return found(whole(answer, what).node, what).fieldValues
  })
  const shared = {
    projectItemId: node.id,
    archived: node.isArchived,
    title: content.title,
    body: content.body,
    createdAt: content.createdAt,
    updatedAt: content.updatedAt,
    fieldValues: fieldValues(values),
  }
  if (content.kind === "draft") {
    const source = { kind: "draft", draftIssueId: content.id, author: content.creator?.login ?? null } as const
    return { ...shared, labels: [], comments: [], source }
  }

  const labels = await toTheEnd(content.labels, "labels", async (cursor) => {
    const answer = await ask(QUERIES.issueLabels, { issue: content.id, cursor }, ANSWERS.issueLabels)
    return found(whole(answer, what).node, what).labels
  })
  let expected = content.comments.totalCount
  const comments = await toTheEnd(content.comments, "comments", async (cursor) => {
    const answer = await ask(QUERIES.issueComments, { issue: content.id, cursor }, ANSWERS.issueComments)
    const page = found(whole(answer, what).node, what).comments
    // A comment that is added or deleted in between shows here; the number of the last page counts.
    expected = page.totalCount
    return page
  })
  const read = uniqueBy(comments, (one) => one.id)
  if (read.length !== expected) {
    // Comments are required (spec 24.3): an issue is never imported as if these were all of them.
    throw incomplete(what, `${read.length} of its ${expected} comments were read. Run the migration again.`)
  }
  return {
    ...shared,
    labels: [...new Set(labels.map((label) => label.name))],
    comments: read.map(comment),
    source: {
      kind: "issue",
      repository: content.repository.nameWithOwner,
      number: content.number,
      nodeId: content.id,
      url: content.url,
      author: content.author?.login ?? null,
    },
  }
}

/**
 * Reads a project with everything of it that is migrated: its fields, and its items with their
 * field values, labels, and comments (spec 8). Every connection is read to its end, and what was
 * read is counted against what GitHub says there is. Nothing is written to GitHub.
 */
export async function extractProject(
  context: ExtractionContext,
  reference: ProjectReference,
): Promise<ExtractedProject> {
  const { ask, usage } = counting(context)

  const lookup = await ask(
    reference.ownerType === "user" ? QUERIES.projectOfUser : QUERIES.projectOfOrganization,
    { login: reference.owner, number: reference.number },
    ANSWERS.project,
  )
  const project = lookup.data.owner?.projectV2 ?? null
  if (project === null) {
    throw new MigratorError(
      "PROJECT_NOT_FOUND",
      `${projectUrl(reference)} is not a project that the session of the GitHub CLI can read. Check the address, and that the account has access to the project.`,
    )
  }
  whole(lookup, "The project")

  const fieldsOf = async (cursor: string | null) => {
    const variables = cursor === null ? { project: project.id } : { project: project.id, cursor }
    const answer = await ask(QUERIES.projectFields, variables, ANSWERS.projectFields)
    return found(whole(answer, "The fields of the project").node, "The project").fields
  }
  const fields: ExtractedField[] = uniqueBy(
    await toTheEnd(await fieldsOf(null), "fields", fieldsOf),
    (field) => field.id,
  )

  const items: ExtractedItem[] = []
  const skipped: SkippedItem[] = []
  const read = new Set<string>()
  const cursors = new Set<string>()
  let total: number
  let cursor: string | null = null
  do {
    const variables: QueryVariables = cursor === null ? { project: project.id } : { project: project.id, cursor }
    const answer = await ask(QUERIES.projectItems, variables, ANSWERS.projectItems)
    const page = found(answer.data.node, "The project").items
    const unreadable = errorsByItem(answer.errors, "The items of the project")
    for (const [index, node] of page.nodes.entries()) {
      // A page that is sent a second time brings nothing new (spec 15.3).
      if (read.has(node.id)) {
        continue
      }
      read.add(node.id)
      const item = await readItem(ask, node, unreadable.get(index) ?? null)
      if ("reason" in item) {
        skipped.push(item)
      } else {
        items.push(item)
      }
    }
    total = page.totalCount
    context.onItems(read.size, total)
    cursor = cursorAfter(page, cursors, "items")
  } while (cursor !== null)

  if (read.size !== total) {
    // Nothing that is cut short is accepted as the whole project (spec 8.4).
    throw incomplete("The project", `${read.size} of its ${total} items were read. Run the migration again.`)
  }

  return {
    id: project.id,
    number: project.number,
    title: project.title,
    url: project.url,
    owner: { type: reference.ownerType, login: reference.owner },
    fields,
    items,
    skipped,
    usage: { ...usage },
  }
}
