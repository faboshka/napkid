import { z } from "zod"
import { defineQuery } from "./gh.ts"

// Every question the migrator asks of GitHub: constants of the source, each a query (spec 7.7), with
// the form its answer must have. A connection inside a page of another one brings only its own first
// page; the queries at the end read the rest (spec 8.3).

const PAGE_INFO = "pageInfo { hasNextPage endCursor }"
const RATE_LIMIT = "rateLimit { cost remaining }"

const FIELD_VALUES = `
  ${PAGE_INFO}
  nodes {
    __typename
    ... on ProjectV2ItemFieldSingleSelectValue { optionId field { ... on ProjectV2FieldCommon { id } } }
    ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { id } } }
  }`

const LABELS = `
  ${PAGE_INFO}
  nodes { id name }`

const COMMENTS = `
  totalCount
  ${PAGE_INFO}
  nodes { id body createdAt lastEditedAt url author { login } }`

// Asked for by kind: a timeline as a whole is long, and most of it is of no use here
// (docs/_internal/notes/2026-12-01-migrator-spike-first-run.md).
const STATUS_CHANGES = "itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]"

const TIMELINE = `
  ${PAGE_INFO}
  nodes {
    __typename
    ... on ProjectV2ItemStatusChangedEvent { id createdAt previousStatus status project { id } }
  }`

const PROJECT = "projectV2(number: $number) { id number title url }"

// Without this, GitHub leaves the archived items out of the list and out of its count
// (docs/_internal/notes/2026-12-01-migrator-spike-second-runs.md).
const EVERY_ITEM = "archivedStates: [ARCHIVED, NOT_ARCHIVED]"

export const QUERIES = {
  projectOfUser: defineQuery(`
    query ProjectOfUser($login: String!, $number: Int!) {
      ${RATE_LIMIT}
      owner: user(login: $login) { ${PROJECT} }
    }`),

  projectOfOrganization: defineQuery(`
    query ProjectOfOrganization($login: String!, $number: Int!) {
      ${RATE_LIMIT}
      owner: organization(login: $login) { ${PROJECT} }
    }`),

  projectFields: defineQuery(`
    query ProjectFields($project: ID!, $cursor: String) {
      ${RATE_LIMIT}
      node(id: $project) {
        ... on ProjectV2 {
          fields(first: 100, after: $cursor) {
            ${PAGE_INFO}
            nodes {
              __typename
              ... on ProjectV2FieldCommon { id name dataType }
              ... on ProjectV2SingleSelectField { options { id name color } }
            }
          }
        }
      }
    }`),

  projectItems: defineQuery(`
    query ProjectItems($project: ID!, $cursor: String) {
      ${RATE_LIMIT}
      node(id: $project) {
        ... on ProjectV2 {
          items(first: 25, after: $cursor, ${EVERY_ITEM}) {
            totalCount
            ${PAGE_INFO}
            nodes {
              id
              isArchived
              fieldValues(first: 50) {${FIELD_VALUES}
              }
              content {
                __typename
                ... on Issue {
                  id number title body url createdAt updatedAt
                  author { login }
                  repository { nameWithOwner }
                  labels(first: 50) {${LABELS}
                  }
                  comments(first: 50) {${COMMENTS}
                  }
                }
                ... on DraftIssue { id title body createdAt updatedAt creator { login } }
                ... on PullRequest { id number url repository { nameWithOwner } }
              }
            }
          }
        }
      }
    }`),

  itemFieldValues: defineQuery(`
    query ItemFieldValues($item: ID!, $cursor: String!) {
      ${RATE_LIMIT}
      node(id: $item) {
        ... on ProjectV2Item {
          fieldValues(first: 100, after: $cursor) {${FIELD_VALUES}
          }
        }
      }
    }`),

  issueLabels: defineQuery(`
    query IssueLabels($issue: ID!, $cursor: String!) {
      ${RATE_LIMIT}
      node(id: $issue) {
        ... on Issue {
          labels(first: 100, after: $cursor) {${LABELS}
          }
        }
      }
    }`),

  issueComments: defineQuery(`
    query IssueComments($issue: ID!, $cursor: String!) {
      ${RATE_LIMIT}
      node(id: $issue) {
        ... on Issue {
          comments(first: 100, after: $cursor) {${COMMENTS}
          }
        }
      }
    }`),

  // The past of the items is asked for apart from the items themselves, so that nothing about it
  // can keep an item from being read (spec 8.6).
  projectHistory: defineQuery(`
    query ProjectHistory($project: ID!, $cursor: String) {
      ${RATE_LIMIT}
      node(id: $project) {
        ... on ProjectV2 {
          items(first: 25, after: $cursor, ${EVERY_ITEM}) {
            ${PAGE_INFO}
            nodes {
              id
              content {
                __typename
                ... on Issue {
                  id
                  timelineItems(first: 100, ${STATUS_CHANGES}) {${TIMELINE}
                  }
                }
              }
            }
          }
        }
      }
    }`),

  issueStatusChanges: defineQuery(`
    query IssueStatusChanges($issue: ID!, $cursor: String!) {
      ${RATE_LIMIT}
      node(id: $issue) {
        ... on Issue {
          timelineItems(first: 100, after: $cursor, ${STATUS_CHANGES}) {${TIMELINE}
          }
        }
      }
    }`),
} as const

const PageInfo = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() })
// Not every kind of session is told what a request cost.
const RateLimit = z.object({ cost: z.number(), remaining: z.number() }).nullable()
const Actor = z.object({ login: z.string() }).nullable()
const FieldReference = z.object({ id: z.string() })

/** A kind the migrator has no use for. It must not be one that it reads, with something missing. */
function otherThan(known: readonly string[]) {
  return z.object({ __typename: z.string().refine((name) => !known.includes(name)) })
}

// Each kind is given a tag of its own as it is read, so that what follows can tell the kinds apart.

const FieldValue = z.union([
  z
    .object({
      __typename: z.literal("ProjectV2ItemFieldSingleSelectValue"),
      optionId: z.string().nullable(),
      field: FieldReference,
    })
    .transform((value) => ({ kind: "single-select" as const, fieldId: value.field.id, optionId: value.optionId })),
  z
    .object({
      __typename: z.literal("ProjectV2ItemFieldDateValue"),
      date: z.string().nullable(),
      field: FieldReference,
    })
    .transform((value) => ({ kind: "date" as const, fieldId: value.field.id, date: value.date })),
  otherThan(["ProjectV2ItemFieldSingleSelectValue", "ProjectV2ItemFieldDateValue"]).transform(() => ({
    kind: "other" as const,
  })),
])
const FieldValues = z.object({ pageInfo: PageInfo, nodes: z.array(FieldValue) })

const Labels = z.object({ pageInfo: PageInfo, nodes: z.array(z.object({ id: z.string(), name: z.string() })) })

const Comment = z.object({
  id: z.string(),
  body: z.string(),
  createdAt: z.string(),
  lastEditedAt: z.string().nullable(),
  url: z.string(),
  author: Actor,
})
const Comments = z.object({ totalCount: z.number().int(), pageInfo: PageInfo, nodes: z.array(Comment) })

const Option = z.object({ id: z.string(), name: z.string(), color: z.string() })
const Field = z.union([
  z
    .object({
      __typename: z.literal("ProjectV2SingleSelectField"),
      id: z.string(),
      name: z.string(),
      dataType: z.string(),
      options: z.array(Option),
    })
    .transform(({ id, name, dataType, options }) => ({ id, name, dataType, options })),
  z
    .object({
      __typename: z.string().refine((name) => name !== "ProjectV2SingleSelectField"),
      id: z.string(),
      name: z.string(),
      dataType: z.string(),
    })
    .transform(({ id, name, dataType }) => ({ id, name, dataType, options: null })),
])

const Content = z.union([
  z
    .object({
      __typename: z.literal("Issue"),
      id: z.string(),
      number: z.number().int(),
      title: z.string(),
      body: z.string(),
      url: z.string(),
      createdAt: z.string(),
      updatedAt: z.string(),
      author: Actor,
      repository: z.object({ nameWithOwner: z.string() }),
      labels: Labels,
      comments: Comments,
    })
    .transform(({ __typename: _, ...issue }) => ({ kind: "issue" as const, ...issue })),
  z
    .object({
      __typename: z.literal("DraftIssue"),
      id: z.string(),
      title: z.string(),
      body: z.string(),
      createdAt: z.string(),
      updatedAt: z.string(),
      creator: Actor,
    })
    .transform(({ __typename: _, ...draft }) => ({ kind: "draft" as const, ...draft })),
  z
    .object({
      __typename: z.literal("PullRequest"),
      id: z.string(),
      number: z.number().int(),
      url: z.string(),
      repository: z.object({ nameWithOwner: z.string() }),
    })
    .transform(({ __typename: _, ...pullRequest }) => ({ kind: "pull-request" as const, ...pullRequest })),
  otherThan(["Issue", "DraftIssue", "PullRequest"]).transform((other) => ({
    kind: "other" as const,
    typename: other.__typename,
  })),
])

const TimelineEntry = z.union([
  z
    .object({
      __typename: z.literal("ProjectV2ItemStatusChangedEvent"),
      id: z.string(),
      createdAt: z.string(),
      previousStatus: z.string().nullable(),
      status: z.string().nullable(),
      // Null for a project that is gone, or that the session may not see.
      project: z.object({ id: z.string() }).nullable(),
    })
    .transform(({ __typename: _, ...change }) => ({ kind: "status-change" as const, ...change })),
  otherThan(["ProjectV2ItemStatusChangedEvent"]).transform(() => ({ kind: "other" as const })),
])
// An entry that the session may not see comes as null.
const Timeline = z.object({ pageInfo: PageInfo, nodes: z.array(TimelineEntry.nullable()) })

const HistoryContent = z.union([
  z
    .object({ __typename: z.literal("Issue"), id: z.string(), timelineItems: Timeline })
    .transform(({ id, timelineItems }) => ({ kind: "issue" as const, id, timelineItems })),
  otherThan(["Issue"]).transform(() => ({ kind: "other" as const })),
])

const Item = z.object({
  id: z.string(),
  isArchived: z.boolean(),
  fieldValues: FieldValues,
  // Null for an item that GitHub does not show to the session.
  content: Content.nullable(),
})

export const ANSWERS = {
  project: z.object({
    rateLimit: RateLimit,
    owner: z
      .object({
        projectV2: z
          .object({
            id: z.string(),
            number: z.number().int(),
            title: z.string(),
            url: z.string(),
          })
          .nullable(),
      })
      .nullable(),
  }),

  projectFields: z.object({
    rateLimit: RateLimit,
    node: z.object({ fields: z.object({ pageInfo: PageInfo, nodes: z.array(Field) }) }).nullable(),
  }),

  projectItems: z.object({
    rateLimit: RateLimit,
    node: z
      .object({ items: z.object({ totalCount: z.number().int(), pageInfo: PageInfo, nodes: z.array(Item) }) })
      .nullable(),
  }),

  itemFieldValues: z.object({ rateLimit: RateLimit, node: z.object({ fieldValues: FieldValues }).nullable() }),
  issueLabels: z.object({ rateLimit: RateLimit, node: z.object({ labels: Labels }).nullable() }),
  issueComments: z.object({ rateLimit: RateLimit, node: z.object({ comments: Comments }).nullable() }),

  projectHistory: z.object({
    rateLimit: RateLimit,
    node: z
      .object({
        items: z.object({
          pageInfo: PageInfo,
          nodes: z.array(z.object({ id: z.string(), content: HistoryContent.nullable() })),
        }),
      })
      .nullable(),
  }),
  issueStatusChanges: z.object({ rateLimit: RateLimit, node: z.object({ timelineItems: Timeline }).nullable() }),
} as const

export type FieldValueAnswer = z.infer<typeof FieldValue>
export type ItemAnswer = z.infer<typeof Item>
export type CommentAnswer = z.infer<typeof Comment>
export type TimelineEntryAnswer = z.infer<typeof TimelineEntry>
