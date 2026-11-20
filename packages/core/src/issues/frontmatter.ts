import {
  type Document,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  type Pair,
  type ParsedNode,
  parseDocument,
  type Scalar,
  visit,
  type YAMLMap,
} from "yaml"
import { type Eol, splitLines } from "../markdown/lines"

const DELIMITER = /^---[ \t]*$/

export interface Frontmatter {
  /** The YAML between the delimiter lines. */
  readonly yaml: string
  /** Offset of `yaml` within the file text. */
  readonly offset: number
  readonly document: Document.Parsed
  readonly map: YAMLMap.Parsed
  /** Offset just past the closing delimiter line: where the body starts. */
  readonly bodyStart: number
  /** False when the file ends right after the closing delimiter, with no line ending. */
  readonly closed: boolean
  /** The whitespace in front of every key; empty unless the whole mapping is indented. */
  readonly indent: string
}

export type FrontmatterResult =
  | { readonly ok: true; readonly frontmatter: Frontmatter }
  | {
      readonly ok: false
      readonly code: "frontmatter-missing" | "frontmatter-invalid"
      readonly message: string
      /** Line of the file, counted from 1. */
      readonly line?: number
    }

/**
 * Finds and parses the frontmatter: the first block of the file, between two `---` lines, read as
 * YAML 1.2 (spec 6.3). Never throws.
 */
export function parseFrontmatter(text: string): FrontmatterResult {
  const lines = splitLines(text)
  const first = lines[0]
  if (first === undefined || !DELIMITER.test(text.slice(first.start, first.end))) {
    return { ok: false, code: "frontmatter-missing", message: 'The file does not start with a "---" line.', line: 1 }
  }
  const closing = lines.findIndex((line, index) => index > 0 && DELIMITER.test(text.slice(line.start, line.end)))
  const last = lines[closing]
  if (last === undefined) {
    return { ok: false, code: "frontmatter-invalid", message: 'The frontmatter is not closed by a "---" line.' }
  }
  const offset = first.next
  const yaml = text.slice(offset, last.start)
  const document = parseDocument(yaml, { version: "1.2", keepSourceTokens: true, uniqueKeys: true, merge: false })
  const error = document.errors[0]
  if (error !== undefined) {
    // The library appends the position and a source excerpt; the position is reported separately.
    const message = (error.message.split("\n")[0] ?? "").replace(/ at line \d+, column \d+:?$/, "").replace(/\.$/, "")
    const yamlLine = error.linePos?.[0].line
    return {
      ok: false,
      code: "frontmatter-invalid",
      message: `The frontmatter is not valid YAML: ${message}.`,
      ...(yamlLine === undefined ? {} : { line: yamlLine + 1 }),
    }
  }
  // The parser accepts an alias without an anchor and fails only when the value is used.
  let dangling: string | null = null
  visit(document, {
    Alias(_key, alias) {
      if (alias.resolve(document) === undefined) {
        dangling = alias.source
      }
    },
  })
  if (dangling !== null) {
    return {
      ok: false,
      code: "frontmatter-invalid",
      message: `The frontmatter is not valid YAML: the alias "*${dangling}" refers to an anchor that does not exist.`,
    }
  }
  const map = document.contents
  if (!isMap(map) || map.flow === true) {
    return {
      ok: false,
      code: "frontmatter-invalid",
      message: "The frontmatter must be a list of keys and values, one key per line.",
      line: 2,
    }
  }
  const firstKey = map.items[0]?.key
  const keyStart = firstKey?.range?.[0] ?? 0
  return {
    ok: true,
    frontmatter: {
      yaml,
      offset,
      document,
      map,
      bodyStart: last.next,
      closed: last.next > last.end,
      indent: yaml.slice(lineStart(yaml, keyStart), keyStart),
    },
  }
}

export type FrontmatterPair = Pair<ParsedNode, ParsedNode | null>

function keyName(pair: FrontmatterPair): string | null {
  return isScalar(pair.key) && typeof pair.key.value === "string" ? pair.key.value : null
}

export function findPair(frontmatter: Frontmatter, key: string): FrontmatterPair | undefined {
  return frontmatter.map.items.find((pair) => keyName(pair) === key)
}

export type TextValue =
  | { readonly kind: "absent" }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "invalid" }

function scalarText(scalar: Scalar): TextValue {
  if (scalar.value === null) {
    return { kind: "absent" }
  }
  if (typeof scalar.value === "string") {
    return { kind: "text", value: scalar.value }
  }
  // An unquoted `404` or `true` is text to the person who wrote it, whatever YAML makes of it.
  if (scalar.type === "PLAIN" && typeof scalar.source === "string") {
    return { kind: "text", value: scalar.source }
  }
  return { kind: "invalid" }
}

/** Reads a value that should be text. `null` and a missing key both count as absent (spec 6.3). */
export function readText(frontmatter: Frontmatter, node: ParsedNode | null | undefined): TextValue {
  if (node === null || node === undefined) {
    return { kind: "absent" }
  }
  if (isScalar(node)) {
    return scalarText(node)
  }
  if (isAlias(node)) {
    const target = node.resolve(frontmatter.document)
    return isScalar(target) ? scalarText(target) : { kind: "invalid" }
  }
  return { kind: "invalid" }
}

/** Reads `id`: an integer written as plain decimal digits (spec 6.3). Anything else is `null`. */
export function readId(frontmatter: Frontmatter): number | null {
  const node = findPair(frontmatter, "id")?.value
  if (!isScalar(node) || node.type !== "PLAIN" || typeof node.value !== "number") {
    return null
  }
  return typeof node.source === "string" && /^[0-9]+$/.test(node.source) && Number.isSafeInteger(node.value)
    ? node.value
    : null
}

/** Reads a list of text values. `null` when the value is not a list of text. */
export function readTextList(frontmatter: Frontmatter, node: ParsedNode | null | undefined): string[] | null {
  if (node === null || node === undefined || (isScalar(node) && node.value === null)) {
    return []
  }
  if (!isSeq(node)) {
    return null
  }
  const values: string[] = []
  for (const item of node.items) {
    const value = readText(frontmatter, item as ParsedNode | null)
    if (value.kind !== "text") {
      return null
    }
    values.push(value.value)
  }
  return values
}

function lineStart(yaml: string, offset: number): number {
  return yaml.lastIndexOf("\n", offset - 1) + 1
}

function lineEnd(yaml: string, offset: number): number {
  const feed = yaml.indexOf("\n", offset)
  return feed === -1 ? yaml.length : feed + 1
}

/** The lines a pair occupies: from the start of its key line to the end of its value. */
function pairSpan(frontmatter: Frontmatter, pair: FrontmatterPair): [number, number] {
  const { yaml } = frontmatter
  const keyRange = pair.key.range
  let end = pair.value?.range?.[2] ?? keyRange[2]
  if (end === 0 || yaml[end - 1] !== "\n") {
    end = lineEnd(yaml, end)
  }
  return [lineStart(yaml, keyRange[0]), end]
}

/** The source of every pair except the named ones, in order: what an edit must leave untouched. */
export function untouchedPairs(frontmatter: Frontmatter, touched: ReadonlySet<string>): string[] {
  return frontmatter.map.items
    .filter((pair) => {
      const name = keyName(pair)
      return name === null || !touched.has(name)
    })
    .map((pair) => frontmatter.yaml.slice(...pairSpan(frontmatter, pair)))
}

const YAML_WORD = /^(?:true|false|null|yes|no|on|off|y|n)$/i
const PLAIN_SAFE = /^[A-Za-z][A-Za-z0-9_-]*(?: [A-Za-z0-9_-]+)*$/

/** A double-quoted YAML scalar. Total: every string has a form, even ones the app never accepts. */
export function renderQuoted(value: string): string {
  let result = '"'
  for (const character of value) {
    const code = character.codePointAt(0) as number
    if (character === '"' || character === "\\") {
      result += `\\${character}`
    } else if (code === 0x09) {
      result += "\\t"
    } else if (code === 0x0a) {
      result += "\\n"
    } else if (code === 0x0d) {
      result += "\\r"
    } else if (code < 0x20 || code === 0x7f) {
      result += `\\x${code.toString(16).padStart(2, "0")}`
    } else if (code === 0x85 || code === 0x2028 || code === 0x2029 || (code >= 0xfeff && code <= 0xffff)) {
      // Line breaks and byte-order marks to some readers; escaped so the line stays one line.
      result += `\\u${code.toString(16).padStart(4, "0")}`
    } else {
      result += character
    }
  }
  return `${result}"`
}

/**
 * Plain where that cannot be misread, quoted otherwise (spec 6.3). The test is deliberately narrow:
 * ASCII words, starting with a letter, that are not YAML keywords.
 */
export function renderPlain(value: string): string {
  return PLAIN_SAFE.test(value) && !YAML_WORD.test(value) ? value : renderQuoted(value)
}

export type FieldWrite =
  | { readonly kind: "scalar"; readonly key: string; readonly rendered: string }
  | { readonly kind: "list"; readonly key: string; readonly items: readonly string[] }
  | { readonly kind: "remove"; readonly key: string }

export interface Splice {
  /** Offsets in the file text. */
  readonly start: number
  readonly end: number
  readonly text: string
}

function blockList(indent: string, key: string, items: readonly string[], eol: Eol): string {
  return `${indent}${key}:${eol}${items.map((item) => `${indent}  - ${renderPlain(item)}${eol}`).join("")}`
}

function scalarSplices(
  frontmatter: Frontmatter,
  pair: FrontmatterPair,
  write: FieldWrite & { kind: "scalar" },
  eol: Eol,
) {
  const { yaml, indent } = frontmatter
  const value = pair.value
  if (isScalar(value) && pair.srcToken?.value) {
    const [from, to] = value.range
    // A block scalar ends with its last line; a value on one line does not include the line ending.
    return [{ start: from, end: to, text: `${write.rendered}${yaml.slice(from, to).endsWith("\n") ? eol : ""}` }]
  }
  const colon = pair.srcToken?.sep?.find((token) => token.type === "map-value-ind")
  if (isScalar(value) && colon !== undefined) {
    // `key:` with nothing after it. The value goes behind the colon, in front of any comment.
    return [{ start: colon.offset + 1, end: colon.offset + 1, text: ` ${write.rendered}` }]
  }
  const [start, end] = pairSpan(frontmatter, pair)
  return [{ start, end, text: `${indent}${write.key}: ${write.rendered}${eol}` }]
}

function listSplices(frontmatter: Frontmatter, pair: FrontmatterPair, write: FieldWrite & { kind: "list" }, eol: Eol) {
  const { yaml, indent } = frontmatter
  const value = pair.value
  const current = isSeq(value) ? readTextList(frontmatter, value) : null
  if (isSeq(value) && current !== null && value.flow !== true && value.srcToken?.type === "block-seq") {
    // Lines of items that stay are not touched, so comments on them survive (INV-2). This covers the
    // usual edits: removing items and adding new ones at the end.
    const kept: string[] = []
    const keep = current.map((item) => {
      const stays = write.items.includes(item) && !kept.includes(item)
      if (stays) {
        kept.push(item)
      }
      return stays
    })
    const added = write.items.slice(kept.length)
    const samePrefix = kept.every((item, index) => write.items[index] === item)
    const spans = value.srcToken.items.map((item, index) => {
      const dash = item.start.find((token) => token.type === "seq-item-ind")
      const node = value.items[index] as ParsedNode
      let end = node.range[2]
      if (yaml[end - 1] !== "\n") {
        end = lineEnd(yaml, end)
      }
      return dash === undefined ? null : { start: lineStart(yaml, dash.offset), dash: dash.offset, end }
    })
    const firstSpan = spans[0]
    const lastSpan = spans.at(-1)
    if (kept.length > 0 && samePrefix && firstSpan && lastSpan && spans.every((span) => span !== null)) {
      const itemIndent = yaml.slice(firstSpan.start, firstSpan.dash)
      const splices: Splice[] = []
      spans.forEach((span, index) => {
        if (span !== null && keep[index] === false) {
          splices.push({ start: span.start, end: span.end, text: "" })
        }
      })
      if (added.length > 0) {
        const text = added.map((item) => `${itemIndent}- ${renderPlain(item)}${eol}`).join("")
        splices.push({ start: lastSpan.end, end: lastSpan.end, text })
      }
      return splices
    }
  }
  if (isSeq(value) && value.flow === true && !yaml.slice(value.range[0], value.range[1]).includes("\n")) {
    return [{ start: value.range[0], end: value.range[1], text: `[${write.items.map(renderPlain).join(", ")}]` }]
  }
  const [start, end] = pairSpan(frontmatter, pair)
  return [{ start, end, text: blockList(indent, write.key, write.items, eol) }]
}

/**
 * Turns field writes into edits of the file text (W2, spec 6.6). Each write replaces the smallest piece
 * of source that holds the value; a new key goes behind the nearest key that precedes it in `order`.
 * Everything else, including comments, key order, and formatting, stays as it is. A comment inside a
 * value that is replaced, or on an entry or list item that is removed, goes with it.
 */
export function planFrontmatterEdits(
  frontmatter: Frontmatter,
  writes: readonly FieldWrite[],
  order: readonly string[],
  eol: Eol,
): Splice[] {
  const splices: Splice[] = []
  const insertions = new Map<number, { rank: number; text: string }[]>()
  for (const write of writes) {
    const pair = findPair(frontmatter, write.key)
    if (pair !== undefined) {
      if (write.kind === "remove") {
        const [start, end] = pairSpan(frontmatter, pair)
        splices.push({ start, end, text: "" })
      } else if (write.kind === "scalar") {
        splices.push(...scalarSplices(frontmatter, pair, write, eol))
      } else {
        splices.push(...listSplices(frontmatter, pair, write, eol))
      }
      continue
    }
    if (write.kind === "remove") {
      continue
    }
    const rank = order.indexOf(write.key)
    const before = order
      .slice(0, rank === -1 ? order.length : rank)
      .reverse()
      .map((key) => findPair(frontmatter, key))
      .find((candidate) => candidate !== undefined)
    const lastPair = frontmatter.map.items.at(-1)
    const anchor = before ?? lastPair
    const at = anchor === undefined ? 0 : pairSpan(frontmatter, anchor)[1]
    const text =
      write.kind === "scalar"
        ? `${frontmatter.indent}${write.key}: ${write.rendered}${eol}`
        : blockList(frontmatter.indent, write.key, write.items, eol)
    insertions.set(at, [...(insertions.get(at) ?? []), { rank, text }])
  }
  for (const [at, items] of insertions) {
    const text = items
      .sort((a, b) => a.rank - b.rank)
      .map((item) => item.text)
      .join("")
    splices.push({ start: at, end: at, text })
  }
  return splices.map((splice) => ({
    start: splice.start + frontmatter.offset,
    end: splice.end + frontmatter.offset,
    text: splice.text,
  }))
}

/** Applies edits that do not overlap. An insertion at the end of a removed span lands behind it. */
export function applySplices(text: string, splices: readonly Splice[]): string {
  const ordered = [...splices].sort((a, b) => b.start - a.start || b.end - a.end)
  let result = text
  for (const splice of ordered) {
    result = result.slice(0, splice.start) + splice.text + result.slice(splice.end)
  }
  return result
}
