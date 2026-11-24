import { describe, expect, it } from "vitest"
import { bytes } from "../test-support/bytes"
import {
  attachmentDirectory,
  attachmentFileName,
  attachmentReference,
  inlineImageType,
  pastedImageName,
  referencedAttachments,
} from "./attachment-names"
import { parseIssueFile } from "./issue-file"

const E_ACUTE = String.fromCodePoint(0xe9)
const E_WITH_COMBINING_ACUTE = String.fromCodePoint(0x65, 0x301)
const ROCKET = String.fromCodePoint(0x1f680)

describe("attachment file names (spec 8.6)", () => {
  it("keeps an ordinary name as it is", () => {
    expect(attachmentFileName("screenshot.png", [])).toBe("screenshot.png")
    expect(attachmentFileName("Quarterly report (final).pdf", [])).toBe("Quarterly report (final).pdf")
    expect(attachmentFileName(".env.example", [])).toBe(".env.example")
    expect(attachmentFileName("README", [])).toBe("README")
  })

  it("takes the last part of a path, whichever way its separators point", () => {
    expect(attachmentFileName("C:\\some\\folder\\shot.png", [])).toBe("shot.png")
    expect(attachmentFileName("/home/someone/notes/plan.md", [])).toBe("plan.md")
    expect(attachmentFileName("mixed/path\\to\\file.txt", [])).toBe("file.txt")
  })

  it("normalizes to NFC, so that one name is one name on every system", () => {
    const name = attachmentFileName(`caf${E_WITH_COMBINING_ACUTE}.txt`, [])
    expect(name).toBe(`caf${E_ACUTE}.txt`)
    expect(attachmentFileName(`caf${E_WITH_COMBINING_ACUTE}.txt`, [name])).toBe(`caf${E_ACUTE}-2.txt`)
  })

  it("replaces characters that some system does not allow in a name", () => {
    expect(attachmentFileName('a<b>c:d"e|f?g*h.txt', [])).toBe("a_b_c_d_e_f_g_h.txt")
    expect(attachmentFileName(`tab${String.fromCodePoint(9)}and${String.fromCodePoint(0)}null.txt`, [])).toBe(
      "tab_and_null.txt",
    )
  })

  it("drops dots and spaces from the end, as Windows would, and never returns an empty name", () => {
    expect(attachmentFileName("  notes. . ", [])).toBe("notes")
    expect(attachmentFileName("...", [])).toBe("attachment")
    expect(attachmentFileName("", [])).toBe("attachment")
    expect(attachmentFileName("   ", [])).toBe("attachment")
    expect(attachmentFileName("folder/", [])).toBe("attachment")
  })

  it("avoids the device names that Windows reserves, with or without an extension", () => {
    expect(attachmentFileName("CON", [])).toBe("_CON")
    expect(attachmentFileName("con.txt", [])).toBe("_con.txt")
    expect(attachmentFileName("LPT1.tar.gz", [])).toBe("_LPT1.tar.gz")
    expect(attachmentFileName("nul", [])).toBe("_nul")
    expect(attachmentFileName("console.txt", [])).toBe("console.txt")
    expect(attachmentFileName("com10.txt", [])).toBe("com10.txt")
  })

  it("limits the length to 100 characters and keeps the extension", () => {
    const long = attachmentFileName(`${"a".repeat(150)}.png`, [])
    expect([...long]).toHaveLength(100)
    expect(long.endsWith(".png")).toBe(true)
    // Characters that take four bytes each: the name also has to fit what a file system stores.
    const wide = attachmentFileName(`${ROCKET.repeat(120)}.png`, [])
    expect(new TextEncoder().encode(wide).byteLength).toBeLessThanOrEqual(240)
    expect(wide.endsWith(".png")).toBe(true)
    // A suffix for a collision still fits.
    const second = attachmentFileName(`${"a".repeat(150)}.png`, [long])
    expect([...second]).toHaveLength(100)
    expect(second.endsWith("-2.png")).toBe(true)
  })

  it("never returns a name that is taken, compared without regard to case", () => {
    expect(attachmentFileName("shot.png", ["shot.png"])).toBe("shot-2.png")
    expect(attachmentFileName("shot.png", ["Shot.PNG"])).toBe("shot-2.png")
    expect(attachmentFileName("a.txt", ["a.txt", "A-2.TXT"])).toBe("a-3.txt")
    expect(attachmentFileName("README", ["readme"])).toBe("README-2")
    expect(attachmentFileName("archive.tar.gz", ["archive.tar.gz"])).toBe("archive.tar-2.gz")
  })

  it("names a pasted image by the time it was pasted", () => {
    expect(pastedImageName(Date.UTC(2026, 10, 12, 9, 5, 7))).toBe("pasted-20261112-090507.png")
    expect(pastedImageName(Date.UTC(2026, 0, 2, 23, 59, 59), "jpg")).toBe("pasted-20260102-235959.jpg")
  })
})

describe("attachment references (spec 8.6, INV-12)", () => {
  it("is relative to the issue file, with forward slashes, on every system", () => {
    expect(attachmentDirectory(42)).toBe("attachments/000042")
    expect(attachmentReference(42, "screenshot.png")).toBe("![screenshot](attachments/000042/screenshot.png)")
    expect(attachmentReference(1234567, "report.pdf")).toBe("[report.pdf](attachments/1234567/report.pdf)")
  })

  it("is an image for what is shown inline, an SVG among them, and a link for everything else", () => {
    for (const name of ["a.png", "a.PNG", "a.jpg", "a.jpeg", "a.gif", "a.webp", "a.svg"]) {
      expect(inlineImageType(name), name).not.toBeNull()
      expect(attachmentReference(1, name).startsWith("!["), name).toBe(true)
    }
    expect(inlineImageType("photo.JPG")).toBe("image/jpeg")
    for (const name of ["report.pdf", "notes.md", "page.html", "README", ".png", "drawing.svg.html"]) {
      expect(inlineImageType(name), name).toBeNull()
      expect(attachmentReference(1, name).startsWith("["), name).toBe(true)
    }
  })

  it("encodes only what Markdown or a URL would misread, and keeps other characters readable", () => {
    expect(attachmentReference(1, "my file (1).png")).toBe("![my file (1)](attachments/000001/my%20file%20%281%29.png)")
    expect(attachmentReference(1, "50% #1?.txt")).toBe("[50% #1?.txt](attachments/000001/50%25%20%231%3F.txt)")
    expect(attachmentReference(1, "a[b].txt")).toBe("[a\\[b\\].txt](attachments/000001/a%5Bb%5D.txt)")
    expect(attachmentReference(1, `caf${E_ACUTE}.png`)).toBe(`![caf${E_ACUTE}](attachments/000001/caf${E_ACUTE}.png)`)
  })
})

function documentWith(description: string, updates = "") {
  const text = `---\nid: 42\ntitle: T\nstatus: todo\n---\n\n<!-- napkid:description:start -->\n\n${description}\n\n<!-- napkid:description:end -->\n\n<!-- napkid:updates:start -->\n${updates}\n<!-- napkid:updates:end -->\n`
  const parsed = parseIssueFile(bytes(text))
  if (!parsed.ok) {
    throw new Error(parsed.problem.message)
  }
  return parsed.document
}

describe("finding the attachments a text refers to", () => {
  it("finds images and links, inline and as definitions, and reads a reference the way it was written", () => {
    const description = [
      "![Screenshot](attachments/000042/screenshot.png) and [the report](attachments/000042/report.pdf).",
      "",
      'With a title: ![x](attachments/000042/titled.png "A title")',
      "Encoded: [x](attachments/000042/my%20file%20%281%29.png)",
      "In angle brackets: [x](<attachments/000042/with space.txt>)",
      "From this folder: [x](./attachments/000042/dot.txt)",
      "With a fragment: [x](attachments/000042/doc.pdf#page=2)",
      "[by definition]: attachments/000042/defined.png",
    ].join("\n")
    expect(referencedAttachments(documentWith(description))).toEqual([
      "defined.png",
      "doc.pdf",
      "dot.txt",
      "my file (1).png",
      "report.pdf",
      "screenshot.png",
      "titled.png",
      "with space.txt",
    ])
  })

  it("counts only files directly in the attachment folder of this issue", () => {
    const description = [
      "[other issue](attachments/000007/file.png)",
      "[deeper](attachments/000042/sub/file.png)",
      "[up](attachments/000042/../000007/file.png)",
      "[the folder](attachments/000042/)",
      "[absolute](/attachments/000042/file.png)",
      "[web](https://example.com/attachments/000042/file.png)",
      "[short id](attachments/42/file.png)",
    ].join("\n")
    expect(referencedAttachments(documentWith(description))).toEqual([])
  })

  it("leaves out what is in a code block, and what a deleted update said", () => {
    const description = [
      "```",
      "![in a fence](attachments/000042/fenced.png)",
      "```",
      "~~~md",
      "[also fenced](attachments/000042/tilde.png)",
      "~~~",
      "![outside](attachments/000042/outside.png)",
    ].join("\n")
    const updates = [
      '<!-- napkid:update:start id="a" at="2026-11-01T10:00:00Z" -->',
      "[in an update](attachments/000042/update.txt)",
      "<!-- napkid:update:end -->",
      '<!-- napkid:update:start id="b" at="2026-11-01T11:00:00Z" deleted_at="2026-11-02T10:00:00Z" -->',
      "[in a deleted update](attachments/000042/deleted.txt)",
      "<!-- napkid:update:end -->",
    ].join("\n")
    expect(referencedAttachments(documentWith(description, updates))).toEqual(["outside.png", "update.txt"])
  })
})
