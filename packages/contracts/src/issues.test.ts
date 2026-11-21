import { describe, expect, it } from "vitest"
import {
  CreateIssueInputSchema,
  IssueChangeSchema,
  IssueDetailSchema,
  PROBLEM_CODES,
  WARNING_CODES,
  WorkspaceProblemSchema,
} from "./issues"

const HASH = `sha256:${"a".repeat(64)}`

describe("issue contracts", () => {
  it("keeps the Problem and Warning codes stable", () => {
    expect(PROBLEM_CODES).toEqual([
      "unreadable",
      "invalid-utf8",
      "symlink",
      "frontmatter-missing",
      "frontmatter-invalid",
      "id-invalid",
      "title-invalid",
      "status-invalid",
      "status-unknown",
      "id-mismatch",
      "name-not-canonical",
      "duplicate-id",
      "markers-invalid",
      "config-invalid",
    ])
    expect(WARNING_CODES).toEqual([
      "required-field-missing",
      "priority-unknown",
      "priority-invalid",
      "due-date-invalid",
      "tags-invalid",
      "rank-missing",
      "rank-invalid",
      "rank-duplicate",
      "title-invalid",
      "timestamp-invalid",
      "lifecycle-inconsistent",
      "attachment-missing",
    ])
  })

  it("normalizes what a new issue is created from", () => {
    expect(CreateIssueInputSchema.parse({ title: "  New  ", tags: ["b", " a ", "b"] })).toEqual({
      title: "New",
      tags: ["b", "a"],
    })
    expect(CreateIssueInputSchema.parse({ title: "x", priority: null, dueDate: null })).toEqual({
      title: "x",
      priority: null,
      dueDate: null,
    })
    for (const input of [
      {},
      { title: "" },
      { title: "x", dueDate: "soon" },
      { title: "x", tags: ["a,b"] },
      { title: "x", unknown: 1 },
    ]) {
      expect(CreateIssueInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(false)
    }
  })

  it("accepts each kind of change and nothing else (spec 8.1)", () => {
    const valid = [
      { type: "set-title", value: " New ", seen: "Old" },
      { type: "set-status", value: "done", seen: "todo" },
      { type: "set-priority", value: null, seen: "high" },
      { type: "set-due-date", value: "2026-12-01", seen: null },
      { type: "set-tags", value: ["a"], seen: [] },
      { type: "set-description", text: "", baseHash: HASH },
      { type: "add-update", text: "A new update." },
      { type: "edit-update", updateId: "u-1", text: "Reworded.", seenHash: HASH },
      { type: "delete-update", updateId: "u-1", seenHash: HASH },
      { type: "restore-update", updateId: "u-1", seenHash: HASH },
    ]
    for (const change of valid) {
      expect(IssueChangeSchema.safeParse(change).success, change.type).toBe(true)
    }
    expect(IssueChangeSchema.parse(valid[0])).toMatchObject({ value: "New" })
    const invalid = [
      { type: "set-title", value: "", seen: "Old" },
      { type: "set-title", value: "New" },
      { type: "set-due-date", value: "2026-02-30", seen: null },
      { type: "set-description", text: "x", baseHash: "not a hash" },
      { type: "set-description", text: "x", baseHash: HASH, extra: true },
      { type: "set-rank", value: "a", seen: "b" },
      // A change to an update says which one, and what the user saw of it (spec 8.5).
      { type: "edit-update", text: "Reworded.", seenHash: HASH },
      { type: "edit-update", updateId: "", text: "Reworded.", seenHash: HASH },
      { type: "edit-update", updateId: "u-1", text: "Reworded." },
      { type: "delete-update", updateId: "u-1" },
      { type: "delete-update", updateId: "u-1", seenHash: "not a hash" },
      { type: "restore-update", updateId: "u-1", seenHash: HASH, text: "Whatever the page says." },
      { type: "add-update", text: "A new update.", id: "u-chosen-by-the-page" },
      { type: "add-update", text: "A new update.", at: "2026-01-01T00:00:00Z" },
      null,
    ]
    for (const change of invalid) {
      expect(IssueChangeSchema.safeParse(change).success, JSON.stringify(change)).toBe(false)
    }
  })

  it("describes an issue and a problem in shapes that cross the process boundary unchanged", () => {
    const detail = {
      id: 1,
      title: "x",
      status: "todo",
      rank: null,
      priority: null,
      dueDate: null,
      tags: [],
      createdAt: "2026-11-12T09:00:00Z",
      updatedAt: "2026-11-12T09:00:00Z",
      completedAt: null,
      warnings: [{ code: "rank-missing", field: "rank", message: "m" }],
      version: HASH,
      description: { text: "", hash: HASH },
      updates: [{ id: "u", at: "2026-11-12T09:00:00Z", editedAt: null, deletedAt: null, text: "t", hash: HASH }],
      archivedAt: null,
      unarchivedAt: "2026-11-12T09:00:00Z",
      trashedAt: null,
      restoredAt: null,
    }
    expect(IssueDetailSchema.parse(detail)).toEqual(detail)
    expect(IssueDetailSchema.safeParse({ ...detail, path: "/absolute" }).success).toBe(false)
    expect(IssueDetailSchema.safeParse({ ...detail, restoredAt: "yesterday" }).success).toBe(false)
    expect(WorkspaceProblemSchema.parse({ path: "000001.md", code: "symlink", message: "m" })).toEqual({
      path: "000001.md",
      code: "symlink",
      message: "m",
    })
    expect(WorkspaceProblemSchema.safeParse({ path: "x", code: "made-up", message: "m" }).success).toBe(false)
  })
})
