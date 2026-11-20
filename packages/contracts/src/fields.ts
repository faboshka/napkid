import { z } from "zod"

// The value rules of the issue fields (spec 6.2, 6.3, 7.2, 7.6), in one place: the reader of issue files,
// the validation of requests, and the renderer's forms all use these.

export const TITLE_MAX_LENGTH = 200
export const TAG_MAX_LENGTH = 50
export const RANK_MAX_LENGTH = 48

/** True for text that holds a line break or a control character: such text is not "one line". */
export function hasLineBreakOrControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f || code === 0x85 || code === 0x2028 || code === 0x2029) {
      return true
    }
  }
  return false
}
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?Z$/
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function codePoints(value: string): number {
  return Array.from(value).length
}

function isCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) {
    return false
  }
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return days !== undefined && day <= days
}

export const IssueIdSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)

/** One line, 1 to 200 characters after trimming. Length counts Unicode code points. */
export function isValidTitle(value: string): boolean {
  const length = codePoints(value)
  return (
    value === value.trim() &&
    length >= 1 &&
    length <= TITLE_MAX_LENGTH &&
    !hasLineBreakOrControl(value) &&
    value.isWellFormed()
  )
}

export const TitleSchema = z
  .string()
  .transform((value) => value.trim())
  .refine(isValidTitle, { message: `A title is one line of 1 to ${TITLE_MAX_LENGTH} characters.` })

/** A status or priority ID (spec 7.2). */
export const OPTION_ID = /^[a-z0-9][a-z0-9-]{0,31}$/
export const OptionIdSchema = z.string().regex(OPTION_ID, {
  message: "An ID is 1 to 32 characters: lowercase letters, digits, and hyphens, not starting with a hyphen.",
})

/** A tag: trimmed, 1 to 50 characters, no comma, no line break (spec 7.6). */
export function isValidTag(value: string): boolean {
  const length = codePoints(value)
  return (
    value === value.trim() &&
    length >= 1 &&
    length <= TAG_MAX_LENGTH &&
    !value.includes(",") &&
    !hasLineBreakOrControl(value) &&
    value.isWellFormed()
  )
}

/** Trims every tag and removes repeats, keeping the first occurrence and the order (spec 7.6). */
export function normalizeTags(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()))]
}

export const TagsSchema = z
  .array(z.string())
  .transform((values) => normalizeTags(values))
  .refine((values) => values.every(isValidTag), {
    message: `A tag is 1 to ${TAG_MAX_LENGTH} characters with no comma and no line break.`,
  })

/** A calendar date with no time and no zone, as `YYYY-MM-DD` (spec 6.3). */
export function isValidDueDate(value: string): boolean {
  const parts = DATE.exec(value)
  return parts !== null && isCalendarDate(Number(parts[1]), Number(parts[2]), Number(parts[3]))
}

export const DueDateSchema = z.string().refine(isValidDueDate, { message: "A due date is written as YYYY-MM-DD." })

/**
 * Reads a stored timestamp and returns it in the form the app writes: UTC, second precision, `Z`
 * (spec 6.3). A fraction of a second is accepted and dropped, because common tools write one.
 * Returns `null` for anything else.
 */
export function normalizeTimestamp(value: string): string | null {
  const parts = TIMESTAMP.exec(value)
  if (parts === null) {
    return null
  }
  const [year, month, day, hour, minute, second] = parts.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  if (!isCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    return null
  }
  return value.slice(0, 19).concat("Z")
}

export const TimestampSchema = z.string().refine((value) => normalizeTimestamp(value) === value, {
  message: "A timestamp is written as YYYY-MM-DDTHH:MM:SSZ.",
})

/** The timestamp for a point in time given in milliseconds since the epoch. */
export function formatTimestamp(milliseconds: number): string {
  return new Date(Math.floor(milliseconds / 1000) * 1000).toISOString().slice(0, 19).concat("Z")
}

/** A manual ordering key: base-62 characters, compared by code unit (spec 8.4). */
export const RANK = /^[0-9A-Za-z]{1,48}$/
export function isValidRank(value: string): boolean {
  return RANK.test(value)
}

export const HashSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/)
