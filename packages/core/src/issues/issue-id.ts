const MIN_ID_DIGITS = 6
// The extension is matched without regard to case, so that `000042.MD` is seen on every system: on a
// case-insensitive one it would collide with the canonical name (spec 16.1).
const ISSUE_FILE_NAME = /^([0-9]+)\.md$/i

export type IssueFileName =
  | { kind: "canonical"; id: number }
  /**
   * A digit-named file with the wrong padding or an upper-case extension, such as `42.md` or
   * `000042.MD`: a Problem that is never renamed (spec 5.2).
   */
  | { kind: "non-canonical"; id: number }
  /** A digit-named file whose number cannot be an ID: zero, or too large to be represented exactly. */
  | { kind: "invalid-id" }
  /** Any other name. The workspace root may hold unrelated files, and they are ignored (spec 5.2). */
  | { kind: "not-a-candidate" }

/** An ID is a positive integer that a number represents exactly (spec 5.3, 6.3). */
export function isValidIssueId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1
}

/**
 * The ID as it appears in file and directory names: zero-padded to at least six digits.
 * Throws on an invalid ID, because a name built from one would point at the wrong file.
 */
export function formatIssueId(id: number): string {
  if (!isValidIssueId(id)) {
    throw new RangeError(`Not a valid issue ID: ${String(id)}`)
  }
  return String(id).padStart(MIN_ID_DIGITS, "0")
}

export function issueFileName(id: number): string {
  return `${formatIssueId(id)}.md`
}

/** Classifies the name of an entry in the workspace root. Never throws. */
export function parseIssueFileName(name: string): IssueFileName {
  const digits = ISSUE_FILE_NAME.exec(name)?.[1]
  if (digits === undefined) {
    return { kind: "not-a-candidate" }
  }
  // Every digit string above the largest safe integer converts to a number that is not a safe integer,
  // so this check is exact even though the conversion itself rounds.
  const id = Number(digits)
  if (!isValidIssueId(id)) {
    return { kind: "invalid-id" }
  }
  return name === issueFileName(id) ? { kind: "canonical", id } : { kind: "non-canonical", id }
}
