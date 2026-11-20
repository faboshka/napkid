export type Eol = "\n" | "\r\n"

export interface Line {
  /** Offset of the first character. */
  readonly start: number
  /** Offset just past the content, before the line terminator. */
  readonly end: number
  /** Offset of the next line: past the terminator, or the end of the text. */
  readonly next: number
}

/**
 * Splits text into lines. Only LF and CRLF end a line; a CR on its own is content, so a file with stray
 * ones keeps them where they are. A text that ends with a terminator has no empty last line.
 */
export function splitLines(text: string, from = 0): Line[] {
  const lines: Line[] = []
  let start = from
  while (start < text.length) {
    const feed = text.indexOf("\n", start)
    if (feed === -1) {
      lines.push({ start, end: text.length, next: text.length })
      break
    }
    const end = feed > start && text[feed - 1] === "\r" ? feed - 1 : feed
    lines.push({ start, end, next: feed + 1 })
    start = feed + 1
  }
  return lines
}

/**
 * The line ending a file uses: the one that ends most of its lines, LF when there is no majority. Text
 * the app adds uses it, so a CRLF file stays a CRLF file (spec 5.5).
 */
export function detectEol(text: string): Eol {
  let crlf = 0
  let lf = 0
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
    if (index > 0 && text[index - 1] === "\r") {
      crlf += 1
    } else {
      lf += 1
    }
  }
  return crlf > lf ? "\r\n" : "\n"
}

export function isBlank(text: string): boolean {
  return /^[ \t]*$/.test(text)
}

/** Text as the app holds it in memory: LF line endings only. */
export function normalizeEol(text: string): string {
  return text.replaceAll("\r\n", "\n")
}
