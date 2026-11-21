import { defaultWorkspaceConfig, PROBLEM_CODES, WARNING_CODES } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { text } from "../test-support/bytes"
import { loadCorpus } from "../test-support/corpus"
import { issueWarnings, statusProblem } from "./classify"
import { untouchedPairs } from "./frontmatter"
import { editIssueFile, type IssueDocument, type IssueEdit, parseIssueFile } from "./issue-file"

const corpus = loadCorpus()
const config = defaultWorkspaceConfig("Corpus")

function classify(bytes: Uint8Array): { kind: "valid" } | { kind: "warning" | "problem"; codes: string[] } {
  const parsed = parseIssueFile(bytes)
  if (!parsed.ok) {
    return { kind: "problem", codes: [parsed.problem.code] }
  }
  const problem = statusProblem(parsed.document.fields, config)
  if (problem !== null) {
    return { kind: "problem", codes: [problem.code] }
  }
  const warnings = issueWarnings(parsed.document, config)
  return warnings.length === 0
    ? { kind: "valid" }
    : { kind: "warning", codes: [...new Set(warnings.map((w) => w.code))] }
}

const readable = corpus.flatMap((fixture) => {
  const parsed = parseIssueFile(fixture.bytes)
  return parsed.ok ? [{ name: fixture.name, document: parsed.document }] : []
})

const EDITS: [string, (document: IssueDocument) => IssueEdit][] = [
  ["the title", () => ({ title: 'A "quoted" title: with #signs' })],
  ["the status", () => ({ status: "done" })],
  ["the rank", () => ({ rank: "Zz9" })],
  ["a new priority", () => ({ priority: "urgent" })],
  ["no priority", () => ({ priority: null })],
  ["a new due date", () => ({ dueDate: "2027-01-31" })],
  ["no due date", () => ({ dueDate: null })],
  ["one more tag", (document) => ({ tags: [...document.fields.tags, "added tag"] })],
  ["one tag less", (document) => ({ tags: document.fields.tags.slice(1) })],
  ["other tags", () => ({ tags: ["2026", "true", "x: y"] })],
  ["no tags", () => ({ tags: [] })],
  ["timestamps", () => ({ updatedAt: "2027-01-01T00:00:00Z", completedAt: "2027-01-01T00:00:00Z" })],
  ["no completion time", () => ({ completedAt: null })],
  ["the description", () => ({ description: "New text.\n\n```\n<!-- napkid:description:end -->\n```\n" })],
  ["an empty description", () => ({ description: "" })],
  ["several things at once", () => ({ title: "Both", priority: "low", tags: ["x"], description: "Both.", rank: "B" })],
]

describe("fixture corpus", () => {
  it("covers every Problem and Warning code that a file in the root can show", () => {
    const covered = new Set(
      corpus.flatMap((fixture) => (fixture.expected.kind === "valid" ? [] : [fixture.expected.code])),
    )
    // Decided by the workspace, not by the content of one file: covered by the scan tests.
    const elsewhere = ["unreadable", "symlink", "id-mismatch", "name-not-canonical", "duplicate-id", "rank-duplicate"]
    // Needs a configuration with a required field, or attachments: covered by their own tests. And the
    // one code that is not about an issue file at all.
    const later = ["required-field-missing", "attachment-missing", "config-invalid"]
    const missing = [...PROBLEM_CODES, ...WARNING_CODES].filter(
      (code) => !covered.has(code) && !elsewhere.includes(code) && !later.includes(code),
    )
    expect(missing).toEqual([])
    expect(corpus.length).toBeGreaterThan(100)
  })

  it("holds the exact bytes it was written with, on every system", () => {
    // A checkout that converts line endings would silently turn these into different test cases.
    const file = (name: string) => corpus.find((fixture) => fixture.name === name)?.bytes ?? new Uint8Array()
    const count = (data: Uint8Array, byte: number) => data.filter((value) => value === byte).length
    expect(count(file("valid--canonical"), 0x0d)).toBe(0)
    expect(count(file("valid--crlf"), 0x0d)).toBe(count(file("valid--crlf"), 0x0a))
    expect([...file("valid--bom").subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect([...file("valid--bom-crlf").subarray(0, 5)]).toEqual([0xef, 0xbb, 0xbf, 0x2d, 0x2d])
    expect(file("valid--no-final-newline").at(-1)).toBe(0x3e)
    expect(count(file("valid--mixed-line-endings"), 0x0d)).toBeGreaterThan(1)
    expect(count(file("valid--mixed-line-endings"), 0x0d)).toBeLessThan(count(file("valid--mixed-line-endings"), 0x0a))
    expect([...file("problem-invalid-utf8--utf16").subarray(0, 2)]).toEqual([0xff, 0xfe])
    expect(file("problem-frontmatter-missing--empty-file").byteLength).toBe(0)
  })

  it.each(corpus)("classifies $name as its name says", ({ bytes, expected }) => {
    const actual = classify(bytes)
    expect(actual).toEqual(
      expected.kind === "valid" ? { kind: "valid" } : { kind: expected.kind, codes: [expected.code] },
    )
  })

  it.each(corpus)("gives a readable reason for $name", ({ bytes, expected }) => {
    const parsed = parseIssueFile(bytes)
    if (expected.kind === "problem" && !parsed.ok) {
      expect(parsed.problem.message).toMatch(/^[A-Z].*[.]$/s)
      expect(parsed.problem.line ?? 1).toBeGreaterThanOrEqual(1)
    }
  })

  it.each(readable)("W1 scenario P: writes $name back without changes as identical bytes", ({ document }) => {
    const unchanged = editIssueFile(document, {})
    expect(unchanged).toEqual({ ok: true, changed: false, document })
    const same = editIssueFile(document, {
      title: document.fields.title,
      status: document.fields.status,
      priority: document.fields.priority,
      dueDate: document.fields.dueDate,
      tags: document.fields.tags,
      description: document.body.description.text,
      ...(document.fields.rank === null ? {} : { rank: document.fields.rank }),
    })
    expect(same.ok && !same.changed && same.document.bytes).toBe(document.bytes)
  })

  describe.each(EDITS)("changing %s", (_name, makeEdit) => {
    it.each(readable)("W2 W3 in $name touches nothing else", ({ document }) => {
      const edit = makeEdit(document)
      const result = editIssueFile(document, edit)
      if (!result.ok) {
        throw new Error(result.message)
      }
      const after = result.document
      if (!result.changed) {
        expect(after.bytes).toBe(document.bytes)
        return
      }
      // W3 has already compared values, updates, outside text, and the untouched entries. These are
      // independent checks on the bytes.
      expect(after.bom).toBe(document.bom)
      expect(after.body.layout).toBe("marked")
      expect(text(after.bytes).includes("\r\n")).toBe(text(document.bytes).includes("\r\n"))
      const fieldsOnly = edit.description === undefined && document.body.layout === "marked"
      if (fieldsOnly) {
        expect(after.text.slice(after.frontmatter.bodyStart)).toBe(document.text.slice(document.frontmatter.bodyStart))
      }
      if (Object.keys(edit).length === 1 && edit.description !== undefined && document.body.layout === "marked") {
        const { start, end } = document.body.description.region
        expect(after.text.slice(0, start)).toBe(document.text.slice(0, start))
        expect(after.text.endsWith(document.text.slice(end))).toBe(true)
      }
      // Comments stay, except inside a list that is replaced or removed as a whole (spec 6.3).
      const comments = (yaml: string) => yaml.split("\n").filter((line) => /^\s*#/.test(line))
      const replacesList = edit.tags !== undefined && !edit.tags.some((tag) => document.fields.tags.includes(tag))
      const scope = (subject: IssueDocument) =>
        replacesList ? untouchedPairs(subject.frontmatter, new Set(["tags"])).join("") : subject.frontmatter.yaml
      expect(comments(scope(after))).toEqual(comments(scope(document)))

      // A second, identical change finds nothing left to do.
      const again = editIssueFile(after, edit)
      expect(again.ok && again.changed).toBe(false)
    })
  })
})
