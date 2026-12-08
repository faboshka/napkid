import { describe, expect, it } from "vitest"
import { findNonAscii, formatCodePoint, isAllowed, parseAllowList } from "./docs-ascii.ts"

describe("findNonAscii", () => {
  it("finds nothing in plain ASCII text, including tabs and every printable character", () => {
    const printable = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join("")
    expect(findNonAscii(`# Title\n\n\tindented -> "quoted"\n${printable}\n`)).toEqual([])
  })

  it("reports the position and code point of each character outside ASCII", () => {
    expect(findNonAscii("plain\ncafé → done\n")).toEqual([
      { line: 2, column: 4, codePoint: "U+00E9" },
      { line: 2, column: 6, codePoint: "U+2192" },
    ])
  })

  it("catches the characters that slip in most easily", () => {
    const typographic = ["—", "–", "‘", "’", "“", "”", "…", " ", "─", "﻿"]
    for (const character of typographic) {
      expect(findNonAscii(`a${character}b`)).toHaveLength(1)
    }
  })

  it("counts a character outside the basic plane as one column", () => {
    expect(findNonAscii("a\u{1f600}bé")).toEqual([
      { line: 1, column: 2, codePoint: "U+1F600" },
      { line: 1, column: 4, codePoint: "U+00E9" },
    ])
  })
})

describe("formatCodePoint", () => {
  it("pads to four hexadecimal digits", () => {
    expect(formatCodePoint("é")).toBe("U+00E9")
    expect(formatCodePoint("\u{1f600}")).toBe("U+1F600")
  })
})

describe("allow-list", () => {
  it("ignores comments and empty lines", () => {
    expect(parseAllowList("# comment\n\n   \n").size).toBe(0)
  })

  it("allows a listed character in the listed file only", () => {
    const allowList = parseAllowList("# names\ndocs/user/issues.md U+00E9\n")
    expect(isAllowed(allowList, "docs/user/issues.md", "U+00E9")).toBe(true)
    expect(isAllowed(allowList, "docs/user/issues.md", "U+00E8")).toBe(false)
    expect(isAllowed(allowList, "docs/README.md", "U+00E9")).toBe(false)
  })

  it("rejects a line it cannot read, so a typing mistake cannot silently allow nothing", () => {
    expect(() => parseAllowList("docs/README.md")).toThrow(/line 1/)
    expect(() => parseAllowList("docs/README.md e-acute")).toThrow(/line 1/)
    expect(() => parseAllowList("# ok\ndocs/README.md U+e9")).toThrow(/line 2/)
  })
})
