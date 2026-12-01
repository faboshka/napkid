import {
  type IssueWarning,
  isValidDueDate,
  isValidRank,
  isValidTag,
  isValidTitle,
  normalizeTags,
  normalizeTimestamp,
  type ProblemCode,
} from "@napkid/contracts"
import {
  checkRegionContent,
  type MarkerAttribute,
  normalizeRegionContent,
  type ParsedBody,
  type ParsedUpdate,
  parseBody,
  renderBody,
  renderRegionContent,
  renderUpdateBlock,
  TOMBSTONE_TEXT,
  updateAttributes,
} from "../markdown/body"
import { detectEol, type Eol, normalizeEol } from "../markdown/lines"
import { contentHash } from "../persistence/hash"
import {
  applySplices,
  type FieldWrite,
  type Frontmatter,
  findPair,
  parseFrontmatter,
  planFrontmatterEdits,
  readId,
  readText,
  readTextList,
  renderPlain,
  renderQuoted,
  type Splice,
  untouchedPairs,
} from "./frontmatter"
import { isValidIssueId } from "./issue-id"

const BOM = String.fromCharCode(0xfeff)

/** The order of the keys in a file the app creates (spec 6.1); new keys in an existing file follow it. */
const KEY_ORDER = [
  "id",
  "title",
  "status",
  "rank",
  "priority",
  "due_date",
  "tags",
  "created_at",
  "updated_at",
  "completed_at",
  "archived_at",
  "unarchived_at",
  "trashed_at",
  "restored_at",
] as const

const TIMESTAMP_KEYS = {
  createdAt: "created_at",
  updatedAt: "updated_at",
  completedAt: "completed_at",
  archivedAt: "archived_at",
  unarchivedAt: "unarchived_at",
  trashedAt: "trashed_at",
  restoredAt: "restored_at",
} as const
type TimestampField = keyof typeof TIMESTAMP_KEYS
const EDITABLE_TIMESTAMPS = [
  "createdAt",
  "updatedAt",
  "completedAt",
  "archivedAt",
  "unarchivedAt",
  "trashedAt",
  "restoredAt",
] as const satisfies readonly TimestampField[]

/** The frontmatter as the app understands it. `null` and `[]` stand for "no usable value". */
export interface IssueFields {
  readonly id: number
  readonly title: string
  readonly status: string
  readonly rank: string | null
  readonly priority: string | null
  readonly dueDate: string | null
  readonly tags: readonly string[]
  readonly createdAt: string | null
  readonly updatedAt: string | null
  readonly completedAt: string | null
  readonly archivedAt: string | null
  readonly unarchivedAt: string | null
  readonly trashedAt: string | null
  readonly restoredAt: string | null
}

export interface IssueDocument {
  readonly bytes: Uint8Array
  /** SHA-256 of the bytes: the file version (spec 8.1). */
  readonly version: string
  /** The decoded text without the byte-order mark. */
  readonly text: string
  readonly bom: boolean
  readonly eol: Eol
  readonly frontmatter: Frontmatter
  readonly body: ParsedBody
  readonly fields: IssueFields
  /** Warnings that follow from the file alone. The configuration adds more (spec 6.8). */
  readonly warnings: readonly IssueWarning[]
}

export interface IssueFileProblem {
  readonly code: ProblemCode
  readonly message: string
  /** Line of the file, counted from 1. */
  readonly line?: number
}

export type ParseResult =
  | { readonly ok: true; readonly document: IssueDocument }
  | { readonly ok: false; readonly problem: IssueFileProblem }

function fail(code: ProblemCode, message: string, line?: number): ParseResult {
  return { ok: false, problem: line === undefined ? { code, message } : { code, message, line } }
}

/**
 * Reads an issue file (spec section 6). Never throws: the result is the parsed file or the reason it
 * is a Problem. Nothing about the workspace is consulted, so file name, duplicate IDs, and the
 * configuration are judged by the caller.
 */
export function parseIssueFile(bytes: Uint8Array): ParseResult {
  let decoded: string
  try {
    decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return fail("invalid-utf8", "The file is not valid UTF-8 text.")
  }
  const bom = decoded.startsWith(BOM)
  const text = bom ? decoded.slice(1) : decoded

  const parsed = parseFrontmatter(text)
  if (!parsed.ok) {
    return fail(parsed.code, parsed.message, parsed.line)
  }
  const { frontmatter } = parsed
  const warnings: IssueWarning[] = []
  const warn = (code: IssueWarning["code"], field: string, message: string): null => {
    warnings.push({ code, field, message })
    return null
  }
  const value = (key: string) => readText(frontmatter, findPair(frontmatter, key)?.value)

  const id = readId(frontmatter)
  if (id === null || !isValidIssueId(id)) {
    return fail("id-invalid", 'The frontmatter needs an "id": a whole number of 1 or more, written in plain digits.')
  }

  const rawTitle = value("title")
  if (rawTitle.kind !== "text" || rawTitle.value.trim() === "") {
    return fail(
      "title-invalid",
      rawTitle.kind === "invalid" ? 'The "title" must be text.' : 'The frontmatter needs a "title".',
    )
  }
  const title = rawTitle.value.trim()
  if (!isValidTitle(title)) {
    warn("title-invalid", "title", "The title must be one line of at most 200 characters.")
  }

  const rawStatus = value("status")
  if (rawStatus.kind !== "text" || rawStatus.value.trim() === "") {
    return fail(
      "status-invalid",
      rawStatus.kind === "invalid" ? 'The "status" must be text.' : 'The frontmatter needs a "status".',
    )
  }

  const rawRank = value("rank")
  const rank =
    rawRank.kind === "text" && isValidRank(rawRank.value)
      ? rawRank.value
      : rawRank.kind === "absent"
        ? warn("rank-missing", "rank", "The issue has no rank yet and sorts first in its column.")
        : warn("rank-invalid", "rank", "The rank is not valid, so the issue sorts first in its column.")

  const rawPriority = value("priority")
  const priority =
    rawPriority.kind === "text" && rawPriority.value.trim() !== ""
      ? rawPriority.value.trim()
      : rawPriority.kind === "absent"
        ? null
        : warn("priority-invalid", "priority", "The priority must be the ID of a priority.")

  const rawDueDate = value("due_date")
  const dueDate =
    rawDueDate.kind === "text" && isValidDueDate(rawDueDate.value)
      ? rawDueDate.value
      : rawDueDate.kind === "absent"
        ? null
        : warn("due-date-invalid", "due_date", "The due date must be a date written as YYYY-MM-DD.")

  const rawTags = readTextList(frontmatter, findPair(frontmatter, "tags")?.value)
  const trimmedTags = rawTags === null ? null : normalizeTags(rawTags)
  const tags = trimmedTags?.every(isValidTag)
    ? trimmedTags
    : (warn("tags-invalid", "tags", "The tags must be a list of short texts without commas.") ?? [])

  const timestamp = (field: TimestampField): string | null => {
    const key = TIMESTAMP_KEYS[field]
    const raw = value(key)
    if (raw.kind === "absent") {
      return null
    }
    const normalized = raw.kind === "text" ? normalizeTimestamp(raw.value) : null
    return normalized ?? warn("timestamp-invalid", key, `"${key}" must be a UTC time such as 2026-11-12T09:00:00Z.`)
  }

  const fields: IssueFields = {
    id,
    title,
    status: rawStatus.value.trim(),
    rank,
    priority,
    dueDate,
    tags,
    createdAt: timestamp("createdAt"),
    updatedAt: timestamp("updatedAt"),
    completedAt: timestamp("completedAt"),
    archivedAt: timestamp("archivedAt"),
    unarchivedAt: timestamp("unarchivedAt"),
    trashedAt: timestamp("trashedAt"),
    restoredAt: timestamp("restoredAt"),
  }

  const body = parseBody(text, frontmatter.bodyStart)
  if (!body.ok) {
    const bodyLine = text.slice(0, frontmatter.bodyStart).split("\n").length
    return fail(
      "markers-invalid",
      body.problem.message,
      body.problem.line === undefined ? undefined : bodyLine + body.problem.line,
    )
  }

  return {
    ok: true,
    document: {
      bytes,
      version: contentHash(bytes),
      text,
      bom,
      eol: detectEol(text),
      frontmatter,
      body: body.body,
      fields,
      warnings,
    },
  }
}

/** A change to an issue file. A key that is left out stays as it is; `null` removes a value. */
export interface IssueEdit {
  readonly title?: string
  readonly status?: string
  readonly rank?: string
  readonly priority?: string | null
  readonly dueDate?: string | null
  readonly tags?: readonly string[]
  readonly createdAt?: string
  readonly updatedAt?: string
  readonly completedAt?: string | null
  /** The lifecycle times of spec 8.7. Each transition sets and removes the ones the spec names for it. */
  readonly archivedAt?: string | null
  readonly unarchivedAt?: string | null
  readonly trashedAt?: string | null
  readonly restoredAt?: string | null
  readonly description?: string
  /** One change to the updates of the issue (spec 8.5). */
  readonly update?: UpdateEdit
  /**
   * Replaces everything between the markers of the updates region with what another version of the
   * same issue has there: used when a revision is restored (spec 9.6).
   */
  readonly updatesFrom?: IssueDocument
}

/** A change to one update. The times are given, so that the file and the revision agree on them. */
export type UpdateEdit =
  | {
      readonly kind: "add"
      readonly id: string
      readonly at: string
      readonly text: string
      /** For an update that was edited before it came here; the app itself adds none that is. */
      readonly editedAt?: string | null
      /** Attributes of the marker that napkid does not know. It keeps them and never reads them (INV-2). */
      readonly attributes?: readonly MarkerAttribute[]
    }
  | { readonly kind: "edit"; readonly id: string; readonly text: string; readonly editedAt: string }
  | { readonly kind: "delete"; readonly id: string; readonly deletedAt: string }
  | { readonly kind: "restore"; readonly id: string; readonly text: string }

export type EditResult =
  | { readonly ok: true; readonly changed: boolean; readonly document: IssueDocument }
  | { readonly ok: false; readonly message: string }

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function fieldWrites(fields: IssueFields, edit: IssueEdit): { writes: FieldWrite[]; next: IssueFields } {
  const writes: FieldWrite[] = []
  const next: { -readonly [K in keyof IssueFields]: IssueFields[K] } = { ...fields }
  const scalar = (key: string, rendered: string) => writes.push({ kind: "scalar", key, rendered })
  const optional = (key: string, value: string | null, rendered: (value: string) => string) =>
    writes.push(value === null ? { kind: "remove", key } : { kind: "scalar", key, rendered: rendered(value) })

  if (edit.title !== undefined && edit.title !== fields.title) {
    scalar("title", renderQuoted(edit.title))
    next.title = edit.title
  }
  if (edit.status !== undefined && edit.status !== fields.status) {
    scalar("status", renderPlain(edit.status))
    next.status = edit.status
  }
  if (edit.rank !== undefined && edit.rank !== fields.rank) {
    scalar("rank", renderQuoted(edit.rank))
    next.rank = edit.rank
  }
  if (edit.priority !== undefined && edit.priority !== fields.priority) {
    optional("priority", edit.priority, renderPlain)
    next.priority = edit.priority
  }
  if (edit.dueDate !== undefined && edit.dueDate !== fields.dueDate) {
    optional("due_date", edit.dueDate, renderQuoted)
    next.dueDate = edit.dueDate
  }
  if (edit.tags !== undefined && !sameList(edit.tags, fields.tags)) {
    writes.push(
      edit.tags.length === 0 ? { kind: "remove", key: "tags" } : { kind: "list", key: "tags", items: edit.tags },
    )
    next.tags = [...edit.tags]
  }
  for (const field of EDITABLE_TIMESTAMPS) {
    const value = edit[field]
    if (value !== undefined && value !== fields[field]) {
      optional(TIMESTAMP_KEYS[field], value, renderQuoted)
      next[field] = value
    }
  }
  return { writes, next }
}

function encode(text: string, bom: boolean): Uint8Array {
  return new TextEncoder().encode(bom ? BOM + text : text)
}

function standardOutside(eol: Eol): readonly string[] {
  const body = parseBody(renderBody("", eol), 0)
  return body.ok ? body.body.outside : []
}

/**
 * Applies a change to the text of an issue file, in place (spec 6.6).
 *
 * - W1: a change that changes nothing returns the same document and the same bytes.
 * - W2: only the source of the changed values is replaced. A body without markers is wrapped in the
 *   standard structure by the first real change (spec 6.7).
 * - W3: the result is parsed again and must show exactly the intended values, with every other key,
 *   every update, and all text outside the regions unchanged. Otherwise nothing is returned.
 * - W4: a description with unbalanced fences or a marker line is refused.
 */
export function editIssueFile(document: IssueDocument, edit: IssueEdit): EditResult {
  const changesUpdates = edit.update !== undefined || edit.updatesFrom !== undefined
  // Updates live between markers, so a body without markers gets the standard structure first.
  const base = editFieldsAndDescription(document, edit, changesUpdates)
  if (!base.ok || !changesUpdates) {
    return base
  }
  const updated = editUpdates(base.document, edit)
  return updated.ok ? { ...updated, changed: updated.changed || base.changed } : updated
}

/**
 * What identifies an update and what it says, without where it is in the file. Always with its keys in
 * the same order, so that two of them can be compared as text.
 */
function updateValues(update: Omit<ParsedUpdate, "block" | "hash">) {
  return {
    id: update.id,
    at: update.at,
    editedAt: update.editedAt,
    deletedAt: update.deletedAt,
    attributes: update.attributes.map((attribute) => ({ name: attribute.name, value: attribute.value })),
    text: update.text,
    hash: contentHash(normalizeEol(update.text)),
  }
}

function editFieldsAndDescription(document: IssueDocument, edit: IssueEdit, wrap: boolean): EditResult {
  const { frontmatter, body, eol, text } = document
  const { writes, next } = fieldWrites(document.fields, edit)
  const description = edit.description === undefined ? body.description.text : normalizeRegionContent(edit.description)
  const descriptionChanged = description !== body.description.text
  if (writes.length === 0 && !descriptionChanged && !(wrap && body.layout === "unmarked")) {
    return { ok: true, changed: false, document }
  }

  const refusal = checkRegionContent(description)
  if (refusal !== null) {
    return { ok: false, message: `The description cannot be saved. ${refusal}` }
  }

  const splices: Splice[] = planFrontmatterEdits(frontmatter, writes, KEY_ORDER, eol)
  if (body.layout === "unmarked") {
    const lead = frontmatter.closed ? "" : eol
    splices.push({ start: frontmatter.bodyStart, end: text.length, text: lead + renderBody(description, eol) })
  } else if (descriptionChanged) {
    const { start, end } = body.description.region
    splices.push({ start, end, text: renderRegionContent(description, eol) })
  }

  const bytes = encode(applySplices(text, splices), document.bom)
  const result = parseIssueFile(bytes)
  if (!result.ok) {
    return { ok: false, message: `The change would damage the file. ${result.problem.message}` }
  }
  const after = result.document
  const touched = new Set(writes.map((write) => write.key))
  const expectedOutside = body.layout === "marked" ? body.outside : standardOutside(eol)
  const checks: [string, unknown, unknown][] = [
    ["the frontmatter values", after.fields, next],
    ["the description", after.body.description.text, description],
    ["the updates", after.body.updates.map(updateValues), body.updates.map(updateValues)],
    ["the text outside the regions", after.body.outside, expectedOutside],
    ["the other frontmatter entries", untouchedPairs(after.frontmatter, touched), untouchedPairs(frontmatter, touched)],
    ["the structure", after.body.layout, "marked"],
    ["the byte-order mark", after.bom, document.bom],
  ]
  for (const [what, actual, expected] of checks) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      return { ok: false, message: `The change cannot be applied safely: it would alter ${what}.` }
    }
  }
  return { ok: true, changed: true, document: after }
}

type UpdateValues = ReturnType<typeof updateValues>

/**
 * Applies a change to the updates of a file that has its markers (spec 8.5, 6.6). Like every edit it
 * replaces only the text it means to, reads the result again, and returns nothing unless that shows
 * exactly the intended updates with everything else as it was (W2, W3). Text is checked as for a
 * description (W4).
 */
function editUpdates(document: IssueDocument, edit: IssueEdit): EditResult {
  const { body, eol, text } = document
  const region = body.updatesRegion
  if (region === null) {
    return { ok: false, message: "The file has no updates region." }
  }
  const current = body.updates
  let splice: Splice
  let expected: UpdateValues[]
  let expectedOutside = body.outside

  if (edit.updatesFrom !== undefined) {
    const source = edit.updatesFrom
    const from = source.body.updatesRegion
    // A version without markers has no updates: the region becomes an empty one.
    const content = from === null ? eol : normalizeEol(source.text.slice(from.start, from.end)).split("\n").join(eol)
    if (content === text.slice(region.start, region.end)) {
      return { ok: true, changed: false, document }
    }
    splice = { start: region.start, end: region.end, text: content }
    expected = source.body.updates.map(updateValues)
    const between = from === null ? [eol] : source.body.outside.slice(2, -1)
    expectedOutside = [
      ...body.outside.slice(0, 2),
      ...between.map((piece) => normalizeEol(piece).split("\n").join(eol)),
      body.outside.at(-1) ?? "",
    ]
  } else {
    const change = edit.update as UpdateEdit
    const refusal = "text" in change ? checkRegionContent(normalizeRegionContent(change.text)) : null
    if (refusal !== null) {
      return { ok: false, message: `The update cannot be saved. ${refusal}` }
    }
    if (change.kind === "add") {
      const added = {
        id: change.id,
        at: change.at,
        editedAt: change.editedAt ?? null,
        deletedAt: null,
        text: normalizeRegionContent(change.text),
      }
      const attributes = updateAttributes(change.attributes ?? [], added)
      // Before the marker that ends the region, followed by the blank line that separates it from that marker.
      splice = { start: region.end, end: region.end, text: renderUpdateBlock({ ...added, attributes }, eol) + eol }
      expected = [...current.map(updateValues), updateValues({ ...added, attributes })]
      expectedOutside = [...body.outside.slice(0, -1), eol, body.outside.at(-1) ?? ""]
    } else {
      const found = current.find((update) => update.id === change.id)
      if (found === undefined) {
        return { ok: false, message: `The update "${change.id}" is not in the file.` }
      }
      const next =
        change.kind === "edit"
          ? { ...found, text: normalizeRegionContent(change.text), editedAt: change.editedAt }
          : change.kind === "delete"
            ? { ...found, text: TOMBSTONE_TEXT, deletedAt: change.deletedAt }
            : { ...found, text: normalizeRegionContent(change.text), deletedAt: null }
      const attributes = updateAttributes(found.attributes, next)
      splice = { ...found.block, text: renderUpdateBlock({ ...next, attributes }, eol) }
      expected = current.map((update) => updateValues(update.id === change.id ? { ...next, attributes } : update))
    }
  }

  const bytes = encode(applySplices(text, [splice]), document.bom)
  const result = parseIssueFile(bytes)
  if (!result.ok) {
    return { ok: false, message: `The change would damage the file. ${result.problem.message}` }
  }
  const after = result.document
  const none = new Set<string>()
  const checks: [string, unknown, unknown][] = [
    ["the frontmatter values", after.fields, document.fields],
    ["the description", after.body.description.text, body.description.text],
    ["the updates", after.body.updates.map(updateValues), expected],
    ["the text outside the regions", after.body.outside, expectedOutside],
    [
      "the other frontmatter entries",
      untouchedPairs(after.frontmatter, none),
      untouchedPairs(document.frontmatter, none),
    ],
    ["the byte-order mark", after.bom, document.bom],
  ]
  for (const [what, actual, wanted] of checks) {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
      return { ok: false, message: `The change cannot be applied safely: it would alter ${what}.` }
    }
  }
  return { ok: true, changed: true, document: after }
}

/** The value of a key that napkid does not know: text, a whole number, or such values by name, one level deep. */
export type ExtraValue = string | number | { readonly [key: string]: string | number }

export interface NewIssue {
  readonly id: number
  readonly title: string
  readonly status: string
  readonly rank: string
  readonly priority: string | null
  readonly dueDate: string | null
  readonly tags: readonly string[]
  readonly createdAt: string
  /** The time of creation, unless the issue comes with another. */
  readonly updatedAt?: string
  readonly completedAt: string | null
  readonly archivedAt?: string | null
  readonly description: string
  /**
   * Keys that napkid does not know, written behind its own. It keeps them through every edit and
   * never reads them (INV-2, spec 6.7): a program that brings issues from elsewhere says here where
   * each came from.
   */
  readonly extra?: Readonly<Record<string, ExtraValue>>
}

const EXTRA_KEY = /^[a-z][a-z0-9_]*$/

/** The lines of the extra keys, or the name that cannot be one. */
function extraLines(extra: Readonly<Record<string, ExtraValue>>): { lines: string[] } | { refused: string } {
  const known: readonly string[] = KEY_ORDER
  const scalar = (value: string | number): string | null =>
    typeof value === "string" ? renderQuoted(value) : Number.isSafeInteger(value) ? String(value) : null
  const lines: string[] = []
  for (const [key, value] of Object.entries(extra)) {
    if (!EXTRA_KEY.test(key) || known.includes(key)) {
      return { refused: key }
    }
    if (typeof value !== "object") {
      const rendered = scalar(value)
      if (rendered === null) {
        return { refused: key }
      }
      lines.push(`${key}: ${rendered}`)
      continue
    }
    lines.push(`${key}:`)
    for (const [inner, innerValue] of Object.entries(value)) {
      const rendered = scalar(innerValue)
      if (!EXTRA_KEY.test(inner) || rendered === null) {
        return { refused: inner }
      }
      lines.push(`  ${inner}: ${rendered}`)
    }
  }
  return { lines }
}

/** The text of a new issue file in the layout of spec 6.1, checked by reading it back (W3, W4). */
export function renderNewIssue(issue: NewIssue): EditResult {
  const description = normalizeRegionContent(issue.description)
  const refusal = checkRegionContent(description)
  if (refusal !== null) {
    return { ok: false, message: `The description cannot be saved. ${refusal}` }
  }
  const extra = extraLines(issue.extra ?? {})
  if ("refused" in extra) {
    return { ok: false, message: `"${extra.refused}" cannot be an extra key of the frontmatter.` }
  }
  const updatedAt = issue.updatedAt ?? issue.createdAt
  const archivedAt = issue.archivedAt ?? null
  const eol: Eol = "\n"
  const lines = [
    "---",
    `id: ${issue.id}`,
    `title: ${renderQuoted(issue.title)}`,
    `status: ${renderPlain(issue.status)}`,
    `rank: ${renderQuoted(issue.rank)}`,
    ...(issue.priority === null ? [] : [`priority: ${renderPlain(issue.priority)}`]),
    ...(issue.dueDate === null ? [] : [`due_date: ${renderQuoted(issue.dueDate)}`]),
    ...(issue.tags.length === 0 ? [] : ["tags:", ...issue.tags.map((tag) => `  - ${renderPlain(tag)}`)]),
    `created_at: ${renderQuoted(issue.createdAt)}`,
    `updated_at: ${renderQuoted(updatedAt)}`,
    ...(issue.completedAt === null ? [] : [`completed_at: ${renderQuoted(issue.completedAt)}`]),
    ...(archivedAt === null ? [] : [`archived_at: ${renderQuoted(archivedAt)}`]),
    ...extra.lines,
    "---",
  ]
  const result = parseIssueFile(encode(lines.join(eol) + eol + renderBody(description, eol), false))
  if (!result.ok) {
    return { ok: false, message: `The issue cannot be written. ${result.problem.message}` }
  }
  const { fields, body, frontmatter } = result.document
  const expected: IssueFields = {
    id: issue.id,
    title: issue.title,
    status: issue.status,
    rank: issue.rank,
    priority: issue.priority,
    dueDate: issue.dueDate,
    tags: [...issue.tags],
    createdAt: issue.createdAt,
    updatedAt,
    completedAt: issue.completedAt,
    archivedAt,
    unarchivedAt: null,
    trashedAt: null,
    restoredAt: null,
  }
  const kept = Object.entries(issue.extra ?? {}).every(
    ([key, value]) => JSON.stringify(findPair(frontmatter, key)?.value?.toJSON()) === JSON.stringify(value),
  )
  if (JSON.stringify(fields) !== JSON.stringify(expected) || body.description.text !== description || !kept) {
    return { ok: false, message: "The issue cannot be written: its values do not survive being read back." }
  }
  return { ok: true, changed: true, document: result.document }
}
