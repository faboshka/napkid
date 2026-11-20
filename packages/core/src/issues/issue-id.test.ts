import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { formatIssueId, isValidIssueId, issueFileName, parseIssueFileName } from "./issue-id"

const validId = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER })

describe("isValidIssueId", () => {
  it("accepts positive integers up to the largest exactly representable one", () => {
    expect(isValidIssueId(1)).toBe(true)
    expect(isValidIssueId(42)).toBe(true)
    expect(isValidIssueId(Number.MAX_SAFE_INTEGER)).toBe(true)
  })

  it("rejects zero, negatives, fractions, non-finite numbers, and values that are not numbers", () => {
    for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(isValidIssueId(value)).toBe(false)
    }
    for (const value of ["42", null, undefined, 42n, {}]) {
      expect(isValidIssueId(value)).toBe(false)
    }
  })
})

describe("formatIssueId and issueFileName", () => {
  it("pads to six digits", () => {
    expect(formatIssueId(1)).toBe("000001")
    expect(formatIssueId(42)).toBe("000042")
    expect(issueFileName(42)).toBe("000042.md")
    expect(issueFileName(999999)).toBe("999999.md")
  })

  it("keeps larger IDs unpadded", () => {
    expect(issueFileName(1234567)).toBe("1234567.md")
    expect(issueFileName(Number.MAX_SAFE_INTEGER)).toBe("9007199254740991.md")
  })

  it("refuses to build a name from an invalid ID", () => {
    for (const value of [0, -7, 2.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => formatIssueId(value)).toThrow(RangeError)
      expect(() => issueFileName(value)).toThrow(RangeError)
    }
  })

  it("formats every valid ID as digits only, at least six, that read back as the same number", () => {
    fc.assert(
      fc.property(validId, (id) => {
        const formatted = formatIssueId(id)
        expect(formatted).toMatch(/^[0-9]{6,}$/)
        expect(Number(formatted)).toBe(id)
      }),
    )
  })
})

describe("parseIssueFileName", () => {
  it("recognizes canonical names", () => {
    expect(parseIssueFileName("000042.md")).toEqual({ kind: "canonical", id: 42 })
    expect(parseIssueFileName("1234567.md")).toEqual({ kind: "canonical", id: 1234567 })
    expect(parseIssueFileName("9007199254740991.md")).toEqual({ kind: "canonical", id: Number.MAX_SAFE_INTEGER })
  })

  it("reports an upper-case extension as non-canonical, so the name is seen on every system (spec 16.1)", () => {
    expect(parseIssueFileName("000042.MD")).toEqual({ kind: "non-canonical", id: 42 })
    expect(parseIssueFileName("000042.Md")).toEqual({ kind: "non-canonical", id: 42 })
    expect(parseIssueFileName("0.MD")).toEqual({ kind: "invalid-id" })
  })

  it("reports digit-named files with the wrong padding as non-canonical", () => {
    expect(parseIssueFileName("42.md")).toEqual({ kind: "non-canonical", id: 42 })
    expect(parseIssueFileName("0000042.md")).toEqual({ kind: "non-canonical", id: 42 })
    expect(parseIssueFileName("01234567.md")).toEqual({ kind: "non-canonical", id: 1234567 })
  })

  it("reports digit-named files whose number cannot be an ID", () => {
    expect(parseIssueFileName("000000.md")).toEqual({ kind: "invalid-id" })
    expect(parseIssueFileName("0.md")).toEqual({ kind: "invalid-id" })
    expect(parseIssueFileName("9007199254740992.md")).toEqual({ kind: "invalid-id" })
    expect(parseIssueFileName("9007199254740993.md")).toEqual({ kind: "invalid-id" })
    expect(parseIssueFileName(`${"9".repeat(400)}.md`)).toEqual({ kind: "invalid-id" })
  })

  it("ignores every name that is not digits followed by .md", () => {
    const ignored = [
      "",
      ".md",
      "notes.md",
      "README.md",
      "000042.md.bak",
      "000042.markdown",
      "000042",
      " 000042.md",
      "000042.md ",
      "000042 .md",
      "-00042.md",
      "+00042.md",
      "0x002a.md",
      "4e2.md",
      "000042.md\n",
      "attachments",
      ".napkid",
      "000042 (conflicted copy).md",
      "٤٢.md",
      "４２.md",
    ]
    for (const name of ignored) {
      expect(parseIssueFileName(name)).toEqual({ kind: "not-a-candidate" })
    }
  })

  it("round-trips the file name of every valid ID", () => {
    fc.assert(
      fc.property(validId, (id) => {
        expect(parseIssueFileName(issueFileName(id))).toEqual({ kind: "canonical", id })
      }),
    )
  })

  it("keeps the ID and reports non-canonical when extra zeros are added", () => {
    fc.assert(
      fc.property(validId, fc.integer({ min: 1, max: 12 }), (id, extraZeros) => {
        const name = `${"0".repeat(extraZeros)}${issueFileName(id)}`
        expect(parseIssueFileName(name)).toEqual({ kind: "non-canonical", id })
      }),
    )
  })

  it("never throws, and calls a name canonical only when it is exactly the formatted name", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.stringMatching(/^[0-9]{1,24}\.md$/)), (name) => {
        const parsed = parseIssueFileName(name)
        if (parsed.kind === "canonical") {
          expect(issueFileName(parsed.id)).toBe(name)
        }
      }),
    )
  })
})
