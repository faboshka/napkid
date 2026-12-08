// GitHub shows the text of a release as it shows a comment: a line break of the source is a line break
// on the page. A file of the repository it shows the other way, with the lines of a paragraph joined.
// Notes that are wrapped like every other document therefore read well here and badly in the release
// (ADR 0038).

const QUOTE = /^(?: {0,3}> ?)+/
const FENCE = /^(`{3,}|~{3,})/
const HEADING = /^#{1,6}(?:\s|$)/
const RULE = /^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/
const HEADING_UNDERLINE = /^=+$/
const TABLE_ROW = /^\|/
// A tag at the start of a line, not an address between angle brackets.
const HTML = /^<(?:\/?[A-Za-z][\w-]*(?:[\s/>]|$)|!--)/
const BULLET = /^[-*+]\s+\S/
const ORDERED = /^(\d{1,9})[.)]\s+\S/
const LINK_DEFINITION = /^\[[^\]]+\]:(?:\s|$)/
// The first line of a quote that GitHub draws as a note or a warning. Its text has to follow on the next line.
const ALERT = /^\[![A-Za-z]+\]$/

interface OpenText {
  /** How many quote markers the text stands behind. */
  readonly depth: number
  readonly inList: boolean
}

type Kind = "closed" | "item" | "text"

function kindOf(content: string, before: OpenText | undefined): Kind {
  if (
    HEADING.test(content) ||
    RULE.test(content) ||
    HEADING_UNDERLINE.test(content) ||
    TABLE_ROW.test(content) ||
    HTML.test(content)
  ) {
    return "closed"
  }
  if (BULLET.test(content)) {
    return "item"
  }
  const number = ORDERED.exec(content)?.[1]
  // Markdown lets a numbered list cut into a paragraph only when it begins with 1. Any other number at
  // the start of a line is the text of the paragraph, unless a list is already under way.
  if (number !== undefined && (before === undefined || before.inList || Number(number) === 1)) {
    return "item"
  }
  // Neither of the two cuts into a paragraph; where there is none, the line after them continues nothing.
  if (before === undefined && (LINK_DEFINITION.test(content) || ALERT.test(content))) {
    return "closed"
  }
  return "text"
}

/**
 * The one-based numbers of the lines that go on with the paragraph, the list item, or the quote of the
 * line before them: what Markdown joins into one line and the page of a release does not.
 *
 * A line break that is meant, written with a backslash at the end of the line, is not reported: it is
 * a line break everywhere. Three things are not known to it, and are reported where they follow one
 * another without an empty line: a code block made by indentation (fence it), a table whose rows do
 * not begin with a pipe, and text between the tags of an HTML block.
 */
export function findWrappedLines(text: string): number[] {
  const wrapped: number[] = []
  let fence: { readonly character: string; readonly length: number } | undefined
  let open: OpenText | undefined
  let breakIsMeant = false
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const quote = QUOTE.exec(raw)?.[0] ?? ""
    const depth = quote.split(">").length - 1
    const content = raw.slice(quote.length).trim()

    if (fence !== undefined) {
      const closes = content.length >= fence.length && content === fence.character.repeat(content.length)
      if (closes) {
        fence = undefined
      }
      continue
    }
    const opening = FENCE.exec(content)?.[1]
    if (opening !== undefined) {
      fence = { character: opening.charAt(0), length: opening.length }
      open = undefined
      continue
    }
    if (content === "") {
      open = undefined
      continue
    }

    // A quote that begins, or one inside another, is a block of its own and continues nothing.
    const before = open !== undefined && depth <= open.depth ? open : undefined
    const kind = kindOf(content, before)
    if (kind === "closed") {
      open = undefined
    } else if (kind === "item") {
      open = { depth, inList: true }
    } else if (before === undefined) {
      open = { depth, inList: false }
    } else if (!breakIsMeant) {
      wrapped.push(index + 1)
    }
    breakIsMeant = content.endsWith("\\")
  }
  return wrapped
}
