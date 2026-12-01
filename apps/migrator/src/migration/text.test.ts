import { describe, expect, it } from "vitest"
import { hasRawHtml, storableText } from "./text.ts"

const CR = String.fromCharCode(13)
const LF = String.fromCharCode(10)
const HALF = String.fromCharCode(0xd83d)

describe("the text pass (spec 16.3)", () => {
  it("leaves a text that napkid can store exactly as it is", () => {
    const texts = [
      "",
      "plain",
      "# Title\n\n- [ ] task\n\n| a | b |\n|---|---|\n\n```js\ncode\n```\n\ntext\n",
      "~~~\n<!-- napkid:update:end -->\n~~~",
      "an emoji 🚀 and a tab\tand a form feed \f stay",
      "<!-- an ordinary comment -->",
      "<!-- napkid: almost a marker -->",
      "text <!-- napkid:update:end --> in a line",
      '<!-- napkid:description:start id="x" -->',
    ]
    for (const text of texts) {
      expect(storableText(text), JSON.stringify(text)).toEqual({ text, changes: [] })
    }
  })

  it("ends every line with LF, whatever ended it", () => {
    expect(storableText(`one${CR}${LF}two${CR}three${LF}four${CR}${LF}`)).toEqual({
      text: "one\ntwo\nthree\nfour\n",
      changes: ["line endings"],
    })
  })

  it("closes a code fence that is never closed, with the fence that opened it", () => {
    expect(storableText("text\n```\ncode")).toEqual({ text: "text\n```\ncode\n```", changes: ["code fence closed"] })
    expect(storableText("~~~~ruby\ncode\n~~~\n")).toEqual({
      text: "~~~~ruby\ncode\n~~~\n~~~~",
      changes: ["code fence closed"],
    })
    expect(storableText("   `````\ncode\n```").text).toBe("   `````\ncode\n```\n`````")
    // A fence that is closed, and one that is none, are left alone.
    for (const text of [
      "```\ncode\n`````",
      "    ```\nindented code",
      "``` inline `code` on one line",
      "~~~\n```\n~~~",
    ]) {
      expect(storableText(text).changes, text).toEqual([])
    }
    expect(storableText("```\ncode\n``` not closed: text follows").changes).toEqual(["code fence closed"])
  })

  it("MIG-M: puts a line that napkid would read as a marker behind one space, outside a code fence only", () => {
    const markers = [
      "<!-- napkid:description:start -->",
      "<!-- napkid:description:end -->",
      "<!-- napkid:updates:start -->",
      "<!-- napkid:updates:end -->",
      "<!-- napkid:update:end -->",
      '<!-- napkid:update:start id="x" at="2026-01-01T00:00:00Z" -->',
      "<!--napkid:update:end-->  ",
      "<!--\tnapkid:updates:start\t-->",
    ]
    for (const marker of markers) {
      expect(storableText(`before\n${marker}\nafter`), marker).toEqual({
        text: `before\n ${marker}\nafter`,
        changes: ["marker line indented"],
      })
    }
    const fenced = "```\n<!-- napkid:update:end -->\n```\n<!-- napkid:update:end -->"
    expect(storableText(fenced)).toEqual({
      text: "```\n<!-- napkid:update:end -->\n```\n <!-- napkid:update:end -->",
      changes: ["marker line indented"],
    })
    // Already behind a space: text to napkid, and left alone.
    expect(storableText(" <!-- napkid:update:end -->").changes).toEqual([])
  })

  it("removes half a surrogate pair, which no file can hold, and nothing else", () => {
    expect(storableText(`a${HALF}b 🚀`)).toEqual({ text: "ab 🚀", changes: ["characters removed"] })
  })

  it("says every change it made, once each, in a fixed order", () => {
    const text = `${HALF}one${CR}${LF}<!-- napkid:update:end -->${CR}${LF}<!-- napkid:updates:end -->${CR}${LF}\`\`\`${CR}${LF}code`
    expect(storableText(text)).toEqual({
      text: "one\n <!-- napkid:update:end -->\n <!-- napkid:updates:end -->\n```\ncode\n```",
      changes: ["characters removed", "line endings", "code fence closed", "marker line indented"],
    })
  })
})

describe("raw HTML (spec 16.2)", () => {
  it("is an element, not a comparison and not a comment", () => {
    for (const text of ["<details>more</details>", '<img width="10" src="x">', "text <br/> text", "<kbd>K</kbd>"]) {
      expect(hasRawHtml(text), text).toBe(true)
    }
    for (const text of ["a < b and c > d", "<!-- comment -->", "1 <2> 3", "<https://example.com>", "plain"]) {
      expect(hasRawHtml(text), text).toBe(false)
    }
  })
})
