import { describe, expect, it } from "vitest"
import { findWrappedLines } from "./release-notes.ts"

function lines(...text: string[]): string {
  return `${text.join("\n")}\n`
}

describe("findWrappedLines", () => {
  it("finds nothing in notes that have one line for each paragraph and item", () => {
    const notes = lines(
      "# napkid 9.9.9",
      "",
      "The first paragraph, however long it is, in one line.",
      "",
      "## New",
      "Text right under a heading begins a paragraph.",
      "",
      "Everything:",
      "- A list that follows its paragraph without an empty line.",
      "- A second item.",
      "  - An item inside an item.",
      "",
      "1. First",
      "2. Second",
      "10) Tenth",
      "",
      "| System | Files |",
      "|---|---|",
      "| Windows | `.exe` |",
      "",
      "***",
      "",
      "Last paragraph.",
    )
    expect(findWrappedLines(notes)).toEqual([])
  })

  it("reports every line that goes on with a paragraph", () => {
    expect(findWrappedLines(lines("# Title", "", "The first line", "the second", "the third.", "", "Next."))).toEqual([
      4, 5,
    ])
  })

  it("reports a line that goes on with an item of a list, indented or not", () => {
    expect(findWrappedLines(lines("- An item", "  that goes on.", "- Another", "that goes on lazily."))).toEqual([2, 4])
    expect(findWrappedLines(lines("1. An item", "   that goes on.", "2. Another"))).toEqual([2])
  })

  it("reports a line that goes on with a second paragraph of an item", () => {
    expect(findWrappedLines(lines("- An item", "", "  A paragraph of the item", "  that goes on."))).toEqual([4])
  })

  it("takes a number other than 1 at the start of a line for text of the paragraph, as Markdown does", () => {
    expect(findWrappedLines(lines("It needs Node.js", "24. Nothing else."))).toEqual([2])
    expect(findWrappedLines(lines("The steps:", "1. First", "2. Second"))).toEqual([])
  })

  it("does not take a number sign without a space for a heading", () => {
    expect(findWrappedLines(lines("It closes", "#12 and no other."))).toEqual([2])
    expect(findWrappedLines(lines("A paragraph.", "## A heading"))).toEqual([])
  })

  it("leaves a fenced code block alone, and what follows it begins anew", () => {
    const notes = lines(
      "Run:",
      "```sh",
      "pnpm install",
      "pnpm check",
      "```",
      "Then this, which is a new paragraph.",
      "",
      "- An item with code:",
      "  ~~~text",
      "  one",
      "  two",
      "  ~~~",
    )
    expect(findWrappedLines(notes)).toEqual([])
  })

  it("ends a fence only at one of its own kind that is as long", () => {
    const notes = lines("````md", "```", "one", "two", "```", "~~~~", "````", "After", "the fence.")
    expect(findWrappedLines(notes)).toEqual([9])
  })

  it("reads a fence that is never closed to the end", () => {
    expect(findWrappedLines(lines("```", "one", "two"))).toEqual([])
  })

  it("reports the lines of a quoted paragraph, with the marker or without", () => {
    expect(findWrappedLines(lines("> A quote", "> that goes on", "and on.", "", "> Another."))).toEqual([2, 3])
  })

  it("does not report a quote that begins, an empty line of a quote, or a quote inside a quote", () => {
    const notes = lines("A paragraph.", "> A quote.", ">", "> Its second paragraph.", "> > A quote inside it.")
    expect(findWrappedLines(notes)).toEqual([])
  })

  it("lets the text of a note follow the line that marks it", () => {
    expect(findWrappedLines(lines("> [!NOTE]", "> The builds are not signed."))).toEqual([])
    expect(findWrappedLines(lines("> [!WARNING]", "> The text", "> that goes on."))).toEqual([3])
  })

  it("does not report a line break that is meant, written with a backslash", () => {
    expect(findWrappedLines(lines("First line\\", "second line\\", "third line", "fourth."))).toEqual([4])
  })

  it("leaves lines that begin with a tag alone, and reads an address between angle brackets as text", () => {
    expect(findWrappedLines(lines("<details>", "<summary>More</summary>", "", "Text.", "", "</details>"))).toEqual([])
    expect(findWrappedLines(lines("Text.", "<!-- a remark -->"))).toEqual([])
    expect(findWrappedLines(lines("The pages are at", "<https://example.com/pages>."))).toEqual([2])
  })

  it("takes the definitions of links for lines of their own, but not inside a paragraph", () => {
    expect(findWrappedLines(lines("[one]: https://example.com/1", "[two]: https://example.com/2"))).toEqual([])
    expect(findWrappedLines(lines("A paragraph", "[one]: https://example.com/1"))).toEqual([2])
  })

  it("does not report a rule or the line under a heading", () => {
    expect(findWrappedLines(lines("Title", "=====", "Text.", "---", "More."))).toEqual([])
    expect(findWrappedLines(lines("Text.", "- - -", "More.", "___", "More."))).toEqual([])
  })

  it("reads a file with the line ends of Windows the same way", () => {
    expect(findWrappedLines("A paragraph\r\nthat goes on.\r\n\r\nMeant\\\r\nas it is.\r\n")).toEqual([2])
  })
})
