import { describe, expect, it } from "vitest"
import { historyCalls } from "./calls"
import {
  GetRevisionRequestSchema,
  RestoreRevisionRequestSchema,
  RevisionEventSchema,
  RevisionInfoSchema,
  RevisionSchema,
} from "./history"

const HASH = `sha256:${"a".repeat(64)}`

const info = {
  revision: 3,
  timestamp: "2026-11-12T09:00:00Z",
  source: "application",
  events: [{ type: "description_changed" }],
  damaged: false,
}

describe("history (spec 9.2 to 9.6)", () => {
  it("knows every event of a revision, and passes an event it does not know on by its name", () => {
    for (const event of [
      { type: "issue_created" },
      { type: "external_change" },
      { type: "description_changed" },
      { type: "rank_changed", from: null, to: "a0" },
      { type: "field_changed", field: "status", from: "backlog", to: "todo" },
      { type: "field_changed", field: "tags", from: [], to: ["a", "b"] },
      { type: "field_changed", field: "due_date", from: "2026-12-01", to: null },
      { type: "update_added", updateId: "u-1" },
      { type: "update_edited", updateId: "u-1" },
      { type: "update_deleted", updateId: "u-1" },
      { type: "update_restored", updateId: "u-1" },
      { type: "revision_restored", revision: 2 },
      { type: "archived" },
      { type: "unarchived" },
      { type: "trashed" },
      { type: "restored_from_trash" },
      { type: "unknown", name: "issue_archived" },
    ]) {
      expect(RevisionEventSchema.parse(event), event.type).toEqual(event)
    }
    expect(RevisionEventSchema.safeParse({ type: "issue_archived" }).success).toBe(false)
    expect(RevisionEventSchema.safeParse({ type: "field_changed", field: "rank", from: "a", to: "b" }).success).toBe(
      false,
    )
    expect(RevisionEventSchema.safeParse({ type: "update_added" }).success).toBe(false)
    expect(RevisionEventSchema.safeParse({ type: "archived", to: ".napkid/archive" }).success).toBe(false)
    expect(RevisionEventSchema.safeParse({ type: "revision_restored", revision: 0 }).success).toBe(false)
  })

  it("describes a revision by its record, and one whose record cannot be read as damaged", () => {
    expect(RevisionInfoSchema.parse(info)).toEqual(info)
    const damaged = { revision: 4, timestamp: null, source: null, events: [], damaged: true }
    expect(RevisionInfoSchema.parse(damaged)).toEqual(damaged)
    expect(RevisionInfoSchema.safeParse({ ...info, revision: 0 }).success).toBe(false)
    expect(RevisionInfoSchema.safeParse({ ...info, source: "someone" }).success).toBe(false)
    expect(RevisionInfoSchema.safeParse({ ...info, timestamp: "yesterday" }).success).toBe(false)
    // No path of a snapshot or of its record leaves the main process (spec 14.4).
    expect(RevisionInfoSchema.safeParse({ ...info, path: ".napkid/history/000001/000003.md" }).success).toBe(false)
  })

  it("hands a snapshot out as text, with the issue it holds when it can be read as one", () => {
    const issue = {
      title: "First",
      status: "todo",
      priority: null,
      dueDate: null,
      tags: [],
      description: "Text.",
      updates: [
        { id: "u-1", at: "2026-11-12T09:00:00Z", editedAt: null, deletedAt: null, text: "An update.", hash: HASH },
      ],
    }
    expect(RevisionSchema.parse({ ...info, markdown: "---\n---\n", issue })).toMatchObject({ issue })
    expect(RevisionSchema.parse({ ...info, markdown: "not an issue file", issue: null }).issue).toBeNull()
    expect(RevisionSchema.safeParse(info).success).toBe(false)
    expect(historyCalls.getRevision.response.safeParse({ ...info, markdown: "", issue: null }).success).toBe(true)
    expect(historyCalls.listRevisions.response.safeParse([info]).success).toBe(true)
    expect(historyCalls.listRevisions.response.safeParse([{ ...info, markdown: "" }]).success).toBe(false)
  })

  it("asks for a revision by issue and number", () => {
    expect(GetRevisionRequestSchema.safeParse({ id: 4, revision: 1 }).success).toBe(true)
    expect(GetRevisionRequestSchema.safeParse({ id: 4, revision: 0 }).success).toBe(false)
    expect(GetRevisionRequestSchema.safeParse({ id: 4, revision: 1.5 }).success).toBe(false)
    expect(GetRevisionRequestSchema.safeParse({ id: 4 }).success).toBe(false)
  })

  it("INV-1: restores only against the version of the file the user saw (spec 9.6)", () => {
    const request = { id: 4, revision: 2, seenVersion: HASH }
    expect(RestoreRevisionRequestSchema.parse(request)).toEqual(request)
    expect(RestoreRevisionRequestSchema.safeParse({ id: 4, revision: 2 }).success).toBe(false)
    expect(RestoreRevisionRequestSchema.safeParse({ ...request, seenVersion: "abc" }).success).toBe(false)
    // A value of the revision that the workspace no longer has is replaced; a priority may be cleared.
    expect(RestoreRevisionRequestSchema.safeParse({ ...request, status: "done", priority: null }).success).toBe(true)
    expect(RestoreRevisionRequestSchema.safeParse({ ...request, priority: "high" }).success).toBe(true)
    expect(RestoreRevisionRequestSchema.safeParse({ ...request, status: null }).success).toBe(false)
    expect(RestoreRevisionRequestSchema.safeParse({ ...request, title: "Another" }).success).toBe(false)
    expect(historyCalls.restoreRevision.request.safeParse(request).success).toBe(true)
  })
})
