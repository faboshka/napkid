import { z } from "zod"
import { MigratorError } from "../src/errors.ts"
import { type ExtractionContext, extractProject } from "../src/github/extract.ts"
import { defineQuery } from "../src/github/gh.ts"
import { type ApiContext, runQuery } from "../src/github/graphql.ts"
import type { ProjectReference } from "../src/github/project-url.ts"
import { ANSWERS, QUERIES } from "../src/github/queries.ts"
import type { ExtractedItem, ExtractedProject } from "../src/github/types.ts"

// The spike of M1 (migrator spec, section 32): what a real project shows about the things the
// specification could only assume. It reads, and it reports counts and shapes. No title, text,
// repository name, or address of the project goes into the report, and no login of an author. The
// names of the project's fields and options do, as they are, because the mapping is judged by them:
// where a project keeps names of people as options, those are in the report.

export interface SpikeOptions {
  /** How many issues are asked for their timeline. */
  readonly historySample: number
  /** Whether a few attachments are requested, to see what answers. Nothing is stored. */
  readonly downloads: boolean
  readonly fetch: typeof fetch
  readonly log: (line: string) => void
  /** The time in milliseconds, for how long the reading takes. */
  readonly now: () => number
}

// One type in a request: GitHub refuses a query that uses a field of its introspection more than
// twice (docs/_internal/notes/2026-12-01-migrator-spike-first-run.md).
const SCHEMA = defineQuery(`
  query Schema($name: String!) {
    __type(name: $name) {
      kind
      fields { name args { name } }
      possibleTypes { name }
      enumValues { name }
    }
  }`)

const SCHEMA_TYPES = [
  "ProjectV2",
  "ProjectV2Item",
  "ProjectV2ItemType",
  "ProjectV2ItemContent",
  "ProjectV2FieldType",
  "ProjectV2FieldConfiguration",
  "ProjectV2ItemFieldValue",
  "ProjectV2SingleSelectFieldOptionColor",
  "DraftIssue",
  "IssueComment",
  "IssueTimelineItems",
  "ProjectV2ItemStatusChangedEvent",
  "AddedToProjectV2Event",
  "RemovedFromProjectV2Event",
  "ConvertedFromDraftEvent",
] as const

// GitHub's own count of the items for each way of asking. Left to itself it lists those that are not
// archived (docs/_internal/notes/2026-12-01-migrator-spike-second-runs.md); the report shows that beside what
// the migrator read.
const ITEM_COUNTS = defineQuery(`
  query ItemCounts($project: ID!) {
    node(id: $project) {
      ... on ProjectV2 {
        notAsked: items { totalCount }
        archived: items(archivedStates: [ARCHIVED]) { totalCount }
        notArchived: items(archivedStates: [NOT_ARCHIVED]) { totalCount }
      }
    }
  }`)

// Where the second page of two connections begins. The migrator reads on from there only for an
// item with more than fifty values or labels, which a project seldom has; the spike asks once, so
// that GitHub has seen those two queries as well.
const SECOND_PAGES = defineQuery(`
  query SecondPages($item: ID!, $issue: ID!) {
    item: node(id: $item) { ... on ProjectV2Item { fieldValues(first: 1) { pageInfo { endCursor } } } }
    issue: node(id: $issue) { ... on Issue { labels(first: 1) { pageInfo { endCursor } } } }
  }`)

const TIMELINE_KINDS = defineQuery(`
  query TimelineKinds($issue: ID!) {
    node(id: $issue) { ... on Issue { timelineItems(first: 100) { totalCount nodes { __typename } } } }
  }`)

// The last hundred, not the first: what the migrator would want is the change into the status an
// item has now.
const STATUS_CHANGES = defineQuery(`
  query StatusChanges($issue: ID!) {
    node(id: $issue) {
      ... on Issue {
        timelineItems(last: 100, itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]) {
          totalCount
          nodes {
            __typename
            ... on ProjectV2ItemStatusChangedEvent { createdAt previousStatus status project { id } }
          }
        }
      }
    }
  }`)

const RENDERED = defineQuery(`
  query Rendered($node: ID!) {
    node(id: $node) {
      ... on Issue { bodyHTML }
      ... on IssueComment { bodyHTML }
    }
  }`)

const Named = z.object({ name: z.string() })
const Schema = z.object({
  __type: z
    .object({
      kind: z.string(),
      fields: z.array(z.object({ name: z.string(), args: z.array(Named) })).nullable(),
      possibleTypes: z.array(Named).nullable(),
      enumValues: z.array(Named).nullable(),
    })
    .nullable(),
})

const Count = z.object({ totalCount: z.number() })
const ItemCounts = z.object({ node: z.object({ notAsked: Count, archived: Count, notArchived: Count }) })

const After = z.object({ pageInfo: z.object({ endCursor: z.string().nullable() }) })
const SecondPages = z.object({
  item: z.object({ fieldValues: After.optional() }).nullable(),
  issue: z.object({ labels: After.optional() }).nullable(),
})

const TimelineKinds = z.object({
  node: z
    .object({
      timelineItems: z.object({ totalCount: z.number(), nodes: z.array(z.object({ __typename: z.string() })) }),
    })
    .nullable(),
})

const StatusChanges = z.object({
  node: z
    .object({
      timelineItems: z.object({
        totalCount: z.number(),
        nodes: z.array(
          z.object({
            createdAt: z.string().optional(),
            previousStatus: z.string().nullable().optional(),
            status: z.string().nullable().optional(),
            project: z.object({ id: z.string() }).nullable().optional(),
          }),
        ),
      }),
    })
    .nullable(),
})

const Rendered = z.object({ node: z.object({ bodyHTML: z.string().optional() }).nullable() })

type Counts = Record<string, number>

function add(counts: Counts, key: string, by = 1): void {
  counts[key] = (counts[key] ?? 0) + by
}

/** Why a probe did not answer. What GitHub says about a query holds nothing of the project. */
function reason(error: unknown): string {
  return error instanceof MigratorError ? `${error.code}: ${error.message}` : "an unexpected failure"
}

// ---- What the format of napkid will have to deal with (migrator spec 12.1, 14.2, 16.3, 16.4).

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const MARKER = /^<!--[ \t]*napkid:/

/** Whether a text ends inside a code fence that was never closed, read line by line as napkid reads it. */
export function endsInsideFence(text: string): boolean {
  let open: { character: string; length: number } | null = null
  for (const line of text.split(/\r\n|\r|\n/)) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    const run = fence?.[1]
    if (fence === null || run === undefined) {
      continue
    }
    const character = run.charAt(0)
    const rest = fence[2] ?? ""
    if (open === null) {
      if (character !== "`" || !rest.includes("`")) {
        open = { character, length: run.length }
      }
    } else if (character === open.character && run.length >= open.length && rest.trim() === "") {
      open = null
    }
  }
  return open !== null
}

function textShapes(texts: readonly string[]) {
  const shapes = {
    count: texts.length,
    empty: 0,
    longest: 0,
    withCrLf: 0,
    withLoneCr: 0,
    endingInsideFence: 0,
    withMarkerLikeLine: 0,
    withControlCharacter: 0,
    withHtmlElement: 0,
    withImgElement: 0,
    withDetailsElement: 0,
  }
  for (const text of texts) {
    shapes.empty += text.trim() === "" ? 1 : 0
    shapes.longest = Math.max(shapes.longest, text.length)
    shapes.withCrLf += text.includes("\r\n") ? 1 : 0
    shapes.withLoneCr += /\r(?!\n)/.test(text) ? 1 : 0
    shapes.endingInsideFence += endsInsideFence(text) ? 1 : 0
    shapes.withMarkerLikeLine += text.split(/\r\n|\r|\n/).some((line) => MARKER.test(line)) ? 1 : 0
    shapes.withControlCharacter += [...text].some((character) => {
      const code = character.charCodeAt(0)
      return code < 32 && code !== 9 && code !== 10 && code !== 13
    })
      ? 1
      : 0
    shapes.withHtmlElement += /<[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?>/.test(text) ? 1 : 0
    shapes.withImgElement += /<img\b/i.test(text) ? 1 : 0
    shapes.withDetailsElement += /<details\b/i.test(text) ? 1 : 0
  }
  return shapes
}

function itemShapes(project: ExtractedProject) {
  const issues = project.items.filter((item) => item.source.kind === "issue")
  const drafts = project.items.filter((item) => item.source.kind === "draft")
  const comments = project.items.flatMap((item) => item.comments)
  const labels = new Set(project.items.flatMap((item) => item.labels))
  const repositories = new Set(issues.map((item) => (item.source.kind === "issue" ? item.source.repository : "")))
  const skipped: Counts = {}
  const unsupported: Counts = {}
  for (const item of project.skipped) {
    add(skipped, item.reason)
    if (item.reason === "unsupported") {
      add(unsupported, item.detail)
    }
  }
  const withoutValue: Counts = {}
  for (const field of project.fields) {
    if (field.dataType === "SINGLE_SELECT" || field.dataType === "DATE") {
      withoutValue[field.name] = project.items.filter(
        (item) => !item.fieldValues.some((value) => value.fieldId === field.id),
      ).length
    }
  }
  const times = [
    ...project.items.flatMap((item) => [item.createdAt, item.updatedAt]),
    ...comments.flatMap((one) => (one.lastEditedAt === null ? [one.createdAt] : [one.createdAt, one.lastEditedAt])),
  ]
  return {
    read: project.items.length + project.skipped.length,
    issues: issues.length,
    drafts: drafts.length,
    skipped,
    unsupportedKinds: unsupported,
    archived: {
      issues: issues.filter((item) => item.archived).length,
      drafts: drafts.filter((item) => item.archived).length,
      skipped: project.skipped.filter((item) => item.archived).length,
    },
    repositories: repositories.size,
    withoutValue,
    withoutAuthor: project.items.filter((item) => item.source.author === null).length,
    titles: {
      longest: Math.max(0, ...project.items.map((item) => [...item.title].length)),
      over200: project.items.filter((item) => [...item.title].length > 200).length,
    },
    labels: {
      different: labels.size,
      longest: Math.max(0, ...[...labels].map((label) => [...label].length)),
      over50: [...labels].filter((label) => [...label].length > 50).length,
      withComma: [...labels].filter((label) => label.includes(",")).length,
    },
    comments: {
      count: comments.length,
      mostOnOneIssue: Math.max(0, ...project.items.map((item) => item.comments.length)),
      edited: comments.filter((one) => one.lastEditedAt !== null).length,
      withoutAuthor: comments.filter((one) => one.author === null).length,
    },
    timesNotInTheExpectedForm: times.filter((time) => !TIMESTAMP.test(time)).length,
    descriptions: textShapes(project.items.map((item) => item.body)),
    commentTexts: textShapes(comments.map((one) => one.body)),
  }
}

// ---- Attachments (migrator spec 20).

const END = "[^\\s)\"'<>\\]]"
const REFERENCES: Readonly<Record<string, RegExp>> = {
  "github.com/user-attachments/assets": new RegExp(`https://github\\.com/user-attachments/assets/${END}+`, "g"),
  "github.com/user-attachments/files": new RegExp(`https://github\\.com/user-attachments/files/${END}+`, "g"),
  "github.com/OWNER/REPO/assets": new RegExp(`https://github\\.com/[^/\\s]+/[^/\\s]+/assets/\\d+/${END}+`, "g"),
  "github.com/OWNER/REPO/files": new RegExp(`https://github\\.com/[^/\\s]+/[^/\\s]+/files/\\d+/${END}+`, "g"),
  "user-images.githubusercontent.com": new RegExp(`https://user-images\\.githubusercontent\\.com/${END}+`, "g"),
  "private-user-images.githubusercontent.com": new RegExp(
    `https://private-user-images\\.githubusercontent\\.com/${END}+`,
    "g",
  ),
  "raw.githubusercontent.com": new RegExp(`https://raw\\.githubusercontent\\.com/${END}+`, "g"),
  "camo.githubusercontent.com": new RegExp(`https://camo\\.githubusercontent\\.com/${END}+`, "g"),
}

// What a person uploaded to GitHub: the candidates for what spec 20.6 recognizes. The other forms
// are counted and never asked for: a raw address is a file of a repository, and a proxied one is an
// image from elsewhere.
const UPLOADS: ReadonlySet<string> = new Set([
  "github.com/user-attachments/assets",
  "github.com/user-attachments/files",
  "github.com/OWNER/REPO/assets",
  "github.com/OWNER/REPO/files",
  "user-images.githubusercontent.com",
  "private-user-images.githubusercontent.com",
])

interface Reference {
  readonly form: string
  readonly url: string
}

function referencesIn(text: string): Reference[] {
  return Object.entries(REFERENCES).flatMap(([form, pattern]) =>
    [...text.matchAll(pattern)].map((match) => ({ form, url: match[0] })),
  )
}

function extension(url: string): string {
  const last = new URL(url).pathname.split("/").at(-1) ?? ""
  const dot = last.lastIndexOf(".")
  return dot <= 0
    ? "(none)"
    : last
        .slice(dot + 1)
        .toLowerCase()
        .slice(0, 8)
}

/** A text as a pattern that matches exactly that text. */
function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, (character) => `\\${character}`)
}

function attachmentShapes(texts: readonly string[]) {
  const forms: Counts = {}
  const asMarkdownImage: Counts = {}
  const inImgElement: Counts = {}
  const extensions: Counts = {}
  for (const text of texts) {
    for (const { form, url } of referencesIn(text)) {
      add(forms, form)
      add(asMarkdownImage, form, new RegExp(`!\\[[^\\]]*\\]\\(${escaped(url)}`).test(text) ? 1 : 0)
      add(inImgElement, form, new RegExp(`<img\\b[^>]*${escaped(url)}`, "i").test(text) ? 1 : 0)
      add(extensions, extension(url))
    }
  }
  return { references: forms, asMarkdownImage, inImgElement, extensions }
}

const ALLOWED_HOST = /^(?:github\.com|[a-z0-9.-]+\.githubusercontent\.com|[a-z0-9.-]+\.amazonaws\.com)$/

/** Asks for the first byte of an attachment, without credentials, and says what answered. The address is not reported. */
async function tryDownload(url: string, fetcher: typeof fetch): Promise<Record<string, unknown>> {
  const hosts: string[] = []
  let current = url
  for (let hop = 0; hop < 5; hop += 1) {
    const target = new URL(current)
    hosts.push(target.hostname)
    if (target.protocol !== "https:" || !ALLOWED_HOST.test(target.hostname)) {
      return { hosts, outcome: "stopped: not a host of GitHub" }
    }
    let response: Response
    try {
      response = await fetcher(current, { redirect: "manual", headers: { Range: "bytes=0-0" } })
    } catch {
      return { hosts, outcome: "no answer" }
    }
    await response.body?.cancel()
    const location = response.headers.get("location")
    if (response.status >= 300 && response.status < 400 && location !== null) {
      current = new URL(location, current).toString()
      continue
    }
    return {
      hosts,
      status: response.status,
      contentType: response.headers.get("content-type"),
      contentRange: response.headers.get("content-range"),
      hasFileName: /filename/i.test(response.headers.get("content-disposition") ?? ""),
    }
  }
  return { hosts, outcome: "stopped: too many redirects" }
}

/** A text of the project, with the node GitHub renders it for; null for a draft, which is not asked. */
interface Source {
  readonly where: "descriptions" | "comments"
  readonly node: string | null
  readonly body: string
}

function sourcesOf(items: readonly ExtractedItem[]): Source[] {
  return items.flatMap((item) => [
    {
      where: "descriptions" as const,
      node: item.source.kind === "issue" ? item.source.nodeId : null,
      body: item.body,
    },
    ...item.comments.map((one) => ({ where: "comments" as const, node: one.id, body: one.body })),
  ])
}

/** At most two different uploads of each form, each with the text it stands in. */
function uploadsToTry(sources: readonly Source[]): { form: string; url: string; source: Source }[] {
  const chosen: { form: string; url: string; source: Source }[] = []
  const seen = new Set<string>()
  const taken: Counts = {}
  for (const source of sources) {
    for (const { form, url } of referencesIn(source.body)) {
      if (UPLOADS.has(form) && !seen.has(url) && (taken[form] ?? 0) < 2) {
        seen.add(url)
        add(taken, form)
        chosen.push({ form, url, source })
      }
    }
  }
  return chosen
}

async function attachmentProbe(api: ApiContext, items: readonly ExtractedItem[], options: SpikeOptions) {
  const sources = sourcesOf(items)
  const texts = {
    withReferences: { descriptions: 0, comments: 0 },
    withUploads: { descriptions: 0, comments: 0 },
  }
  for (const source of sources) {
    const references = referencesIn(source.body)
    texts.withReferences[source.where] += references.length > 0 ? 1 : 0
    texts.withUploads[source.where] += references.some((one) => UPLOADS.has(one.form)) ? 1 : 0
  }
  const uploads = uploadsToTry(sources)

  const addressesByHost: Counts = {}
  const problems: string[] = []
  const rendered = { asked: 0, addressesByHost, problems }
  // An image is rendered as a link around it, so its signed address comes twice. By what it names,
  // without the signature, each is kept once.
  const signed = new Map<string, string>()
  for (const node of new Set(uploads.map((one) => one.source.node))) {
    if (node === null) {
      continue
    }
    try {
      options.log("Asking for a text as GitHub renders it...")
      const answer = await runQuery(api, RENDERED, { node }, Rendered)
      rendered.asked += 1
      for (const match of (answer.data.node?.bodyHTML ?? "").matchAll(/(?:src|href)="(https:\/\/[^"]+)"/g)) {
        const address = (match[1] ?? "").replaceAll("&amp;", "&")
        const host = new URL(address).hostname
        if (/githubusercontent\.com$|^github\.com$/.test(host)) {
          add(rendered.addressesByHost, host)
        }
        if (/[?&]jwt=/.test(address)) {
          const { origin, pathname } = new URL(address)
          signed.set(origin + pathname, address)
        }
      }
    } catch (error) {
      rendered.problems.push(reason(error))
    }
  }

  const downloads: Record<string, unknown>[] = []
  if (options.downloads) {
    for (const { form, url } of uploads) {
      options.log(`Asking for an attachment (${form})...`)
      downloads.push({ form, how: "the address as it is in the text", ...(await tryDownload(url, options.fetch)) })
    }
    for (const address of [...signed.values()].slice(0, 2)) {
      options.log("Asking for an attachment by its signed address...")
      downloads.push({
        form: "signed",
        how: "the address of the rendered text",
        ...(await tryDownload(address, options.fetch)),
      })
    }
  }
  return { texts, rendered: { ...rendered, signed: signed.size }, downloads }
}

// ---- History (migrator spec 18).

/** That many of the values, spread evenly over all of them: the first items of a project say little about the rest. */
function spread<T>(values: readonly T[], count: number): T[] {
  return values.length <= count ? [...values] : values.filter((_, index) => (index * count) % values.length < count)
}

async function historyProbe(api: ApiContext, project: ExtractedProject, options: SpikeOptions) {
  const issues = project.items.filter((item) => item.source.kind === "issue")
  // Archived issues first, up to a third of the sample: whether archiving leaves a trace is one question.
  const archived = issues.filter((item) => item.archived).slice(0, Math.floor(options.historySample / 3))
  const active = issues.filter((item) => !item.archived)
  const sample = [...archived, ...spread(active, options.historySample - archived.length)]
  // The events speak of the status field that GitHub gives every project. It is found by its name.
  const statusField =
    project.fields.find((field) => field.dataType === "SINGLE_SELECT" && field.name === "Status") ?? null
  const statusOptions = new Map((statusField?.options ?? []).map((option) => [option.id, option.name]))
  const statusNames = new Set(statusOptions.values())
  const optionNames = new Set(project.fields.flatMap((field) => field.options ?? []).map((option) => option.name))
  const kinds: Counts = {}
  const changes = { events: 0, ofThisProject: 0, ofAnotherProject: 0, withoutProject: 0, issuesWithOver100: 0 }
  // An event holds the statuses as text, as they were named then. An empty text is no status.
  const ofThisProjectInDetail = {
    statusIsAnOptionOfStatus: 0,
    statusIsAnOptionOfAnotherField: 0,
    statusIsNoOption: 0,
    statusIsEmpty: 0,
    withoutStatus: 0,
    withoutPreviousStatus: 0,
    withoutTime: 0,
  }
  // For each issue with changes, what its last change went to, beside the status the item has now.
  const lastChange = {
    issuesWithChanges: 0,
    isTheStatusOfNow: 0,
    isAnotherOptionOfStatus: 0,
    isNoOptionOfStatus: 0,
    noStatusNowAndLastIsEmpty: 0,
    noStatusNowAndLastIsAName: 0,
    issuesWithStatusAndNoChange: 0,
  }
  const problems = new Set<string>()
  let longTimelines = 0
  for (const [index, item] of sample.entries()) {
    if (item.source.kind !== "issue") {
      continue
    }
    options.log(`Reading the timeline of issue ${index + 1} of ${sample.length}...`)
    try {
      const answer = await runQuery(api, TIMELINE_KINDS, { issue: item.source.nodeId }, TimelineKinds)
      const timeline = answer.data.node?.timelineItems
      longTimelines += (timeline?.totalCount ?? 0) > 100 ? 1 : 0
      for (const node of timeline?.nodes ?? []) {
        add(kinds, node.__typename)
      }
    } catch (error) {
      problems.add(`TimelineKinds: ${reason(error)}`)
    }
    try {
      const answer = await runQuery(api, STATUS_CHANGES, { issue: item.source.nodeId }, StatusChanges)
      const timeline = answer.data.node?.timelineItems
      changes.issuesWithOver100 += (timeline?.totalCount ?? 0) > 100 ? 1 : 0
      const own = (timeline?.nodes ?? []).filter((event) => event.project?.id === project.id)
      for (const event of timeline?.nodes ?? []) {
        changes.events += 1
        const of = event.project?.id
        changes.ofThisProject += of === project.id ? 1 : 0
        changes.ofAnotherProject += of !== undefined && of !== project.id ? 1 : 0
        changes.withoutProject += of === undefined ? 1 : 0
      }
      for (const event of own) {
        const status = event.status ?? null
        if (status === null) {
          ofThisProjectInDetail.withoutStatus += 1
        } else if (status === "") {
          ofThisProjectInDetail.statusIsEmpty += 1
        } else if (statusNames.has(status)) {
          ofThisProjectInDetail.statusIsAnOptionOfStatus += 1
        } else if (optionNames.has(status)) {
          ofThisProjectInDetail.statusIsAnOptionOfAnotherField += 1
        } else {
          ofThisProjectInDetail.statusIsNoOption += 1
        }
        ofThisProjectInDetail.withoutPreviousStatus += (event.previousStatus ?? "") === "" ? 1 : 0
        ofThisProjectInDetail.withoutTime += event.createdAt === undefined ? 1 : 0
      }
      const value = item.fieldValues.find((one) => one.kind === "single-select" && one.fieldId === statusField?.id)
      const now = value?.kind === "single-select" ? (statusOptions.get(value.optionId) ?? null) : null
      const last = own.reduce<(typeof own)[number] | null>(
        (latest, event) => (latest === null || (event.createdAt ?? "") >= (latest.createdAt ?? "") ? event : latest),
        null,
      )
      if (last === null) {
        lastChange.issuesWithStatusAndNoChange += now === null ? 0 : 1
        continue
      }
      lastChange.issuesWithChanges += 1
      const to = last.status ?? ""
      if (now === null) {
        lastChange.noStatusNowAndLastIsEmpty += to === "" ? 1 : 0
        lastChange.noStatusNowAndLastIsAName += to === "" ? 0 : 1
      } else if (to === now) {
        lastChange.isTheStatusOfNow += 1
      } else if (statusNames.has(to)) {
        lastChange.isAnotherOptionOfStatus += 1
      } else {
        lastChange.isNoOptionOfStatus += 1
      }
    } catch (error) {
      problems.add(`StatusChanges: ${reason(error)}`)
    }
  }
  return {
    issuesAsked: sample.length,
    archivedAmongThem: archived.length,
    timelinesOver100: longTimelines,
    kinds,
    statusFieldFound: statusField !== null,
    statusChanges: { ...changes, ofThisProjectInDetail, lastChange },
    problems: [...problems],
  }
}

async function itemCountsProbe(api: ApiContext, project: ExtractedProject) {
  try {
    const counts = (await runQuery(api, ITEM_COUNTS, { project: project.id }, ItemCounts)).data.node
    return {
      whenNotAsked: counts.notAsked.totalCount,
      archived: counts.archived.totalCount,
      notArchived: counts.notArchived.totalCount,
    }
  } catch (error) {
    return { problem: reason(error) }
  }
}

/** Sends the queries of the migrator that reading this project did not need, and says whether GitHub answered. */
async function seldomAskedProbe(api: ApiContext, project: ExtractedProject) {
  const labelled = project.items.find((item) => item.source.kind === "issue" && item.labels.length > 0)
  if (labelled === undefined || labelled.source.kind !== "issue") {
    return { problem: "no issue with a label to ask with" }
  }
  const item = labelled.projectItemId
  const issue = labelled.source.nodeId
  const asked = async (ask: (cursor: string) => Promise<unknown>, cursor: string | null) => {
    if (cursor === null) {
      return "GitHub named no place to read on from"
    }
    try {
      await ask(cursor)
      return "answered"
    } catch (error) {
      return reason(error)
    }
  }
  try {
    const places = (await runQuery(api, SECOND_PAGES, { item, issue }, SecondPages)).data
    return {
      ItemFieldValues: await asked(
        (cursor) => runQuery(api, QUERIES.itemFieldValues, { item, cursor }, ANSWERS.itemFieldValues),
        places.item?.fieldValues?.pageInfo.endCursor ?? null,
      ),
      IssueLabels: await asked(
        (cursor) => runQuery(api, QUERIES.issueLabels, { issue, cursor }, ANSWERS.issueLabels),
        places.issue?.labels?.pageInfo.endCursor ?? null,
      ),
    }
  } catch (error) {
    return { problem: reason(error) }
  }
}

async function schemaProbe(api: ApiContext) {
  const types: Record<string, unknown> = {}
  for (const name of SCHEMA_TYPES) {
    try {
      const type = (await runQuery(api, SCHEMA, { name }, Schema)).data.__type
      types[name] =
        type === null
          ? null
          : {
              kind: type.kind,
              fields: type.fields?.map((field) =>
                field.args.length === 0 ? field.name : `${field.name}(${field.args.map((arg) => arg.name).join(", ")})`,
              ),
              possibleTypes: type.possibleTypes?.map((one) => one.name),
              enumValues: type.enumValues?.map((one) => one.name),
            }
    } catch (error) {
      types[name] = { problem: reason(error) }
    }
  }
  return types
}

/** Reads the project with the code of the migrator, then asks what the specification left open. */
export async function runSpike(given: ExtractionContext, reference: ProjectReference, options: SpikeOptions) {
  // Which questions were sent, and how often: an answer shows that GitHub knows the question.
  const byQuery: Counts = {}
  const context: ExtractionContext = {
    ...given,
    gh: {
      ...given.gh,
      graphql: (document, variables) => {
        add(byQuery, document.name)
        return given.gh.graphql(document, variables)
      },
    },
  }
  const started = options.now()
  const version = await context.gh.version()
  await context.gh.checkAuthentication()
  options.log("Reading the project...")
  const project = await extractProject(context, reference)
  const read = options.now()

  const countedByGitHub = await itemCountsProbe(context, project)
  const seldomAsked = await seldomAskedProbe(context, project)
  options.log("Asking for the schema...")
  const schema = await schemaProbe(context)
  const history = await historyProbe(context, project, options)
  const texts = project.items.flatMap((item) => [item.body, ...item.comments.map((one) => one.body)])
  const attachments = {
    ...attachmentShapes(texts),
    ...(await attachmentProbe(context, project.items, options)),
  }

  return {
    about:
      "Counts and shapes of one GitHub Project, for the migrator of napkid. It holds the names of the fields and options of the project as they are: where a project keeps names of people as options, they are in here. It holds no title, text, repository name, or address, and no login of an author.",
    ghVersion: version,
    ownerType: reference.ownerType,
    fields: project.fields.map((field) => ({
      name: field.name,
      dataType: field.dataType,
      options: field.options?.map((option) => ({ name: option.name, color: option.color })) ?? null,
    })),
    items: { ...itemShapes(project), countedByGitHub },
    schema,
    history,
    attachments,
    usage: project.usage,
    requests: {
      byQuery,
      seldomAsked,
      secondsToReadTheProject: Math.round((read - started) / 1000),
      secondsInAll: Math.round((options.now() - started) / 1000),
    },
  }
}
