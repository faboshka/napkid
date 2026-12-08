export interface NonAsciiCharacter {
  /** One-based. */
  readonly line: number
  /** One-based, counted in characters. */
  readonly column: number
  /** In the form `U+00E9`. */
  readonly codePoint: string
}

export function formatCodePoint(character: string): string {
  return `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`
}

/** Every character outside ASCII, with its position. */
export function findNonAscii(text: string): NonAsciiCharacter[] {
  const found: NonAsciiCharacter[] = []
  for (const [lineIndex, line] of text.split("\n").entries()) {
    for (const [columnIndex, character] of [...line].entries()) {
      if ((character.codePointAt(0) ?? 0) > 0x7f) {
        found.push({ line: lineIndex + 1, column: columnIndex + 1, codePoint: formatCodePoint(character) })
      }
    }
  }
  return found
}

/**
 * Reads the allow-list: one entry per line, `<path> <code point>`, for example `docs/user/issues.md U+00E9`.
 * Empty lines and lines starting with `#` are ignored. Returns the entries as `path code-point` strings.
 */
export function parseAllowList(text: string): Set<string> {
  const entries = new Set<string>()
  for (const [index, rawLine] of text.split("\n").entries()) {
    const line = rawLine.trim()
    if (line === "" || line.startsWith("#")) {
      continue
    }
    const match = /^(\S+)\s+(U\+[0-9A-F]{4,6})$/.exec(line)
    if (match === null) {
      throw new Error(`Allow-list line ${index + 1} is not "<path> U+XXXX": ${line}`)
    }
    entries.add(`${match[1]} ${match[2]}`)
  }
  return entries
}

export function isAllowed(allowList: ReadonlySet<string>, path: string, codePoint: string): boolean {
  return allowList.has(`${path} ${codePoint}`)
}
