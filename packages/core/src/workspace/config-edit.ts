import { CONFIGURABLE_FIELDS, validateWorkspaceConfig, type WorkspaceConfig } from "@napkid/contracts"
import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  type Pair,
  type ParsedNode,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from "yaml"
import { applySplices, renderPlain, renderQuoted, type Splice } from "../issues/frontmatter"
import { detectEol, type Eol } from "../markdown/lines"
import { readConfig } from "./config"

// `config.yaml` is changed the way an issue file is (spec 6.6, docs/_internal/adr/0006): the text that is there
// is edited in place, by the positions the YAML parser reports, and nothing is printed through the
// parser. Comments, keys napkid does not know, and the layout a person chose stay as they are (INV-2).

export type ConfigEditResult =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly changed: boolean }
  | { readonly ok: false; readonly message: string }

type MapNode = YAMLMap.Parsed
type PairNode = Pair<ParsedNode, ParsedNode | null>
type ScalarValue = string | number | boolean | null

interface Option {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly category?: string
}
type OptionField = "name" | "category" | "color"

const BOM = String.fromCharCode(0xfeff)
const INDENT = /^[ \t]*$/

const REFUSAL =
  "napkid cannot change config.yaml the way it is written without changing something else in it. " +
  "Nothing was saved. Change the file by hand, in another program."

/** The file is laid out in a way this module has no edit for. The caller answers with a refusal. */
class Unsupported extends Error {
  override readonly name = "Unsupported"
}

function lineStart(text: string, offset: number): number {
  return text.lastIndexOf("\n", offset - 1) + 1
}

/** The offset just past the line that `offset` ends, or is in. */
function endOfLine(text: string, offset: number): number {
  if (offset > 0 && text[offset - 1] === "\n") {
    return offset
  }
  const feed = text.indexOf("\n", offset)
  return feed === -1 ? text.length : feed + 1
}

function pairOf(map: MapNode, key: string): PairNode {
  const pair = map.items.find((item) => isScalar(item.key) && item.key.value === key)
  if (pair === undefined) {
    throw new Unsupported()
  }
  return pair
}

function mapOf(map: MapNode, key: string): MapNode {
  const value = pairOf(map, key).value
  if (!isMap(value)) {
    throw new Unsupported()
  }
  return value
}

/** Where the colon of a pair is. */
function colonOf(pair: PairNode): number {
  const colon = pair.srcToken?.sep?.find((token) => token.type === "map-value-ind")
  if (colon === undefined) {
    throw new Unsupported()
  }
  return colon.offset
}

function render(value: ScalarValue, style: "plain" | "quoted"): string {
  if (value === null) {
    return "null"
  }
  if (typeof value !== "string") {
    return String(value)
  }
  return style === "quoted" ? renderQuoted(value) : renderPlain(value)
}

/** Puts a scalar where the value of a pair is. A comment behind the value stays where it is. */
function scalarSplice(text: string, pair: PairNode, rendered: string, eol: Eol): Splice {
  const { value } = pair
  if (value !== null && (isScalar(value) || isAlias(value)) && pair.srcToken?.value !== undefined) {
    const [from, to] = value.range
    // A block scalar ends with its last line; a value on one line does not include the line ending.
    return { start: from, end: to, text: `${rendered}${text.slice(from, to).endsWith("\n") ? eol : ""}` }
  }
  if (value === null || isScalar(value)) {
    // `key:` with nothing after it. The value goes behind the colon, in front of any comment.
    const colon = colonOf(pair)
    return { start: colon + 1, end: colon + 1, text: ` ${rendered}` }
  }
  throw new Unsupported()
}

function flowOption(option: Option): string {
  const category = option.category === undefined ? "" : `category: ${option.category}, `
  return `{ id: ${renderPlain(option.id)}, name: ${renderPlain(option.name)}, ${category}color: ${renderQuoted(option.color)} }`
}

function blockOption(option: Option, indent: string, eol: Eol): string {
  return [
    `${indent}- id: ${renderPlain(option.id)}`,
    `${indent}  name: ${renderPlain(option.name)}`,
    ...(option.category === undefined ? [] : [`${indent}  category: ${option.category}`]),
    `${indent}  color: ${renderQuoted(option.color)}`,
  ]
    .map((line) => `${line}${eol}`)
    .join("")
}

/**
 * The edits that turn one list of options into another (spec 7.4, 7.5).
 *
 * An option that stays keeps its source text, with only the values that differ replaced, wherever it
 * ends up in the list. In a list written as lines, an option is its lines together with the comment
 * and blank lines directly above it: they move with it, and they go with it when it is deleted.
 */
function optionSplices(
  text: string,
  section: MapNode,
  from: readonly Option[],
  to: readonly Option[],
  fields: readonly OptionField[],
  eol: Eol,
): Splice[] {
  const pair = pairOf(section, "options")
  const seq = pair.value
  if (!isSeq(seq) || seq.items.length !== from.length) {
    throw new Unsupported()
  }
  const list: YAMLSeq.Parsed = seq
  const known = new Map<string, { readonly node: MapNode; readonly index: number; readonly option: Option }>()
  from.forEach((option, index) => {
    const node = list.items[index]
    if (!isMap(node)) {
      throw new Unsupported()
    }
    known.set(option.id, { node, index, option })
  })

  /** The values of an option that stays, where they differ. */
  const inner = (option: Option): Splice[] => {
    const before = known.get(option.id)
    if (before === undefined) {
      return []
    }
    return fields
      .filter((field) => before.option[field] !== option[field])
      .map((field) =>
        // A color starts with "#", which is no plain word, so it is quoted like every such value.
        scalarSplice(text, pairOf(before.node, field), render(option[field] ?? null, "plain"), eol),
      )
  }
  if (to.length === from.length && to.every((option, index) => option.id === from[index]?.id)) {
    return to.flatMap(inner)
  }

  /** A stretch of the source that belongs to an option that stays, with its changed values. */
  const reused = (option: Option, start: number, end: number): string =>
    applySplices(
      text.slice(start, end),
      inner(option).map((splice) => ({ start: splice.start - start, end: splice.end - start, text: splice.text })),
    )

  if (list.flow !== true && list.srcToken?.type === "block-seq") {
    const marks = list.srcToken.items.map((item) => item.start.find((part) => part.type === "seq-item-ind")?.offset)
    const ends = list.items.map((node) => endOfLine(text, node.range[2]))
    const mark = marks[0]
    const last = ends.at(-1)
    if (mark === undefined || last === undefined || marks.length !== from.length) {
      throw new Unsupported()
    }
    const first = lineStart(text, mark)
    const indent = text.slice(first, mark)
    if (!INDENT.test(indent)) {
      throw new Unsupported()
    }
    if (to.length === 0) {
      return [{ start: colonOf(pair) + 1, end: last, text: ` []${eol}` }]
    }
    const head = list.items[0]
    const onOneLine = isMap(head) && head.flow === true
    const pieces = to.map((option) => {
      const before = known.get(option.id)
      if (before === undefined) {
        return onOneLine ? `${indent}- ${flowOption(option)}${eol}` : blockOption(option, indent, eol)
      }
      const start = before.index === 0 ? first : ends[before.index - 1]
      const end = ends[before.index]
      if (start === undefined || end === undefined) {
        throw new Unsupported()
      }
      const lines = reused(option, start, end)
      return lines.endsWith("\n") ? lines : `${lines}${eol}`
    })
    return [{ start: first, end: last, text: pieces.join("") }]
  }

  const [valueStart, valueEnd] = list.range
  if (from.length === 0 && section.flow !== true) {
    // An empty list in a file that is written line by line gets its options as lines.
    const keyStart = pair.key.range[0]
    const indent = text.slice(lineStart(text, keyStart), keyStart)
    if (INDENT.test(indent)) {
      return [
        {
          start: colonOf(pair) + 1,
          end: valueEnd,
          text: to.map((option) => `${eol}${indent}  - ${flowOption(option)}`).join(""),
        },
      ]
    }
  }
  const items = to.map((option) => {
    const before = known.get(option.id)
    return before === undefined ? flowOption(option) : reused(option, before.node.range[0], before.node.range[1])
  })
  return [{ start: valueStart, end: valueEnd, text: `[${items.join(", ")}]` }]
}

function plan(text: string, root: MapNode, from: WorkspaceConfig, to: WorkspaceConfig, eol: Eol): Splice[] {
  const splices: Splice[] = []
  const set = (map: MapNode, key: string, before: ScalarValue, after: ScalarValue, style: "plain" | "quoted") => {
    if (before !== after) {
      splices.push(scalarSplice(text, pairOf(map, key), render(after, style), eol))
    }
  }
  set(mapOf(root, "workspace"), "name", from.workspace.name, to.workspace.name, "quoted")
  const fields = mapOf(root, "fields")
  for (const field of CONFIGURABLE_FIELDS) {
    const map = mapOf(fields, field)
    set(map, "mode", from.fields[field].mode, to.fields[field].mode, "plain")
    set(map, "visibility", from.fields[field].visibility, to.fields[field].visibility, "plain")
  }
  const statuses = mapOf(root, "statuses")
  set(statuses, "default", from.statuses.default, to.statuses.default, "plain")
  splices.push(
    ...optionSplices(text, statuses, from.statuses.options, to.statuses.options, ["name", "category", "color"], eol),
  )
  const priorities = mapOf(root, "priorities")
  set(priorities, "default", from.priorities.default, to.priorities.default, "plain")
  splices.push(
    ...optionSplices(text, priorities, from.priorities.options, to.priorities.options, ["name", "color"], eol),
  )
  const automatic = mapOf(mapOf(root, "archiving"), "automatic")
  set(automatic, "enabled", from.archiving.automatic.enabled, to.archiving.automatic.enabled, "plain")
  set(automatic, "after_days", from.archiving.automatic.after_days, to.archiving.automatic.after_days, "plain")
  set(
    mapOf(root, "configuration_history"),
    "max_revisions",
    from.configuration_history.max_revisions,
    to.configuration_history.max_revisions,
    "plain",
  )
  return splices
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Everything a configuration file says that is not the configuration: the keys napkid does not know,
 * wherever they are. Options are looked at by ID, and only the ones named, so that a list may change
 * its order and lose the options that were deleted.
 */
function foreignContent(file: unknown, kept: Readonly<Record<"statuses" | "priorities", ReadonlySet<string>>>): string {
  const at = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined)
  const rest = (value: unknown, known: readonly string[]): [string, unknown][] =>
    isRecord(value) ? Object.entries(value).filter(([key]) => !known.includes(key)) : []
  const options = (section: "statuses" | "priorities", known: readonly string[]): [string, unknown][] => {
    const list = at(at(file, section), "options")
    const found: [string, unknown][] = []
    for (const option of Array.isArray(list) ? list : []) {
      const id = at(option, "id")
      if (typeof id === "string" && kept[section].has(id)) {
        found.push([id, rest(option, known)])
      }
    }
    return found.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  }
  const fields = at(file, "fields")
  const archiving = at(file, "archiving")
  return JSON.stringify([
    rest(file, [
      "schema_version",
      "workspace",
      "fields",
      "statuses",
      "priorities",
      "archiving",
      "configuration_history",
    ]),
    rest(at(file, "workspace"), ["name"]),
    rest(fields, CONFIGURABLE_FIELDS),
    CONFIGURABLE_FIELDS.map((field) => rest(at(fields, field), ["mode", "visibility"])),
    rest(at(file, "statuses"), ["default", "options"]),
    options("statuses", ["id", "name", "category", "color"]),
    rest(at(file, "priorities"), ["default", "options"]),
    options("priorities", ["id", "name", "color"]),
    rest(archiving, ["automatic"]),
    rest(at(archiving, "automatic"), ["enabled", "after_days"]),
    rest(at(file, "configuration_history"), ["max_revisions"]),
  ])
}

function parse(text: string) {
  return parseDocument(text, { version: "1.2", keepSourceTokens: true, uniqueKeys: true, merge: false })
}

/**
 * Makes the bytes of a valid `config.yaml` say another configuration (spec 7.7).
 *
 * The result is read again before it is returned and must say exactly the configuration that was
 * asked for, with every unknown key still in it (W3 of spec 6.6, for the configuration). Otherwise
 * the edit is refused and the caller writes nothing. A configuration equal to the one in the file
 * gives the bytes back as they are.
 */
export function editConfig(current: Uint8Array, next: WorkspaceConfig): ConfigEditResult {
  const wanted = validateWorkspaceConfig(next)
  if (!wanted.ok) {
    return { ok: false, message: `The configuration is not valid. ${wanted.issues[0]?.message ?? ""}`.trim() }
  }
  const before = readConfig(current)
  if (before.kind !== "valid") {
    return { ok: false, message: "config.yaml is not a valid configuration as it is, so napkid does not change it." }
  }
  if (JSON.stringify(before.config) === JSON.stringify(wanted.config)) {
    return { ok: true, bytes: current, changed: false }
  }
  const decoded = new TextDecoder("utf-8", { ignoreBOM: true }).decode(current)
  const bom = decoded.startsWith(BOM)
  const text = bom ? decoded.slice(1) : decoded
  const document = parse(text)
  const root = document.contents
  let result: string
  try {
    if (!isMap(root)) {
      throw new Unsupported()
    }
    result = applySplices(text, plan(text, root, before.config, wanted.config, detectEol(text)))
  } catch (error) {
    if (error instanceof Unsupported) {
      return { ok: false, message: REFUSAL }
    }
    throw error
  }
  const bytes = new TextEncoder().encode(bom ? BOM + result : result)
  const after = readConfig(bytes)
  if (after.kind !== "valid" || JSON.stringify(after.config) !== JSON.stringify(wanted.config)) {
    return { ok: false, message: REFUSAL }
  }
  // An option that is new has nothing to keep, and one that was deleted keeps nothing.
  const staying = (section: "statuses" | "priorities"): Set<string> => {
    const now = new Set(wanted.config[section].options.map((option) => option.id))
    return new Set(before.config[section].options.map((option) => option.id).filter((id) => now.has(id)))
  }
  const kept = { statuses: staying("statuses"), priorities: staying("priorities") }
  if (foreignContent(document.toJS(), kept) !== foreignContent(parse(result).toJS(), kept)) {
    return { ok: false, message: REFUSAL }
  }
  return { ok: true, bytes, changed: true }
}
