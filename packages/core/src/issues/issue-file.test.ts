import { isValidTag, isValidTitle } from "@napkid/contracts"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import { renderQuoted } from "./frontmatter"
import { editIssueFile, type IssueEdit, parseIssueFile, renderNewIssue } from "./issue-file"

const BOM = String.fromCharCode(0xfeff)

function parse(source: string) {
  const result = parseIssueFile(bytes(source))
  if (!result.ok) {
    throw new Error(`Expected a valid file: ${result.problem.message}`)
  }
  return result.document
}

/** Applies a change and returns the new file text. */
function edited(source: string, edit: IssueEdit): string {
  const result = editIssueFile(parse(source), edit)
  if (!result.ok) {
    throw new Error(result.message)
  }
  return text(result.document.bytes)
}

function refusal(source: string, edit: IssueEdit): string {
  const result = editIssueFile(parse(source), edit)
  if (result.ok) {
    throw new Error("Expected the change to be refused")
  }
  return result.message
}

const BODY = `
## Description

<!-- napkid:description:start -->

Text.

<!-- napkid:description:end -->

## Updates

<!-- napkid:updates:start -->

<!-- napkid:updates:end -->
`

function file(...frontmatter: string[]): string {
  return `---\n${frontmatter.join("\n")}\n---\n${BODY}`
}

const PLAIN = file("id: 42", 'title: "Old"', "status: todo", 'rank: "V"')

describe("reading an issue file", () => {
  it("reads every managed field", () => {
    const document = parse(
      file(
        "id: 42",
        'title: "  Padded  "',
        "status: done",
        'rank: "a0V"',
        "priority: high",
        'due_date: "2026-12-01"',
        "tags: [b, a, b]",
        'created_at: "2026-11-12T09:00:00Z"',
        'updated_at: "2026-11-12T11:30:00.999Z"',
        'completed_at: "2026-11-12T11:30:00Z"',
      ),
    )
    expect(document.fields).toEqual({
      id: 42,
      title: "Padded",
      status: "done",
      rank: "a0V",
      priority: "high",
      dueDate: "2026-12-01",
      tags: ["b", "a"],
      createdAt: "2026-11-12T09:00:00Z",
      updatedAt: "2026-11-12T11:30:00Z",
      completedAt: "2026-11-12T11:30:00Z",
      archivedAt: null,
      unarchivedAt: null,
      trashedAt: null,
      restoredAt: null,
    })
    expect(document.warnings).toEqual([])
    expect(document.version).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(document.body.description.text).toBe("Text.")
  })

  it("reports the line of a YAML error and of a marker problem in the file", () => {
    const yaml = parseIssueFile(bytes('---\nid: 42\ntitle: "open\nstatus: todo\n---\n'))
    expect(yaml).toMatchObject({ ok: false, problem: { code: "frontmatter-invalid" } })
    expect(!yaml.ok && yaml.problem.line).toBeGreaterThanOrEqual(3)
    const markers = parseIssueFile(
      bytes("---\nid: 42\ntitle: x\nstatus: todo\n---\ntext\n<!-- napkid:updates:end -->\n"),
    )
    expect(markers).toMatchObject({ ok: false, problem: { code: "markers-invalid", line: 7 } })
  })

  it("never throws, whatever the bytes", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 400 }), (data) => {
        expect(typeof parseIssueFile(data).ok).toBe("boolean")
      }),
      { numRuns: 300 },
    )
    const piece = fc.constantFrom(
      "---\n",
      "id: 42\n",
      "title: x\n",
      "status: todo\n",
      "tags:\n  - a\n",
      "tags: [a,\n",
      "? [complex]\n: key\n",
      "&a x: *a\n",
      "<!-- napkid:description:start -->\n",
      "<!-- napkid:description:end -->\n",
      "<!-- napkid:updates:start -->\n",
      "<!-- napkid:updates:end -->\n",
      "```\n",
      "\r\n",
      BOM,
      "\t",
      ": ",
      "- ",
      "#",
    )
    fc.assert(
      fc.property(fc.array(fc.oneof(piece, fc.string({ maxLength: 8 })), { maxLength: 25 }), (parts) => {
        const result = parseIssueFile(bytes(parts.join("")))
        if (result.ok) {
          expect(editIssueFile(result.document, {}).ok).toBe(true)
        }
      }),
      { numRuns: 500 },
    )
  })
})

describe("W2: changing a field edits the file in place", () => {
  it("replaces only the value and keeps a comment behind it", () => {
    const source = file("id: 42", 'title: "Old"   # the short name', "status: todo", 'rank: "V"')
    expect(edited(source, { title: "New" })).toBe(source.replace('"Old"', '"New"'))
  })

  it("keeps the formatting of every other entry", () => {
    const source = file(
      "# head",
      "id:    42",
      "title:   Old",
      "custom: {a: 1,   b: [x,y]}",
      "status:  'todo'",
      "rank: V",
      "",
      "# tail",
    )
    expect(edited(source, { status: "in-progress" })).toBe(source.replace("'todo'", "in-progress"))
    expect(edited(source, { title: "New" })).toBe(source.replace("title:   Old", 'title:   "New"'))
  })

  it("adds a new key behind the nearest key that precedes it in the standard order", () => {
    expect(edited(PLAIN, { priority: "high" })).toBe(PLAIN.replace('rank: "V"\n', 'rank: "V"\npriority: high\n'))
    const shuffled = file('rank: "V"', "status: todo", "extra: 1", 'title: "Old"', "id: 42")
    expect(edited(shuffled, { dueDate: "2026-12-01" })).toBe(
      shuffled.replace('rank: "V"\n', 'rank: "V"\ndue_date: "2026-12-01"\n'),
    )
    expect(edited(PLAIN, { updatedAt: "2026-11-12T10:00:00Z", priority: "low", tags: ["a"] })).toBe(
      PLAIN.replace('rank: "V"\n', 'rank: "V"\npriority: low\ntags:\n  - a\nupdated_at: "2026-11-12T10:00:00Z"\n'),
    )
  })

  it("removes an entry with its line, and leaves the comment above it", () => {
    const source = file(
      "id: 42",
      'title: "Old"',
      "status: todo",
      'rank: "V"',
      "# about the priority",
      "priority: high # bumped",
      "extra: 1",
    )
    expect(edited(source, { priority: null })).toBe(source.replace("priority: high # bumped\n", ""))
  })

  it("sets and removes the lifecycle times, each in its place in the standard order (spec 8.7)", () => {
    const at = (day: number) => `2026-11-${day}T10:00:00Z`
    const archived = edited(PLAIN, { archivedAt: at(12), updatedAt: at(12) })
    expect(archived).toBe(
      PLAIN.replace('rank: "V"\n', `rank: "V"\nupdated_at: "${at(12)}"\narchived_at: "${at(12)}"\n`),
    )
    const trashed = edited(archived, { trashedAt: at(13), updatedAt: at(13) })
    expect(trashed).toBe(
      PLAIN.replace(
        'rank: "V"\n',
        `rank: "V"\nupdated_at: "${at(13)}"\narchived_at: "${at(12)}"\ntrashed_at: "${at(13)}"\n`,
      ),
    )
    // Back from the trash: both marks go, and the time of the return is kept.
    const restored = edited(trashed, { trashedAt: null, archivedAt: null, restoredAt: at(14), updatedAt: at(14) })
    expect(restored).toBe(
      PLAIN.replace('rank: "V"\n', `rank: "V"\nupdated_at: "${at(14)}"\nrestored_at: "${at(14)}"\n`),
    )
    const unarchived = edited(archived, { archivedAt: null, unarchivedAt: at(15), updatedAt: at(15) })
    expect(unarchived).toBe(
      PLAIN.replace('rank: "V"\n', `rank: "V"\nupdated_at: "${at(15)}"\nunarchived_at: "${at(15)}"\n`),
    )
    expect(parse(unarchived).fields).toMatchObject({ archivedAt: null, unarchivedAt: at(15), trashedAt: null })
  })

  it("leaves the rest of a file alone when a lifecycle time is set: comments, unknown keys, the body", () => {
    const source = file(
      "# head",
      "id: 42",
      "title: Old   # the short name",
      "status: todo",
      "rank: V",
      "source_id: JIRA-7",
      'completed_at: "2026-11-01T00:00:00Z"',
    )
    expect(edited(source, { archivedAt: "2026-11-12T10:00:00Z" })).toBe(
      source.replace(
        'completed_at: "2026-11-01T00:00:00Z"\n',
        'completed_at: "2026-11-01T00:00:00Z"\narchived_at: "2026-11-12T10:00:00Z"\n',
      ),
    )
  })

  it("fills an empty value in front of its comment", () => {
    const source = file(
      "id: 42",
      'title: "Old"',
      "status: todo",
      'rank: "V"',
      "priority:   # decide later",
      "due_date:",
    )
    expect(edited(source, { priority: "high", dueDate: "2026-12-01" })).toBe(
      source
        .replace("priority:   # decide later", "priority: high   # decide later")
        .replace("due_date:", 'due_date: "2026-12-01"'),
    )
  })

  it("replaces block scalars, multi-line values, and values of the wrong kind as a whole", () => {
    const block = file("id: 42", "title: |", "  First", "  Second", "status: todo", 'rank: "V"')
    expect(edited(block, { title: "New" })).toBe(block.replace("title: |\n  First\n  Second\n", 'title: "New"\n'))
    const plain = file("id: 42", "title: First", "  second half", "status: todo", 'rank: "V"')
    expect(edited(plain, { title: "New" })).toBe(plain.replace("First\n  second half", '"New"'))
    const wrong = file("id: 42", 'title: "Old"', "status: todo", 'rank: "V"', "priority:", "  - high", "  - low")
    expect(edited(wrong, { priority: "high" })).toBe(
      wrong.replace("priority:\n  - high\n  - low\n", "priority: high\n"),
    )
  })

  it("quotes what could be misread and leaves safe words plain", () => {
    const result = edited(PLAIN, {
      status: "true",
      priority: "2nd",
      tags: ["plain-tag", "two words", "x: y", "null", "#1"],
    })
    expect(result).toContain('status: "true"\n')
    expect(result).toContain('priority: "2nd"\n')
    expect(result).toContain('tags:\n  - plain-tag\n  - two words\n  - "x: y"\n  - "null"\n  - "#1"\n')
  })

  it("changes list items line by line, so comments on the others survive", () => {
    const source = file(
      "id: 42",
      'title: "Old"',
      "status: todo",
      'rank: "V"',
      "tags:",
      "    - backend   # server side",
      "    # about export",
      "    - export",
      "    - old",
      "extra: 1",
    )
    expect(edited(source, { tags: ["backend", "export", "old", "new one"] })).toBe(
      source.replace("    - old\n", "    - old\n    - new one\n"),
    )
    expect(edited(source, { tags: ["backend", "old"] })).toBe(source.replace("    - export\n", ""))
    expect(edited(source, { tags: ["export", "old", "x"] })).toBe(
      source.replace("    - backend   # server side\n", "").replace("    - old\n", "    - old\n    - x\n"),
    )
    expect(edited(source, { tags: ["backend"] })).toBe(source.replace("    - export\n    - old\n", ""))
  })

  it("rewrites a list whose order changes, and keeps the flow style of a one-line list", () => {
    const block = file("id: 42", 'title: "Old"', "status: todo", 'rank: "V"', "tags:", "- a", "- b")
    expect(edited(block, { tags: ["b", "a"] })).toBe(block.replace("tags:\n- a\n- b\n", "tags:\n  - b\n  - a\n"))
    const flow = file("id: 42", 'title: "Old"', "status: todo", 'rank: "V"', "tags: [a,  b]   # labels")
    expect(edited(flow, { tags: ["a", "b", "c d"] })).toBe(flow.replace("[a,  b]", "[a, b, c d]"))
    expect(edited(flow, { tags: [] })).toBe(flow.replace("tags: [a,  b]   # labels\n", ""))
    const multi = file("id: 42", 'title: "Old"', "status: todo", 'rank: "V"', "tags: [a,", "  b]")
    expect(edited(multi, { tags: ["a"] })).toBe(multi.replace("tags: [a,\n  b]\n", "tags:\n  - a\n"))
    const scalar = file("id: 42", 'title: "Old"', "status: todo", 'rank: "V"', "tags: feature")
    expect(edited(scalar, { tags: ["feature"] })).toBe(scalar.replace("tags: feature\n", "tags:\n  - feature\n"))
  })

  it("keeps CRLF line endings, a byte-order mark, and the indentation of the keys", () => {
    const crlf = BOM + file("  id: 42", '  title: "Old"', "  status: todo", '  rank: "V"').replaceAll("\n", "\r\n")
    const result = edited(crlf, { priority: "high", tags: ["a"], description: "One\nTwo" })
    expect(result.startsWith(BOM)).toBe(true)
    expect(result).toContain('  rank: "V"\r\n  priority: high\r\n  tags:\r\n    - a\r\n')
    expect(result).toContain(
      "<!-- napkid:description:start -->\r\n\r\nOne\r\nTwo\r\n\r\n<!-- napkid:description:end -->",
    )
    expect(result.replaceAll("\r\n", "")).not.toContain("\n")
  })

  it("leaves a missing final newline and mixed line endings outside the change alone", () => {
    const source = `${PLAIN.replace("id: 42\n", "id: 42\r\n")}trailing text`
    const result = edited(source, { title: "New" })
    expect(result).toBe(source.replace('"Old"', '"New"'))
  })
})

describe("W2: changing the description", () => {
  it("replaces the text between the markers and nothing else", () => {
    expect(edited(PLAIN, { description: "\n\nNew text.\r\nSecond line.\n\n" })).toBe(
      PLAIN.replace("Text.", "New text.\nSecond line."),
    )
    expect(edited(PLAIN, { description: "   " })).toBe(PLAIN.replace("Text.\n\n", ""))
  })

  it("gives a compact region the standard blank lines, and only that region", () => {
    const compact =
      "---\nid: 42\ntitle: x\nstatus: todo\nrank: V\n---\n<!-- napkid:description:start -->\nold\n<!-- napkid:description:end -->\nbetween\n<!-- napkid:updates:start -->\n<!-- napkid:updates:end -->"
    expect(edited(compact, { description: "new" })).toBe(compact.replace("\nold\n", "\n\nnew\n\n"))
  })

  it("scenario Q, W4: refuses a marker line outside a fence and accepts it inside one", () => {
    const marker = "<!-- napkid:description:end -->"
    const before = parse(PLAIN)
    const refused = editIssueFile(before, { description: `Look:\n${marker}\n` })
    expect(refused).toEqual({
      ok: false,
      message:
        "The description cannot be saved. Line 2 is a napkid marker. Put it inside a code fence to keep it as text.",
    })
    const fenced = `Look:\n\n\`\`\`html\n${marker}\n\`\`\``
    const accepted = editIssueFile(before, { description: fenced })
    expect(accepted.ok && accepted.document.body.description.text).toBe(fenced)
    expect(accepted.ok && editIssueFile(accepted.document, {}).ok).toBe(true)
    expect(refusal(PLAIN, { description: "```\nnever closed" })).toMatch(/never closed/)
  })

  it("W4: arbitrary text is refused or reads back as written, with everything else untouched", () => {
    const line = fc.oneof(
      fc.string(),
      fc.constantFrom("```", "~~~~", "<!-- napkid:updates:end -->", "---", "# h", "  x", "", "\t", "<!--", "title: y"),
    )
    const before = parse(PLAIN)
    fc.assert(
      fc.property(fc.array(line, { maxLength: 10 }), (lines) => {
        const input = lines.join("\n")
        const result = editIssueFile(before, { description: input })
        if (!result.ok) {
          expect(result.message).toMatch(/^The description cannot be saved/)
          return
        }
        expect(result.document.fields).toEqual(before.fields)
        expect(result.document.body.outside).toEqual(before.body.outside)
        expect(result.document.body.description.text.replaceAll("\r", "")).toBe(
          input
            .replaceAll("\r\n", "\n")
            .split("\n")
            .join("\n")
            .replace(/^(?:[ \t]*\n)+/, "")
            .replace(/(?:\n[ \t]*)+$/, "")
            .replaceAll("\r", "")
            .replace(/^[ \t]+$/, ""),
        )
      }),
      { numRuns: 500 },
    )
  })
})

describe("a file without markers (spec 6.7)", () => {
  const HAND = "---\nid: 7\ntitle: By hand\nstatus: todo\n---\n\nMy notes.\n\n## Mine\n"

  it("reads the whole body as the description and reports the missing rank", () => {
    const document = parse(HAND)
    expect(document.body.layout).toBe("unmarked")
    expect(document.body.description.text).toBe("My notes.\n\n## Mine")
    expect(document.warnings.map((warning) => warning.code)).toEqual(["rank-missing"])
  })

  it("scenario N: the first change completes the file and wraps the body as it is", () => {
    const result = edited(HAND, {
      priority: "high",
      rank: "V",
      createdAt: "2026-11-12T09:00:00Z",
      updatedAt: "2026-11-12T10:00:00Z",
    })
    expect(result).toBe(
      `---\nid: 7\ntitle: By hand\nstatus: todo\nrank: "V"\npriority: high\ncreated_at: "2026-11-12T09:00:00Z"\nupdated_at: "2026-11-12T10:00:00Z"\n---\n${BODY.replace("Text.", "My notes.\n\n## Mine")}`,
    )
    expect(parse(result).warnings).toEqual([])
  })

  it("wraps an empty body, also when the file ends right after the frontmatter", () => {
    const expected = `---\nid: 7\ntitle: New\nstatus: todo\n---\n${BODY.replace("Text.\n\n", "")}`
    expect(edited("---\nid: 7\ntitle: By hand\nstatus: todo\n---\n", { title: "New" }).replace('"New"', "New")).toBe(
      expected,
    )
    expect(edited("---\nid: 7\ntitle: By hand\nstatus: todo\n---", { title: "New" }).replace('"New"', "New")).toBe(
      expected,
    )
  })

  it("refuses to wrap a body whose code fence is never closed", () => {
    expect(refusal("---\nid: 7\ntitle: x\nstatus: todo\n---\n```\nopen\n", { title: "New" })).toMatch(/never closed/)
  })
})

describe("W3: the self-check", () => {
  it("INV-2 leaves an alias as written: it follows its anchor, as its author asked", () => {
    const source = file("id: 42", 'title: "Old"', "status: &s todo", "mirror: *s", 'rank: "V"')
    expect(edited(source, { status: "done" })).toBe(source.replace("&s todo", "&s done"))
    const aliased = file("default: &d todo", "id: 42", 'title: "Old"', "status: *d", 'rank: "V"')
    expect(parse(aliased).fields.status).toBe("todo")
    expect(edited(aliased, { status: "done" })).toBe(aliased.replace("status: *d", "status: done"))
  })

  it("refuses a change that would damage another entry", () => {
    const source = file("id: 42", 'title: "Old"', "status: todo", 'rank: "V"', "tags: &t [a]", "copy: *t")
    expect(refusal(source, { tags: [] })).toMatch(/^The change would damage the file/)
  })

  it("refuses a change that a tag on the value turns into invalid YAML", () => {
    const source = file("id: 42", 'title: "Old"', "status: todo", "rank: !!binary V")
    const result = editIssueFile(parse(source), { rank: "not base64 !" })
    expect(result.ok).toBe(false)
  })
})

describe("writing strings", () => {
  it("escapes what would break a line or hide in it, and keeps other characters as they are", () => {
    const awkward = `a"b\\c\td${String.fromCharCode(0x85, 0x2028, 0x2029, 0xfeff, 0x7f, 0x01)}`
    expect(renderQuoted(awkward)).toBe('"a\\"b\\\\c\\td\\u0085\\u2028\\u2029\\ufeff\\x7f\\x01"')
    expect(renderQuoted("é 😀 ש")).toBe('"é 😀 ש"')
    expect(renderQuoted("a\nb\r")).toBe('"a\\nb\\r"')
  })

  it("arbitrary titles and tags read back exactly as written", () => {
    const before = parse(PLAIN)
    const word = fc.string({ unit: "grapheme", minLength: 1, maxLength: 20 }).map((value) => value.trim())
    fc.assert(
      fc.property(word, fc.uniqueArray(word, { maxLength: 4 }), (title, tags) => {
        fc.pre(isValidTitle(title) && tags.every(isValidTag))
        const result = editIssueFile(before, { title, tags })
        expect(result.ok && result.document.fields.title).toBe(title)
        expect(result.ok && result.document.fields.tags).toEqual(tags)
      }),
      { numRuns: 500 },
    )
  })
})

describe("a new issue file", () => {
  const issue = {
    id: 42,
    title: 'Implement "export"',
    status: "in-progress",
    rank: "a0V",
    priority: "high",
    dueDate: "2026-12-01",
    tags: ["backend", "needs review"],
    createdAt: "2026-11-12T09:00:00Z",
    completedAt: null,
    description: "Implement Markdown workspace export.",
  }

  it("has the layout of spec 6.1", () => {
    const result = renderNewIssue(issue)
    expect(result.ok && text(result.document.bytes)).toBe(`---
id: 42
title: "Implement \\"export\\""
status: in-progress
rank: "a0V"
priority: high
due_date: "2026-12-01"
tags:
  - backend
  - needs review
created_at: "2026-11-12T09:00:00Z"
updated_at: "2026-11-12T09:00:00Z"
---
${BODY.replace("Text.", "Implement Markdown workspace export.")}`)
    expect(result.ok && result.document.warnings).toEqual([])
  })

  it("leaves out what has no value, and writes a completion time when there is one", () => {
    const result = renderNewIssue({
      ...issue,
      priority: null,
      dueDate: null,
      tags: [],
      completedAt: issue.createdAt,
      description: "",
    })
    const written = result.ok ? text(result.document.bytes) : ""
    expect(written).not.toMatch(/priority|due_date|tags/)
    expect(written).toContain('completed_at: "2026-11-12T09:00:00Z"\n---\n')
    expect(written).toContain("<!-- napkid:description:start -->\n\n<!-- napkid:description:end -->")
  })

  it("W4: refuses a description that would break the file", () => {
    expect(renderNewIssue({ ...issue, description: "<!-- napkid:updates:start -->" })).toMatchObject({ ok: false })
    expect(renderNewIssue({ ...issue, description: "~~~\nopen" })).toMatchObject({ ok: false })
  })

  it("W3: refuses values that do not survive being read back", () => {
    expect(renderNewIssue({ ...issue, rank: "not a rank" })).toMatchObject({ ok: false })
    expect(renderNewIssue({ ...issue, id: 0 })).toMatchObject({ ok: false })
  })
})
