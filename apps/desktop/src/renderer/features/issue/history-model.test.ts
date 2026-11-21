import { defaultWorkspaceConfig, type RevisionEvent, type RevisionInfo } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { describeEvent, formatRevisionTime, isReorderOnly, SOURCE_LABELS, summarize } from "./history-model"

const config = defaultWorkspaceConfig("Board")

function info(events: RevisionEvent[], overrides: Partial<RevisionInfo> = {}): RevisionInfo {
  return { revision: 2, timestamp: "2026-11-02T10:00:00Z", source: "application", events, damaged: false, ...overrides }
}

const words = (event: RevisionEvent, source: RevisionInfo["source"] = "application") =>
  describeEvent(event, { source }, config)

describe("activity wording (spec 9.4)", () => {
  it("puts every kind of event into words", () => {
    expect(words({ type: "issue_created" })).toBe("Issue created")
    expect(words({ type: "issue_created" }, "external")).toBe("Issue file found, written outside napkid")
    expect(words({ type: "external_change" })).toBe("Changed outside napkid")
    expect(words({ type: "description_changed" })).toBe("Description updated")
    expect(words({ type: "rank_changed", from: "a", to: "b" })).toBe("Moved within its column")
    expect(words({ type: "update_added", updateId: "u" })).toBe("Update added")
    expect(words({ type: "update_edited", updateId: "u" })).toBe("Update edited")
    expect(words({ type: "update_deleted", updateId: "u" })).toBe("Update deleted")
    expect(words({ type: "update_restored", updateId: "u" })).toBe("Update restored")
    expect(words({ type: "revision_restored", revision: 4 })).toBe("Restored to revision 4")
    expect(words({ type: "archived" })).toBe("Archived")
    expect(words({ type: "archived" }, "automatic")).toBe("Archived automatically")
    expect(words({ type: "unarchived" })).toBe("Brought back from the archive")
    expect(words({ type: "trashed" })).toBe("Moved to the trash")
    expect(words({ type: "restored_from_trash" })).toBe("Restored from the trash")
    expect(words({ type: "unknown", name: "issue_archived" })).toBe("Changed (issue_archived)")
  })

  it("names statuses and priorities as the workspace does, and shows an ID it no longer has as it is", () => {
    expect(words({ type: "field_changed", field: "status", from: "backlog", to: "in-progress" })).toBe(
      "Status changed from Backlog to In Progress",
    )
    expect(words({ type: "field_changed", field: "status", from: "blocked", to: "done" })).toBe(
      "Status changed from blocked to Done",
    )
    expect(words({ type: "field_changed", field: "priority", from: null, to: "high" })).toBe("Priority set to High")
    expect(words({ type: "field_changed", field: "priority", from: "critical", to: null })).toBe(
      "Priority cleared (was critical)",
    )
  })

  it("tells a value that was set from one that was changed or cleared", () => {
    expect(words({ type: "field_changed", field: "title", from: "Old", to: "New" })).toBe(
      'Title changed from "Old" to "New"',
    )
    expect(words({ type: "field_changed", field: "due_date", from: null, to: "2026-12-01" })).toBe(
      "Due date set to 2026-12-01",
    )
    expect(words({ type: "field_changed", field: "due_date", from: "2026-12-01", to: null })).toBe(
      "Due date cleared (was 2026-12-01)",
    )
    expect(words({ type: "field_changed", field: "tags", from: [], to: ["a", "b"] })).toBe("Tags set to a, b")
    expect(words({ type: "field_changed", field: "tags", from: ["a", "b"], to: ["a"] })).toBe(
      "Tags changed from a, b to a",
    )
    expect(words({ type: "field_changed", field: "tags", from: ["a"], to: [] })).toBe("Tags cleared (was a)")
    expect(words({ type: "field_changed", field: "tags", from: null, to: [] })).toBe("Tags changed")
  })

  it("sums a revision up in one line, and says so when its record cannot be read", () => {
    expect(
      summarize(
        info([
          { type: "description_changed" },
          { type: "field_changed", field: "status", from: "backlog", to: "todo" },
        ]),
        config,
      ),
    ).toBe("Description updated; Status changed from Backlog to Todo")
    expect(summarize(info([]), config)).toBe("Changed")
    expect(summarize(info([], { damaged: true, timestamp: null, source: null }), config)).toBe("Not readable")
  })

  it("folds only revisions that did nothing but move the issue within its column", () => {
    const move: RevisionEvent = { type: "rank_changed", from: "a", to: "b" }
    expect(isReorderOnly(info([move]))).toBe(true)
    expect(isReorderOnly(info([move, move]))).toBe(true)
    expect(isReorderOnly(info([move, { type: "field_changed", field: "status", from: "backlog", to: "todo" }]))).toBe(
      false,
    )
    expect(isReorderOnly(info([]))).toBe(false)
  })

  it("says so when a revision has no readable time, and names every source", () => {
    expect(formatRevisionTime(null)).toBe("Unknown time")
    expect(formatRevisionTime("2026-11-02T10:00:00Z")).toContain("2026")
    expect(SOURCE_LABELS).toEqual({
      application: "napkid",
      external: "another program",
      automatic: "napkid, automatically",
      migration: "a change in Settings",
    })
  })

  it("puts into words what a change in Settings did to an issue (spec 7.7)", () => {
    expect(words({ type: "field_changed", field: "status", from: "todo", to: "backlog" }, "migration")).toBe(
      "Status changed from Todo to Backlog",
    )
    expect(
      words({ type: "field_changed", field: "completed_at", from: null, to: "2026-11-12T10:00:00Z" }, "migration"),
    ).toMatch(/^Completion time set to .*2026/)
    // As a time of day here, not as the text the file holds.
    expect(
      words({ type: "field_changed", field: "completed_at", from: null, to: "2026-11-12T10:00:00Z" }, "migration"),
    ).not.toContain("T10:00:00Z")
    expect(
      words({ type: "field_changed", field: "completed_at", from: "2026-11-12T10:00:00Z", to: null }, "migration"),
    ).toMatch(/^Completion time cleared \(was .*2026.*\)$/)
  })
})
