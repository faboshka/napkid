import { normalizeTimestamp } from "@napkid/contracts"
import { contentHash } from "../persistence/hash"
import { type Eol, isBlank, type Line, normalizeEol, splitLines } from "./lines"

export type MarkerName =
  | "description:start"
  | "description:end"
  | "updates:start"
  | "updates:end"
  | "update:start"
  | "update:end"

export interface MarkerAttribute {
  readonly name: string
  readonly value: string
}

export interface Marker {
  readonly name: MarkerName
  readonly attributes: readonly MarkerAttribute[]
}

const MARKER =
  /^<!--[ \t]*napkid:(description|updates|update):(start|end)((?:[ \t]+[A-Za-z_][A-Za-z0-9_-]*="[^"]*")*)[ \t]*-->[ \t]*$/
const ATTRIBUTE = /([A-Za-z_][A-Za-z0-9_-]*)="([^"]*)"/g
const MARKER_LIKE = /^<!--[ \t]*napkid:/
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const UPDATE_HEADING = /^### \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC(?: \((?:edited|deleted)\))?[ \t]*$/

/**
 * Reads one line as a marker (spec 6.4): the whole line, from the first column. Attributes are allowed
 * on the start of an update only. Anything else is text, even if it resembles a marker.
 */
export function parseMarker(line: string): Marker | null {
  const match = MARKER.exec(line)
  if (match === null) {
    return null
  }
  const name = `${match[1]}:${match[2]}` as MarkerName
  const attributes = [...(match[3] ?? "").matchAll(ATTRIBUTE)].map((found) => ({
    name: found[1] as string,
    value: found[2] as string,
  }))
  if (attributes.length > 0 && name !== "update:start") {
    return null
  }
  return { name, attributes }
}

interface FenceState {
  readonly character: string
  readonly length: number
  readonly line: number
}

/**
 * Tracks fenced code blocks line by line (spec 6.5): a fence opens with three or more backticks or
 * tildes, indented at most three spaces, and closes with a run of the same character at least as long
 * and nothing after it. As in CommonMark, a backtick fence cannot open on a line that has another
 * backtick later on.
 */
function nextFence(open: FenceState | null, text: string, line: number): FenceState | null {
  const match = FENCE.exec(text)
  if (match === null) {
    return open
  }
  const run = match[1] as string
  const rest = match[2] as string
  const character = run[0] as string
  if (open === null) {
    return character === "`" && rest.includes("`") ? null : { character, length: run.length, line }
  }
  return character === open.character && run.length >= open.length && isBlank(rest) ? null : open
}

export interface FoundMarker extends Marker {
  /** Index into the lines of the body. */
  readonly line: number
}

export interface BodyScan {
  readonly lines: readonly Line[]
  readonly markers: readonly FoundMarker[]
  /** Line of a fence that is still open at the end, counted from 0. */
  readonly unclosedFence: number | null
  /** Lines outside fences that start like a marker but are not one. Text by the rules; a likely typo. */
  readonly lookalikes: readonly number[]
}

export function scanBody(text: string, from: number): BodyScan {
  const lines = splitLines(text, from)
  const markers: FoundMarker[] = []
  const lookalikes: number[] = []
  let fence: FenceState | null = null
  lines.forEach((line, index) => {
    const content = text.slice(line.start, line.end)
    const wasOpen = fence !== null
    fence = nextFence(fence, content, index)
    if (wasOpen || fence !== null) {
      return
    }
    const marker = parseMarker(content)
    if (marker !== null) {
      markers.push({ ...marker, line: index })
    } else if (MARKER_LIKE.test(content)) {
      lookalikes.push(index)
    }
  })
  return { lines, markers, unclosedFence: (fence as FenceState | null)?.line ?? null, lookalikes }
}

export interface Region {
  /** Offset just past the line of the start marker. */
  readonly start: number
  /** Offset of the line of the end marker. */
  readonly end: number
}

export interface ParsedUpdate {
  readonly id: string
  readonly at: string
  readonly editedAt: string | null
  readonly deletedAt: string | null
  /** Every attribute of the marker as written, including ones the app does not know (INV-2). */
  readonly attributes: readonly MarkerAttribute[]
  readonly text: string
  readonly hash: string
  /** The whole block in the file: from the line of its start marker to the end of the line of its end marker. */
  readonly block: Region
}

export interface ParsedBody {
  /** `unmarked`: the body has no markers at all and is the description as a whole (spec 6.7). */
  readonly layout: "marked" | "unmarked"
  readonly description: { readonly text: string; readonly hash: string; readonly region: Region }
  readonly updates: readonly ParsedUpdate[]
  /** What lies between the markers of the updates region. `null` for a body without markers. */
  readonly updatesRegion: Region | null
  /** The text outside the managed regions, in file order. The app keeps it and never shows it. */
  readonly outside: readonly string[]
}

export interface BodyProblem {
  readonly message: string
  /** Line within the body, counted from 0. */
  readonly line?: number
}

function contentOf(text: string, lines: readonly Line[], first: number, last: number): string {
  let from = first
  let to = last
  while (from < to && isBlank(text.slice(lines[from]?.start, lines[from]?.end))) {
    from += 1
  }
  while (to > from && isBlank(text.slice(lines[to - 1]?.start, lines[to - 1]?.end))) {
    to -= 1
  }
  return lines
    .slice(from, to)
    .map((line) => text.slice(line.start, line.end))
    .join("\n")
}

function regionHash(text: string): string {
  return contentHash(normalizeEol(text))
}

const NEXT_MARKER: Record<string, readonly MarkerName[]> = {
  "before description": ["description:start"],
  "in description": ["description:end"],
  "after description": ["updates:start"],
  "in updates": ["update:start", "updates:end"],
  "in update": ["update:end"],
  done: [],
}

function markerText(name: MarkerName): string {
  return `<!-- napkid:${name} -->`
}

function hints(scan: BodyScan): string {
  const notes: string[] = []
  if (scan.unclosedFence !== null) {
    notes.push(
      ` A code fence opened on line ${scan.unclosedFence + 1} of the body is never closed, so every marker after it counts as code.`,
    )
  }
  if (scan.lookalikes.length > 0) {
    const list = scan.lookalikes.map((line) => line + 1).join(", ")
    notes.push(` Body line ${list} looks like a marker but is not written as one.`)
  }
  return notes.join("")
}

function readUpdate(
  start: FoundMarker,
  text: string,
  scan: BodyScan,
  end: number,
): Omit<ParsedUpdate, "block"> | BodyProblem {
  const names = start.attributes.map((attribute) => attribute.name)
  if (new Set(names).size !== names.length) {
    return { message: "An update marker repeats an attribute.", line: start.line }
  }
  const value = (name: string): string | undefined =>
    start.attributes.find((attribute) => attribute.name === name)?.value
  const id = value("id")
  if (id === undefined || id === "") {
    return { message: 'An update marker has no "id".', line: start.line }
  }
  const timestamps: Record<"at" | "edited_at" | "deleted_at", string | null> = {
    at: null,
    edited_at: null,
    deleted_at: null,
  }
  for (const name of ["at", "edited_at", "deleted_at"] as const) {
    const raw = value(name)
    if (raw === undefined) {
      continue
    }
    const normalized = normalizeTimestamp(raw)
    if (normalized === null) {
      return { message: `The "${name}" of update "${id}" is not a UTC timestamp.`, line: start.line }
    }
    timestamps[name] = normalized
  }
  if (timestamps.at === null) {
    return { message: `Update "${id}" has no "at" timestamp.`, line: start.line }
  }
  let first = start.line + 1
  while (first < end && isBlank(text.slice(scan.lines[first]?.start, scan.lines[first]?.end))) {
    first += 1
  }
  // The heading the app writes above an update repeats the marker and is not part of the content (spec 6.4).
  if (first < end && UPDATE_HEADING.test(text.slice(scan.lines[first]?.start, scan.lines[first]?.end))) {
    first += 1
  }
  const content = contentOf(text, scan.lines, first, end)
  return {
    id,
    at: timestamps.at,
    editedAt: timestamps.edited_at,
    deletedAt: timestamps.deleted_at,
    attributes: start.attributes,
    text: content,
    hash: regionHash(content),
  }
}

/**
 * Reads the body of an issue file: everything after the frontmatter (spec 6.4, 6.5). Never throws. A
 * body without any marker is valid and is the description as a whole; a body with markers must have
 * exactly one description region followed by exactly one updates region.
 */
export function parseBody(
  text: string,
  from: number,
): { ok: true; body: ParsedBody } | { ok: false; problem: BodyProblem } {
  const scan = scanBody(text, from)
  const { lines, markers } = scan
  const lineStart = (index: number): number => lines[index]?.start ?? text.length
  const lineNext = (index: number): number => lines[index]?.next ?? text.length

  if (markers.length === 0) {
    const description = contentOf(text, lines, 0, lines.length)
    return {
      ok: true,
      body: {
        layout: "unmarked",
        description: { text: description, hash: regionHash(description), region: { start: from, end: text.length } },
        updates: [],
        updatesRegion: null,
        outside: [],
      },
    }
  }

  let state = "before description"
  let descriptionStart = -1
  let descriptionEnd = -1
  let updateStart: FoundMarker | null = null
  let updatesStart = -1
  let updatesEnd = -1
  let outsideFrom = from
  const outside: string[] = []
  const updates: ParsedUpdate[] = []

  for (const marker of markers) {
    const expected = NEXT_MARKER[state] ?? []
    if (!expected.includes(marker.name)) {
      const wanted =
        expected.length === 0 ? "no further marker" : expected.map((name) => `"${markerText(name)}"`).join(" or ")
      return {
        ok: false,
        problem: {
          message: `Unexpected marker "${markerText(marker.name)}": expected ${wanted}.${hints(scan)}`,
          line: marker.line,
        },
      }
    }
    switch (marker.name) {
      case "description:start":
        outside.push(text.slice(outsideFrom, lineStart(marker.line)))
        descriptionStart = marker.line
        state = "in description"
        break
      case "description:end":
        descriptionEnd = marker.line
        outsideFrom = lineNext(marker.line)
        state = "after description"
        break
      case "updates:start":
        outside.push(text.slice(outsideFrom, lineStart(marker.line)))
        outsideFrom = lineNext(marker.line)
        updatesStart = marker.line
        state = "in updates"
        break
      case "update:start":
        outside.push(text.slice(outsideFrom, lineStart(marker.line)))
        updateStart = marker
        state = "in update"
        break
      case "update:end": {
        const update = readUpdate(updateStart as FoundMarker, text, scan, marker.line)
        if ("message" in update) {
          return { ok: false, problem: update }
        }
        if (updates.some((other) => other.id === update.id)) {
          return {
            ok: false,
            problem: { message: `Two updates have the ID "${update.id}".`, line: (updateStart as FoundMarker).line },
          }
        }
        updates.push({
          ...update,
          block: { start: lineStart((updateStart as FoundMarker).line), end: lineNext(marker.line) },
        })
        outsideFrom = lineNext(marker.line)
        state = "in updates"
        break
      }
      case "updates:end":
        outside.push(text.slice(outsideFrom, lineStart(marker.line)))
        outsideFrom = lineNext(marker.line)
        updatesEnd = marker.line
        state = "done"
        break
    }
  }
  if (state !== "done") {
    const missing = (NEXT_MARKER[state] ?? []).at(-1) as MarkerName
    return { ok: false, problem: { message: `The marker "${markerText(missing)}" is missing.${hints(scan)}` } }
  }
  outside.push(text.slice(outsideFrom))

  const description = contentOf(text, lines, descriptionStart + 1, descriptionEnd)
  return {
    ok: true,
    body: {
      layout: "marked",
      description: {
        text: description,
        hash: regionHash(description),
        region: { start: lineNext(descriptionStart), end: lineStart(descriptionEnd) },
      },
      updates,
      updatesRegion: { start: lineNext(updatesStart), end: lineStart(updatesEnd) },
      outside,
    },
  }
}

/**
 * Checks text the user wants to save into a description or an update (W4, spec 6.6): its code fences
 * must be balanced and no line outside a fence may be a marker, or the file would stop parsing.
 * Returns the reason for a refusal, or `null`.
 */
export function checkRegionContent(content: string): string | null {
  const scan = scanBody(content, 0)
  if (scan.unclosedFence !== null) {
    return `The code fence opened on line ${scan.unclosedFence + 1} is never closed.`
  }
  const marker = scan.markers[0]
  if (marker !== undefined) {
    return `Line ${marker.line + 1} is a napkid marker. Put it inside a code fence to keep it as text.`
  }
  return null
}

/** Text as it is stored in a region: LF line endings, no blank lines around it. */
export function normalizeRegionContent(content: string): string {
  const lines = normalizeEol(content).split("\n")
  while (lines.length > 0 && isBlank(lines[0] as string)) {
    lines.shift()
  }
  while (lines.length > 0 && isBlank(lines.at(-1) as string)) {
    lines.pop()
  }
  return lines.join("\n")
}

/**
 * The lines between two marker lines for the given content: a blank line, the content, a blank line. An
 * empty region is one blank line.
 */
export function renderRegionContent(content: string, eol: Eol): string {
  return content === "" ? eol : `${eol}${content.split("\n").join(eol)}${eol}${eol}`
}

/** What a deleted update holds in place of its text (spec 8.5). */
export const TOMBSTONE_TEXT = "*This update was deleted.*"

const KNOWN_UPDATE_ATTRIBUTES = ["id", "at", "edited_at", "deleted_at"]

/**
 * The attributes of an update marker after a change. Attributes the app does not know stay where they
 * are, with their values (INV-2); a known one keeps its place, and a new one follows the known ones.
 */
export function updateAttributes(
  current: readonly MarkerAttribute[],
  values: {
    readonly id: string
    readonly at: string
    readonly editedAt: string | null
    readonly deletedAt: string | null
  },
): MarkerAttribute[] {
  const wanted: Record<string, string | null> = {
    id: values.id,
    at: values.at,
    edited_at: values.editedAt,
    deleted_at: values.deletedAt,
  }
  const result: MarkerAttribute[] = []
  for (const attribute of current) {
    if (!KNOWN_UPDATE_ATTRIBUTES.includes(attribute.name)) {
      result.push(attribute)
    } else if (wanted[attribute.name] != null) {
      result.push({ name: attribute.name, value: wanted[attribute.name] as string })
    }
  }
  for (const name of KNOWN_UPDATE_ATTRIBUTES) {
    const value = wanted[name]
    if (value != null && !result.some((attribute) => attribute.name === name)) {
      const lastKnown = result.findLastIndex((attribute) => KNOWN_UPDATE_ATTRIBUTES.includes(attribute.name))
      result.splice(lastKnown + 1, 0, { name, value })
    }
  }
  return result
}

/**
 * An update as the app writes it (spec 6.1, 8.5): its markers, the heading that repeats the time, and
 * the content. The result ends with a line break.
 */
export function renderUpdateBlock(
  update: {
    readonly attributes: readonly MarkerAttribute[]
    readonly at: string
    readonly editedAt: string | null
    readonly deletedAt: string | null
    readonly text: string
  },
  eol: Eol,
): string {
  const attributes = update.attributes.map((attribute) => `${attribute.name}="${attribute.value}"`).join(" ")
  const state = update.deletedAt !== null ? " (deleted)" : update.editedAt !== null ? " (edited)" : ""
  const heading = `### ${update.at.slice(0, 10)} ${update.at.slice(11, 16)} UTC${state}`
  return [
    `<!-- napkid:update:start ${attributes} -->`,
    "",
    heading,
    "",
    ...update.text.split("\n"),
    "",
    "<!-- napkid:update:end -->",
    "",
  ].join(eol)
}

/** The standard body of an issue file (spec 6.1), starting right after the frontmatter. */
export function renderBody(description: string, eol: Eol): string {
  return [
    "",
    "## Description",
    "",
    `<!-- napkid:description:start -->${eol}${renderRegionContent(description, eol)}<!-- napkid:description:end -->`,
    "",
    "## Updates",
    "",
    "<!-- napkid:updates:start -->",
    "",
    "<!-- napkid:updates:end -->",
    "",
  ].join(eol)
}

export { regionHash }
