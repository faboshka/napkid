import { describe, expect, it } from "vitest"
import {
  DueDateSchema,
  formatTimestamp,
  HashSchema,
  IssueIdSchema,
  isValidDueDate,
  isValidRank,
  isValidTag,
  isValidTitle,
  normalizeTags,
  normalizeTimestamp,
  OptionIdSchema,
  TagsSchema,
  TimestampSchema,
  TitleSchema,
} from "./fields"

describe("field rules", () => {
  it("accepts a title of one line with 1 to 200 characters, counted in code points", () => {
    expect(isValidTitle("x")).toBe(true)
    expect(isValidTitle("x".repeat(200))).toBe(true)
    expect(isValidTitle("😀".repeat(200))).toBe(true)
    for (const title of [
      "",
      " padded",
      "padded ",
      "x".repeat(201),
      "two\nlines",
      "tab\there",
      "bell\u0007",
      String.fromCharCode(0x2028),
      "\ud800",
    ]) {
      expect(isValidTitle(title), JSON.stringify(title)).toBe(false)
    }
    expect(TitleSchema.parse("  trimmed  ")).toBe("trimmed")
    expect(TitleSchema.safeParse("   ").success).toBe(false)
  })

  it("accepts a tag of 1 to 50 characters without comma or line break, and normalizes a list", () => {
    expect(isValidTag("needs review")).toBe(true)
    expect(isValidTag("x".repeat(50))).toBe(true)
    for (const tag of ["", " a", "a ", "a,b", "a\nb", "x".repeat(51), "\udc00"]) {
      expect(isValidTag(tag), JSON.stringify(tag)).toBe(false)
    }
    expect(normalizeTags([" a ", "b", "a", "B"])).toEqual(["a", "b", "B"])
    expect(TagsSchema.parse(["b ", "a", "b"])).toEqual(["b", "a"])
    expect(TagsSchema.safeParse(["ok", "not,ok"]).success).toBe(false)
    expect(TagsSchema.safeParse([""]).success).toBe(false)
  })

  it("accepts real calendar dates only", () => {
    for (const date of ["2026-12-01", "2028-02-29", "2000-02-29", "0001-01-01"]) {
      expect(isValidDueDate(date), date).toBe(true)
    }
    for (const date of [
      "2026-02-29",
      "2100-02-29",
      "2026-13-01",
      "2026-00-10",
      "2026-04-31",
      "2026-1-1",
      "2026-12-01T00:00:00Z",
      "tomorrow",
      "",
    ]) {
      expect(isValidDueDate(date), date).toBe(false)
    }
    expect(DueDateSchema.safeParse("2026-12-00").success).toBe(false)
  })

  it("reads UTC timestamps, drops a fraction of a second, and refuses everything else", () => {
    expect(normalizeTimestamp("2026-11-12T09:00:00Z")).toBe("2026-11-12T09:00:00Z")
    expect(normalizeTimestamp("2026-11-12T09:00:00.999Z")).toBe("2026-11-12T09:00:00Z")
    for (const value of [
      "2026-11-12T09:00:00",
      "2026-11-12T09:00:00+02:00",
      "2026-11-12 09:00:00Z",
      "2026-11-12T24:00:00Z",
      "2026-11-12T09:60:00Z",
      "2026-11-12T09:00:60Z",
      "2026-02-30T09:00:00Z",
      "2026-11-12T09:00Z",
      "2026-11-12T09:00:00.Z",
      "",
    ]) {
      expect(normalizeTimestamp(value), value).toBeNull()
    }
    expect(TimestampSchema.safeParse("2026-11-12T09:00:00Z").success).toBe(true)
    expect(TimestampSchema.safeParse("2026-11-12T09:00:00.5Z").success).toBe(false)
  })

  it("formats a point in time to the second, in UTC", () => {
    expect(formatTimestamp(Date.UTC(2026, 10, 12, 9, 0, 0, 999))).toBe("2026-11-12T09:00:00Z")
    expect(formatTimestamp(0)).toBe("1970-01-01T00:00:00Z")
  })

  it("accepts base-62 ranks of 1 to 48 characters", () => {
    expect(isValidRank("a0V")).toBe(true)
    expect(isValidRank("z".repeat(48))).toBe(true)
    for (const rank of ["", "z".repeat(49), "a b", "a-b", "é"]) {
      expect(isValidRank(rank), rank).toBe(false)
    }
  })

  it("accepts the IDs of issues, statuses, and priorities, and content hashes", () => {
    expect(IssueIdSchema.safeParse(1).success).toBe(true)
    expect(IssueIdSchema.safeParse(Number.MAX_SAFE_INTEGER).success).toBe(true)
    for (const id of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "1"]) {
      expect(IssueIdSchema.safeParse(id).success, String(id)).toBe(false)
    }
    for (const id of ["a", "in-progress", "0", "a".repeat(32)]) {
      expect(OptionIdSchema.safeParse(id).success, id).toBe(true)
    }
    for (const id of ["", "-a", "A", "a_b", "a b", "a".repeat(33)]) {
      expect(OptionIdSchema.safeParse(id).success, id).toBe(false)
    }
    expect(HashSchema.safeParse(`sha256:${"0".repeat(64)}`).success).toBe(true)
    expect(HashSchema.safeParse(`sha256:${"A".repeat(64)}`).success).toBe(false)
    expect(HashSchema.safeParse(`blake3:${"0".repeat(64)}`).success).toBe(false)
  })
})
