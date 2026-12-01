// The changes that make a text from GitHub one that napkid can store (migrator spec 16.3). A body or
// a comment can hold anything; napkid refuses a code fence that is never closed and a line that is
// one of its markers (W4 of spec.md 6.6). Exactly four things are changed, and each is reported.

export type TextChange = "line endings" | "code fence closed" | "marker line indented" | "characters removed"

// As the core reads them (packages/core/src/markdown/body.ts): a marker is a whole line from the
// first column, and a fence opens with three or more backticks or tildes, indented at most three
// spaces.
const MARKER =
  /^<!--[ \t]*napkid:(description|updates|update):(start|end)((?:[ \t]+[A-Za-z_][A-Za-z0-9_-]*="[^"]*")*)[ \t]*-->[ \t]*$/
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/

/** A code fence that is open: what opened it, and how long that was. */
export interface Fence {
  readonly character: string
  readonly length: number
}

/** The fence that is open after a line, given the one that was open before it. */
export function fenceAfter(open: Fence | null, line: string): Fence | null {
  const fence = FENCE.exec(line)
  if (fence === null) {
    return open
  }
  const run = fence[1] ?? ""
  const rest = fence[2] ?? ""
  const character = run.charAt(0)
  if (open === null) {
    // As in CommonMark, a backtick fence cannot open on a line that has another backtick later on.
    return character === "`" && rest.includes("`") ? null : { character, length: run.length }
  }
  return character === open.character && run.length >= open.length && /^[ \t]*$/.test(rest) ? null : open
}

function isMarker(line: string): boolean {
  const match = MARKER.exec(line)
  // Only the start of an update takes attributes; with them, any other marker is plain text to napkid.
  return match !== null && ((match[3] ?? "") === "" || (match[1] === "update" && match[2] === "start"))
}

/**
 * A text as napkid can store it, with what had to change:
 *
 * - a character that cannot be written as UTF-8 is removed;
 * - every line ends with LF;
 * - a code fence that is never closed is closed at the end, which is how GitHub shows it;
 * - a line outside a code fence that napkid would read as one of its markers stands behind one space.
 */
export function storableText(source: string): { text: string; changes: TextChange[] } {
  const changes: TextChange[] = []
  // Half of a surrogate pair is no character: it has no form in a file.
  let text = ""
  for (const character of source) {
    const code = character.codePointAt(0) ?? 0
    if (code >= 0xd800 && code <= 0xdfff) {
      continue
    }
    text += character
  }
  if (text !== source) {
    changes.push("characters removed")
  }
  const unix = text.replace(/\r\n?/g, "\n")
  if (unix !== text) {
    changes.push("line endings")
  }

  let open: Fence | null = null
  let indented = false
  const lines = unix.split("\n").map((line) => {
    const wasOpen = open !== null
    open = fenceAfter(open, line)
    if (wasOpen || open !== null || !isMarker(line)) {
      return line
    }
    indented = true
    return ` ${line}`
  })
  if (open !== null) {
    const { character, length } = open as Fence
    if (lines.at(-1) === "") {
      lines.pop()
    }
    lines.push(character.repeat(length))
    changes.push("code fence closed")
  }
  if (indented) {
    changes.push("marker line indented")
  }
  return { text: lines.join("\n"), changes }
}

const HTML_ELEMENT = /<[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/

/** Whether a text holds an HTML element, which napkid shows as the text it is (spec 16.2). */
export function hasRawHtml(text: string): boolean {
  return HTML_ELEMENT.test(text)
}
