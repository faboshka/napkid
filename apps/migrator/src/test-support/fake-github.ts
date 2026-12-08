import type { GhOutput } from "../github/gh.ts"
import { output, type RecordingRunner, recordingRunner } from "./runner.ts"

// A GitHub that exists only in a test: it answers the queries of the migrator from a project that the
// test describes, in pages as small as the test wants them, the way `gh api graphql` would print them.

export interface FakeComment {
  readonly id: string
  readonly body: string
  readonly createdAt: string
  readonly lastEditedAt?: string
  /** Leave out for an author GitHub no longer knows. */
  readonly author?: string
}

/** A change of status on the timeline of an issue. */
export interface FakeStatusChange {
  readonly id: string
  readonly at: string
  /** Leave out for no status before. */
  readonly from?: string
  /** Leave out for a change that took the status away. */
  readonly to?: string
  /** The ID of the project it belongs to: that of the fake project unless said otherwise, null for one that is gone. */
  readonly project?: string | null
}

export type FakeValue =
  | { readonly kind: "single-select"; readonly fieldId: string; readonly optionId: string | null }
  | { readonly kind: "date"; readonly fieldId: string; readonly date: string | null }
  | { readonly kind: "text" }

export type FakeContent =
  | {
      readonly kind: "issue"
      readonly id: string
      readonly repository: string
      readonly number: number
      readonly title: string
      readonly body: string
      readonly author?: string
      readonly labels: readonly string[]
      readonly comments: readonly FakeComment[]
      /** In the order GitHub lists them. `null` stands for an entry that GitHub does not show. */
      readonly statusChanges?: readonly (FakeStatusChange | null)[]
    }
  | {
      readonly kind: "draft"
      readonly id: string
      readonly title: string
      readonly body: string
      readonly creator?: string
    }
  | { readonly kind: "pull-request"; readonly id: string; readonly repository: string; readonly number: number }
  | { readonly kind: "other"; readonly typename: string }

export interface FakeItem {
  readonly id: string
  readonly archived?: boolean
  readonly values?: readonly FakeValue[]
  /** Null for an item that GitHub does not show. */
  readonly content: FakeContent | null
}

export interface FakeField {
  readonly id: string
  readonly name: string
  readonly dataType: string
  readonly options?: readonly { readonly id: string; readonly name: string; readonly color: string }[]
}

export interface FakeProject {
  readonly ownerType: "user" | "organization"
  readonly owner: string
  readonly number: number
  readonly id: string
  readonly title: string
  readonly fields: readonly FakeField[]
  readonly items: readonly FakeItem[]
}

export interface FakeRequest {
  readonly name: string
  readonly variables: Readonly<Record<string, string>>
}

export interface FakeOptions {
  /** How many nodes a page holds, of every connection. */
  readonly pageSize?: number
  /** What a request costs, as GitHub reports it; null for a session that is not told. */
  readonly cost?: number | null
  /** Items that GitHub answers with an error instead of their content, by ID, with the message. */
  readonly unreadable?: Readonly<Record<string, string>>
  /** Items whose content comes with an error about a part of it, by ID, with the message. */
  readonly damaged?: Readonly<Record<string, string>>
  /** Issues whose timeline GitHub answers with an error, by the ID of the item, with the message. */
  readonly withoutHistory?: Readonly<Record<string, string>>
  /** Answers of the test's own, tried before the project is asked. The last argument is the document as it was sent. */
  readonly respond?: (request: FakeRequest, count: number, query: string) => GhOutput | null
}

export interface FakeGitHub extends RecordingRunner {
  readonly requests: FakeRequest[]
}

const CREATED = "2026-01-02T03:04:05Z"
const UPDATED = "2026-02-03T04:05:06Z"

function readRequest(args: readonly string[]): FakeRequest & { readonly query: string } {
  const variables: Record<string, string> = {}
  let query = ""
  for (let index = 4; index + 1 < args.length; index += 2) {
    const field = args[index + 1] ?? ""
    const equals = field.indexOf("=")
    const key = field.slice(0, equals)
    const value = field.slice(equals + 1)
    if (key === "query") {
      query = value
    } else {
      variables[key] = value
    }
  }
  return { name: /^query\s+([A-Za-z0-9_]+)/.exec(query)?.[1] ?? "", query, variables }
}

const ARCHIVED_STATES: readonly string[] = ["ARCHIVED", "NOT_ARCHIVED"]

/**
 * Which items of the project a query asks for. As GitHub does it: without the argument, the archived
 * ones are left out (docs/_internal/notes/2026-12-01-migrator-spike-second-runs.md).
 */
function archivedStatesAsked(query: string): readonly string[] {
  const asked = /\bitems\s*\([^)]*\barchivedStates:\s*\[([^\]]*)\]/.exec(query)?.[1]
  if (asked === undefined) {
    return ["NOT_ARCHIVED"]
  }
  const states = asked.split(/[\s,]+/).filter((state) => state !== "")
  const unknown = states.find((state) => !ARCHIVED_STATES.includes(state))
  if (unknown !== undefined) {
    throw new Error(`The fake GitHub does not know the archived state "${unknown}".`)
  }
  return states
}

export function fakeGitHub(project: FakeProject, options: FakeOptions = {}): FakeGitHub {
  const pageSize = options.pageSize ?? 100
  // GitHub counts a thing once, also when a test lets a page show it a second time.
  const count = (all: readonly { readonly id: string }[]) => new Set(all.map((one) => one.id)).size
  const cost = options.cost === undefined ? 1 : options.cost
  const unreadable = options.unreadable ?? {}
  const damaged = options.damaged ?? {}
  const requests: FakeRequest[] = []
  let remaining = 5000

  const page = <T>(all: readonly T[], cursor: string | undefined) => {
    const start = cursor === undefined ? 0 : Number(cursor)
    const nodes = all.slice(start, start + pageSize)
    const end = start + nodes.length
    return { pageInfo: { hasNextPage: end < all.length, endCursor: nodes.length === 0 ? null : String(end) }, nodes }
  }

  const actor = (login: string | undefined) => (login === undefined ? null : { login })

  const value = (one: FakeValue) => {
    if (one.kind === "single-select") {
      return { __typename: "ProjectV2ItemFieldSingleSelectValue", optionId: one.optionId, field: { id: one.fieldId } }
    }
    if (one.kind === "date") {
      return { __typename: "ProjectV2ItemFieldDateValue", date: one.date, field: { id: one.fieldId } }
    }
    return { __typename: "ProjectV2ItemFieldTextValue" }
  }
  const values = (item: FakeItem, cursor?: string) => page((item.values ?? []).map(value), cursor)

  const labels = (names: readonly string[], cursor?: string) =>
    page(
      names.map((name) => ({ id: `LA_${name}`, name })),
      cursor,
    )

  const comments = (all: readonly FakeComment[], cursor?: string) => ({
    totalCount: count(all),
    ...page(
      all.map((one) => ({
        id: one.id,
        body: one.body,
        createdAt: one.createdAt,
        lastEditedAt: one.lastEditedAt ?? null,
        url: `https://github.com/comment/${one.id}`,
        author: actor(one.author),
      })),
      cursor,
    ),
  })

  const timeline = (all: readonly (FakeStatusChange | null)[] | undefined, cursor?: string) =>
    page(
      (all ?? []).map((one) =>
        one === null
          ? null
          : {
              __typename: "ProjectV2ItemStatusChangedEvent",
              id: one.id,
              createdAt: one.at,
              previousStatus: one.from ?? "",
              status: one.to ?? "",
              project: one.project === null ? null : { id: one.project ?? project.id },
            },
      ),
      cursor,
    )

  const content = (item: FakeItem) => {
    const one = item.content
    if (one === null || unreadable[item.id] !== undefined) {
      return null
    }
    if (one.kind === "issue") {
      return {
        __typename: "Issue",
        id: one.id,
        number: one.number,
        title: one.title,
        body: one.body,
        url: `https://github.com/${one.repository}/issues/${one.number}`,
        createdAt: CREATED,
        updatedAt: UPDATED,
        author: actor(one.author),
        repository: { nameWithOwner: one.repository },
        labels: labels(one.labels),
        comments: comments(one.comments),
      }
    }
    if (one.kind === "draft") {
      return {
        __typename: "DraftIssue",
        id: one.id,
        title: one.title,
        body: one.body,
        createdAt: CREATED,
        updatedAt: UPDATED,
        creator: actor(one.creator),
      }
    }
    if (one.kind === "pull-request") {
      return {
        __typename: "PullRequest",
        id: one.id,
        number: one.number,
        url: `https://github.com/${one.repository}/pull/${one.number}`,
        repository: { nameWithOwner: one.repository },
      }
    }
    return { __typename: one.typename }
  }

  const issue = (id: string | undefined) => {
    for (const item of project.items) {
      if (item.content?.kind === "issue" && item.content.id === id) {
        return item.content
      }
    }
    return null
  }

  const answer = (request: FakeRequest, query: string): { data: Record<string, unknown>; errors?: unknown[] } => {
    const { name, variables } = request
    const cursor = variables.cursor
    const states = archivedStatesAsked(query)
    const listed = project.items.filter((item) => states.includes(item.archived === true ? "ARCHIVED" : "NOT_ARCHIVED"))
    if (name === "ProjectOfUser" || name === "ProjectOfOrganization") {
      const type = name === "ProjectOfUser" ? "user" : "organization"
      const found =
        type === project.ownerType && variables.login === project.owner && variables.number === String(project.number)
      if (!found) {
        return {
          data: { owner: null },
          errors: [
            { type: "NOT_FOUND", path: ["owner"], message: `Could not resolve to the ${type} ${variables.login}.` },
          ],
        }
      }
      const { id, number, title } = project
      const url = `https://github.com/${type === "user" ? "users" : "orgs"}/${project.owner}/projects/${number}`
      return { data: { owner: { projectV2: { id, number, title, url } } } }
    }
    if (name === "ProjectFields") {
      const nodes = project.fields.map((field) =>
        field.options === undefined
          ? { __typename: "ProjectV2Field", id: field.id, name: field.name, dataType: field.dataType }
          : { __typename: "ProjectV2SingleSelectField", ...field },
      )
      return { data: { node: variables.project === project.id ? { fields: page(nodes, cursor) } : null } }
    }
    if (name === "ProjectItems") {
      const items = page(listed, cursor)
      const errors = items.nodes.flatMap((item, index) => {
        const where = ["node", "items", "nodes", index, "content"]
        const whole = unreadable[item.id]
        const part = damaged[item.id]
        return [
          ...(whole === undefined ? [] : [{ type: "FORBIDDEN", path: where, message: whole }]),
          ...(part === undefined ? [] : [{ path: [...where, "comments", "nodes", 0, "author"], message: part }]),
        ]
      })
      const nodes = items.nodes.map((item) => ({
        id: item.id,
        isArchived: item.archived ?? false,
        fieldValues: values(item),
        content: content(item),
      }))
      const data = { node: { items: { totalCount: count(listed), pageInfo: items.pageInfo, nodes } } }
      return errors.length > 0 ? { data, errors } : { data }
    }
    if (name === "ProjectHistory") {
      const items = page(listed, cursor)
      const withoutHistory = options.withoutHistory ?? {}
      const errors = items.nodes.flatMap((item, index) => {
        const message = withoutHistory[item.id]
        const where = ["node", "items", "nodes", index, "content", "timelineItems"]
        return message === undefined ? [] : [{ path: where, message }]
      })
      const nodes = items.nodes.map((item) => {
        const one = item.content
        // As GitHub does it: what fails inside the content takes the whole content with it.
        if (one === null || withoutHistory[item.id] !== undefined) {
          return { id: item.id, content: null }
        }
        if (one.kind !== "issue") {
          const typename =
            one.kind === "draft" ? "DraftIssue" : one.kind === "pull-request" ? "PullRequest" : one.typename
          return { id: item.id, content: { __typename: typename } }
        }
        return {
          id: item.id,
          content: { __typename: "Issue", id: one.id, timelineItems: timeline(one.statusChanges) },
        }
      })
      const data = { node: variables.project === project.id ? { items: { pageInfo: items.pageInfo, nodes } } : null }
      return errors.length > 0 ? { data, errors } : { data }
    }
    if (name === "ItemFieldValues") {
      const item = project.items.find((one) => one.id === variables.item)
      return { data: { node: item === undefined ? null : { fieldValues: values(item, cursor) } } }
    }
    const found = issue(variables.issue)
    if (name === "IssueLabels") {
      return { data: { node: found === null ? null : { labels: labels(found.labels, cursor) } } }
    }
    if (name === "IssueComments") {
      return { data: { node: found === null ? null : { comments: comments(found.comments, cursor) } } }
    }
    if (name === "IssueStatusChanges") {
      return { data: { node: found === null ? null : { timelineItems: timeline(found.statusChanges, cursor) } } }
    }
    throw new Error(`The fake GitHub does not know the query "${name}".`)
  }

  const recording = recordingRunner((args) => {
    if (args[0] === "--version") {
      return output("gh version 0.0.0 (a fake)\n")
    }
    if (args[0] === "auth") {
      return output("")
    }
    const { query, ...request } = readRequest(args)
    requests.push(request)
    const own = options.respond?.(request, requests.filter((one) => one.name === request.name).length, query) ?? null
    if (own !== null) {
      return own
    }
    const body = answer(request, query)
    remaining -= cost ?? 0
    body.data.rateLimit = cost === null ? null : { cost, remaining }
    // As gh does: the answer is printed whole, and errors in it end the program with 1.
    return output(
      JSON.stringify(body),
      body.errors === undefined ? 0 : 1,
      body.errors === undefined ? "" : "gh: errors\n",
    )
  })
  return { ...recording, requests }
}
