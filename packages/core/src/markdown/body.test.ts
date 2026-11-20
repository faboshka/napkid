import { EMPTY_REGION_HASH } from "@napkid/contracts"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  checkRegionContent,
  normalizeRegionContent,
  parseBody,
  parseMarker,
  renderBody,
  renderRegionContent,
  scanBody,
} from "./body"
import { detectEol, splitLines } from "./lines"

const START = "<!-- napkid:description:start -->"
const END = "<!-- napkid:description:end -->"
const UPDATES_START = "<!-- napkid:updates:start -->"
const UPDATES_END = "<!-- napkid:updates:end -->"
const UPDATE_END = "<!-- napkid:update:end -->"

function update(id: string, extra = ""): string {
  return `<!-- napkid:update:start id="${id}" at="2026-11-12T10:00:00Z"${extra} -->`
}

function body(...lines: string[]): string {
  return `${lines.join("\n")}\n`
}

function parsed(text: string) {
  const result = parseBody(text, 0)
  if (!result.ok) {
    throw new Error(`Expected a valid body: ${result.problem.message}`)
  }
  return result.body
}

function problem(text: string) {
  const result = parseBody(text, 0)
  if (result.ok) {
    throw new Error("Expected a problem")
  }
  return result.problem
}

describe("lines", () => {
  it("splits on LF and CRLF only and keeps a lone CR as content", () => {
    const text = "a\r\nb\nc\rd\n\nlast"
    expect(splitLines(text).map((line) => text.slice(line.start, line.end))).toEqual(["a", "b", "c\rd", "", "last"])
    expect(splitLines("a\n")).toHaveLength(1)
    expect(splitLines("")).toEqual([])
    expect(splitLines("a\nb\n", 2)).toEqual([{ start: 2, end: 3, next: 4 }])
  })

  it("picks the line ending that most lines use, LF without a majority", () => {
    expect(detectEol("a\r\nb\r\nc\n")).toBe("\r\n")
    expect(detectEol("a\r\nb\n")).toBe("\n")
    expect(detectEol("no terminator")).toBe("\n")
    expect(detectEol("\n")).toBe("\n")
  })
})

describe("markers", () => {
  it("reads the six markers, with trailing whitespace and flexible inner spacing", () => {
    expect(parseMarker(START)).toEqual({ name: "description:start", attributes: [] })
    expect(parseMarker(`${END}  \t`)).toEqual({ name: "description:end", attributes: [] })
    expect(parseMarker("<!--napkid:updates:start-->")).toEqual({ name: "updates:start", attributes: [] })
    expect(parseMarker(update("a b", ' edited_at="x" custom-key="kept"'))).toEqual({
      name: "update:start",
      attributes: [
        { name: "id", value: "a b" },
        { name: "at", value: "2026-11-12T10:00:00Z" },
        { name: "edited_at", value: "x" },
        { name: "custom-key", value: "kept" },
      ],
    })
  })

  it.each([
    ` ${START}`,
    `text ${START}`,
    `${START} text`,
    "<!-- napkid:description:begin -->",
    "<!-- napkid:descripton:start -->",
    "<!-- NAPKID:description:start -->",
    '<!-- napkid:description:start id="1" -->',
    "<!-- napkid:update:start id=1 -->",
    "<!-- napkid:update:start id='1' -->",
    '<!-- napkid:update:start id="1"at="2" -->',
    "<!-- napkid:description:start",
    "",
  ])("treats %j as text", (line) => {
    expect(parseMarker(line)).toBeNull()
  })
})

describe("body structure", () => {
  it("reads the standard layout", () => {
    const text = body(
      "",
      "## Description",
      "",
      START,
      "",
      "First paragraph.",
      "",
      "- item",
      "",
      END,
      "",
      "## Updates",
      "",
      UPDATES_START,
      "",
      update("u1"),
      "",
      "### 2026-11-12 10:00 UTC",
      "",
      "Started.",
      "",
      UPDATE_END,
      "",
      UPDATES_END,
    )
    const result = parsed(text)
    expect(result.layout).toBe("marked")
    expect(result.description.text).toBe("First paragraph.\n\n- item")
    expect(text.slice(result.description.region.start, result.description.region.end)).toBe(
      "\nFirst paragraph.\n\n- item\n\n",
    )
    expect(result.updates).toEqual([
      {
        id: "u1",
        at: "2026-11-12T10:00:00Z",
        editedAt: null,
        deletedAt: null,
        attributes: [
          { name: "id", value: "u1" },
          { name: "at", value: "2026-11-12T10:00:00Z" },
        ],
        text: "Started.",
        hash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
        block: { start: expect.any(Number), end: expect.any(Number) },
      },
    ])
    // Where an update is in the text: from its start marker to the end of the line of its end marker.
    const block = result.updates[0]?.block ?? { start: 0, end: 0 }
    expect(text.slice(block.start, block.end)).toBe(
      `${update("u1")}\n\n### 2026-11-12 10:00 UTC\n\nStarted.\n\n${UPDATE_END}\n`,
    )
    // And what lies between the markers of the updates region.
    const region = result.updatesRegion ?? { start: 0, end: 0 }
    expect(text.slice(region.start, region.end)).toBe(`\n${text.slice(block.start, block.end)}\n`)
    expect(result.outside).toEqual(["\n## Description\n\n", "\n## Updates\n\n", "\n", "\n", ""])
  })

  it("has no updates region in a body without markers", () => {
    expect(parsed("Just text.\n").updatesRegion).toBeNull()
  })

  it("takes a body without markers as the description, whatever it contains", () => {
    const result = parsed("\n\n## Description\n\nJust text.\n\n## Updates\n\n")
    expect(result.layout).toBe("unmarked")
    expect(result.description.text).toBe("## Description\n\nJust text.\n\n## Updates")
    expect(result.updates).toEqual([])
    expect(result.outside).toEqual([])
    expect(parsed("").description.text).toBe("")
  })

  it("does not depend on headings or blank lines", () => {
    const result = parsed(body(START, "## Updates", "text", END, UPDATES_START, UPDATES_END))
    expect(result.description.text).toBe("## Updates\ntext")
    expect(result.outside).toEqual(["", "", "", ""])
  })

  it("INV-2 keeps text outside the regions and between updates", () => {
    const text = body(
      "before",
      START,
      END,
      "between",
      UPDATES_START,
      "lead",
      update("a"),
      UPDATE_END,
      "gap",
      update("b"),
      UPDATE_END,
      "tail",
      UPDATES_END,
      "after",
    )
    expect(parsed(text).outside).toEqual(["before\n", "between\n", "lead\n", "gap\n", "tail\n", "after\n"])
  })

  it("reads edited and deleted updates, fractional seconds, and unknown attributes", () => {
    const text = body(
      START,
      END,
      UPDATES_START,
      update("a", ' edited_at="2026-11-12T11:00:00.250Z" deleted_at="2026-11-12T12:00:00Z" mood="calm"'),
      "### 2026-11-12 10:00 UTC (deleted)",
      "",
      "*This update was deleted.*",
      UPDATE_END,
      update("b"),
      "### Not the generated heading",
      "kept",
      UPDATE_END,
      UPDATES_END,
    )
    const [first, second] = parsed(text).updates
    expect(first).toMatchObject({
      editedAt: "2026-11-12T11:00:00Z",
      deletedAt: "2026-11-12T12:00:00Z",
      text: "*This update was deleted.*",
    })
    expect(first?.attributes.at(-1)).toEqual({ name: "mood", value: "calm" })
    expect(second?.text).toBe("### Not the generated heading\nkept")
  })

  it("treats markers inside code fences as content", () => {
    const text = body(
      START,
      "```md",
      END,
      UPDATES_START,
      "```",
      "~~~~",
      "```",
      END,
      "~~~",
      "~~~~~",
      END,
      UPDATES_START,
      UPDATES_END,
    )
    expect(parsed(text).description.text).toBe(
      ["```md", END, UPDATES_START, "```", "~~~~", "```", END, "~~~", "~~~~~"].join("\n"),
    )
  })

  it("follows the fence rules: indentation, length, character, and info strings", () => {
    const fenceLines = (lines: string[]) => scanBody(body(...lines), 0)
    expect(fenceLines(["   ```", START, "   ```"]).markers).toEqual([])
    expect(fenceLines(["    ```", START]).markers).toHaveLength(1)
    expect(fenceLines(["````", "```", START, "````", END]).markers.map((marker) => marker.name)).toEqual([
      "description:end",
    ])
    expect(fenceLines(["```", "~~~", START, "```"]).markers).toEqual([])
    expect(fenceLines(["```", "``` js", START, "```"]).markers).toEqual([])
    expect(fenceLines(["``` `inline` ```", START]).markers).toHaveLength(1)
    expect(fenceLines(["~~~ `info` ~~~", START]).markers).toEqual([])
    expect(fenceLines(["```", START]).unclosedFence).toBe(0)
  })

  it.each([
    ["a missing updates region", body(START, END), /"<!-- napkid:updates:start -->" is missing/],
    [
      "a missing description end",
      body(START, UPDATES_START, UPDATES_END),
      /Unexpected marker "<!-- napkid:updates:start -->"/,
    ],
    [
      "regions in the wrong order",
      body(UPDATES_START, UPDATES_END, START, END),
      /expected "<!-- napkid:description:start -->"/,
    ],
    ["a second description", body(START, END, START, END, UPDATES_START, UPDATES_END), /Unexpected marker/],
    [
      "an update outside the updates region",
      body(START, END, update("a"), UPDATE_END, UPDATES_START, UPDATES_END),
      /Unexpected marker/,
    ],
    [
      "a nested update",
      body(START, END, UPDATES_START, update("a"), update("b"), UPDATE_END, UPDATE_END, UPDATES_END),
      /Unexpected marker/,
    ],
    ["an update that never ends", body(START, END, UPDATES_START, update("a"), UPDATES_END), /Unexpected marker/],
    ["a marker after the end", body(START, END, UPDATES_START, UPDATES_END, UPDATE_END), /expected no further marker/],
    ["an unclosed region at the end", body(START, END, UPDATES_START), /"<!-- napkid:updates:end -->" is missing/],
    [
      "a duplicate update ID",
      body(START, END, UPDATES_START, update("a"), UPDATE_END, update("a"), UPDATE_END, UPDATES_END),
      /Two updates have the ID "a"/,
    ],
    [
      "an update without an ID",
      body(
        START,
        END,
        UPDATES_START,
        '<!-- napkid:update:start at="2026-11-12T10:00:00Z" -->',
        UPDATE_END,
        UPDATES_END,
      ),
      /no "id"/,
    ],
    [
      "an update without a time",
      body(START, END, UPDATES_START, '<!-- napkid:update:start id="a" -->', UPDATE_END, UPDATES_END),
      /no "at"/,
    ],
    [
      "an update with a malformed time",
      body(START, END, UPDATES_START, '<!-- napkid:update:start id="a" at="yesterday" -->', UPDATE_END, UPDATES_END),
      /"at" of update "a" is not a UTC timestamp/,
    ],
    [
      "a malformed edit time",
      body(START, END, UPDATES_START, update("a", ' edited_at="2026-13-01T00:00:00Z"'), UPDATE_END, UPDATES_END),
      /"edited_at"/,
    ],
    [
      "a repeated attribute",
      body(START, END, UPDATES_START, update("a", ' id="b"'), UPDATE_END, UPDATES_END),
      /repeats an attribute/,
    ],
  ])("reports %s", (_name, text, message) => {
    expect(problem(text).message).toMatch(message)
  })

  it("explains an unclosed fence and marker lookalikes next to the problem", () => {
    const fence = problem(body(START, "```", END, UPDATES_START, UPDATES_END))
    expect(fence.message).toMatch(/code fence opened on line 2 of the body is never closed/)
    const typo = problem(body(START, END, "<!-- napkid:updates:strt -->", UPDATES_END))
    expect(typo.message).toMatch(/Body line 3 looks like a marker/)
    expect(typo.line).toBe(3)
  })

  it("never throws, whatever the text", () => {
    const token = fc.constantFrom(
      START,
      END,
      UPDATES_START,
      UPDATES_END,
      UPDATE_END,
      update("a"),
      update("b"),
      "```",
      "~~~~",
      "   ```js",
      "text",
      "",
      "\r",
      "\ufeff",
      "<!-- napkid:",
      "- item",
      "> quote",
    )
    fc.assert(
      fc.property(
        fc.array(fc.oneof(token, fc.string()), { maxLength: 30 }),
        fc.constantFrom("\n", "\r\n"),
        (parts, eol) => {
          const result = parseBody(parts.join(eol), 0)
          expect(typeof result.ok).toBe("boolean")
        },
      ),
      { numRuns: 500 },
    )
  })
})

describe("region content", () => {
  it("W4 refuses unbalanced fences and marker lines outside a fence", () => {
    expect(checkRegionContent("fine\n\n```\ncode\n```\n")).toBeNull()
    expect(checkRegionContent(`\`\`\`\n${END}\n\`\`\``)).toBeNull()
    expect(checkRegionContent("```\nopen")).toMatch(/line 1 is never closed/)
    expect(checkRegionContent(`text\n${END}`)).toMatch(/Line 2 is a napkid marker/)
    expect(checkRegionContent(`text\r\n${UPDATE_END}\r\n`)).toMatch(/Line 2/)
    expect(checkRegionContent("<!-- napkid:not-a-marker -->")).toBeNull()
  })

  it("gives an empty region the hash that a draft of a new update starts from", () => {
    const empty = parsed(body(START, "", END, "", UPDATES_START, "", UPDATES_END))
    expect(empty.description.text).toBe("")
    expect(empty.description.hash).toBe(EMPTY_REGION_HASH)
  })

  it("normalizes content to LF without surrounding blank lines, keeping inner indentation", () => {
    expect(normalizeRegionContent("\r\n  \n    code\r\nmore  \n\n \t\n")).toBe("    code\nmore  ")
    expect(normalizeRegionContent(" \n\t\n")).toBe("")
  })

  it("renders a region and the standard body so that they parse back", () => {
    expect(renderRegionContent("", "\n")).toBe("\n")
    expect(renderRegionContent("a\nb", "\r\n")).toBe("\r\na\r\nb\r\n\r\n")
    expect(renderBody("Text.", "\n")).toBe(
      [
        "",
        "## Description",
        "",
        START,
        "",
        "Text.",
        "",
        END,
        "",
        "## Updates",
        "",
        UPDATES_START,
        "",
        UPDATES_END,
        "",
      ].join("\n"),
    )
    expect(parsed(renderBody("", "\n")).description.text).toBe("")
    expect(renderBody("", "\n")).toContain(`${START}\n\n${END}`)
  })

  it("W4 arbitrary content is refused or survives a round trip through the standard body", () => {
    const line = fc.oneof(
      fc.string(),
      fc.constantFrom("```", "~~~", "````js", END, START, "  indented", "", "# heading", "<!-- comment -->", "\tx"),
    )
    fc.assert(
      fc.property(
        fc.array(line, { maxLength: 12 }),
        fc.constantFrom("\n", "\r\n") as fc.Arbitrary<"\n" | "\r\n">,
        (lines, eol) => {
          const content = normalizeRegionContent(lines.join("\n"))
          fc.pre(!content.includes("\r"))
          if (checkRegionContent(content) !== null) {
            return
          }
          const result = parseBody(renderBody(content, eol), 0)
          expect(result.ok && result.body.description.text).toBe(content)
          expect(result.ok && result.body.outside.join("")).toBe(
            renderBody("", eol)
              .replace(`${START}${eol}${eol}${END}${eol}`, "")
              .replace(`${UPDATES_START}${eol}`, "")
              .replace(`${UPDATES_END}${eol}`, ""),
          )
        },
      ),
      { numRuns: 500 },
    )
  })
})
