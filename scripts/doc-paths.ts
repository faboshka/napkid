export interface DocPathMention {
  /** One-based. */
  readonly line: number
  /** One-based, counted in characters. */
  readonly column: number
  /** From the root of the repository, with forward slashes, as it is written: `docs/README.md`. */
  readonly path: string
}

// A path counts as one from the root of the repository when nothing of a longer path or of an address
// stands in front of it: `../docs/` and the same behind the name of a host do not count.
const MENTION = /(?<![\w./-])docs\/[\w.-]+(?:\/[\w.-]+)*\/?/g

/** Every path under `docs/` that the text names: in a comment, in a message, in a sentence. */
export function findDocPaths(text: string): DocPathMention[] {
  const found: DocPathMention[] = []
  for (const [lineIndex, line] of text.split("\n").entries()) {
    for (const match of line.matchAll(MENTION)) {
      found.push({
        line: lineIndex + 1,
        column: [...line.slice(0, match.index)].length + 1,
        // A full stop that ends the sentence is not part of the name.
        path: match[0].replace(/\.+$/, ""),
      })
    }
  }
  return found
}

// What git ignores and what Biome leaves alone, as far as a folder can hold text: build output,
// reports, and test data, whose bytes are content and not references.
const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "out",
  "release",
  "coverage",
  "test-results",
  "playwright-report",
  "blob-report",
  "logs",
  "fixtures",
])
const READ_DOT_DIRECTORIES = new Set([".github", ".claude"])
// The artwork of the icon, and the third-party notices that every package writes anew.
const SKIPPED_PATHS = new Set(["apps/desktop/build"])

/** Whether the check goes into a directory, given by its path from the root with forward slashes. */
export function isWalked(directory: string): boolean {
  const name = directory.slice(directory.lastIndexOf("/") + 1)
  if (name.startsWith(".")) {
    return READ_DOT_DIRECTORIES.has(name)
  }
  return !SKIPPED_DIRECTORIES.has(name) && !SKIPPED_PATHS.has(directory)
}

const TEXT = /\.(?:ts|tsx|cjs|mjs|js|ya?ml|toml|md|txt)$/
// Records of their time. They name a file by the path it had when the record was written, and are not
// rewritten when the file moves. Their links are another matter: lychee checks those.
const RECORDS = /^docs\/_internal\/(?:progress\.md$|adr\/|notes\/)/

/** Whether the check reads a file, given by its path from the root with forward slashes. */
export function isRead(file: string): boolean {
  return TEXT.test(file) && !RECORDS.test(file) && file !== "pnpm-lock.yaml"
}

/**
 * Whether a named path is there, letter for letter: a file system that ignores case would say yes to a
 * name that Linux does not find. `namesIn` gives the names in a directory, or `undefined` when the path
 * is no directory; the root is the empty string.
 */
export function docPathExists(path: string, namesIn: (directory: string) => readonly string[] | undefined): boolean {
  const segments = path.replace(/\/$/, "").split("/")
  let directory = ""
  for (const [index, segment] of segments.entries()) {
    const names = namesIn(directory)
    if (names === undefined) {
      return false
    }
    if (!names.includes(segment)) {
      // A decision record may be named by its number alone, as comments do: `adr/0002`.
      const isLast = index === segments.length - 1
      return isLast && /^\d{4}$/.test(segment) && names.some((name) => name.startsWith(`${segment}-`))
    }
    directory = directory === "" ? segment : `${directory}/${segment}`
  }
  return true
}
