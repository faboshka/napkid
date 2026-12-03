import { defaultWorkspaceConfig, type WorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { issue } from "@/test/fake-api"
import {
  type BoardView,
  boardColumns,
  compareManual,
  isArranged,
  isOverdue,
  keepUnchangedLists,
  knownTags,
  localToday,
  MANUAL_ORDER,
  matchesFilters,
  matchesQuickFind,
  NO_VALUE,
  neighborsAt,
  showsOnCard,
} from "./model"

const config = defaultWorkspaceConfig("Board")
const plain: BoardView = { quickFind: "", priorities: [], tags: [], sort: MANUAL_ORDER }

function ids(view: Partial<BoardView>, issues = SAMPLE, subject: WorkspaceConfig = config): number[][] {
  return boardColumns(issues, subject, { ...plain, ...view }).map((column) => column.issues.map((entry) => entry.id))
}

const SAMPLE = [
  issue(1, {
    title: "Export data",
    rank: "b",
    priority: "high",
    tags: ["backend"],
    dueDate: "2026-12-01",
    updatedAt: "2026-11-03T00:00:00Z",
  }),
  issue(2, {
    title: "Import data",
    rank: "B",
    priority: "low",
    tags: ["backend", "ui"],
    updatedAt: "2026-11-05T00:00:00Z",
  }),
  issue(3, { title: "Fix login", rank: null, tags: [], dueDate: "2026-11-20", updatedAt: "2026-11-04T00:00:00Z" }),
  issue(4, { title: "Write docs", rank: "b", priority: "urgent", tags: ["docs"], dueDate: "2026-11-20" }),
  issue(5, { title: "Released", status: "done", rank: "a" }),
]

describe("board model", () => {
  it("puts issues in their columns in manual order: by rank as code units, unranked first, ties by ID", () => {
    expect(ids({})).toEqual([[3, 2, 1, 4], [], [], [], [5]])
    expect(
      [issue(1, { rank: "a" }), issue(2, { rank: "B" }), issue(3, { rank: "a" })]
        .sort(compareManual)
        .map((entry) => entry.id),
    ).toEqual([2, 1, 3])
  })

  it("finds by a part of the title, whatever the letter case, or by the ID with or without #", () => {
    expect(ids({ quickFind: "DATA" })[0]).toEqual([2, 1])
    expect(ids({ quickFind: " #3 " })[0]).toEqual([3])
    expect(ids({ quickFind: "4" })[0]).toEqual([4])
    expect(ids({ quickFind: "nothing like it" })[0]).toEqual([])
    expect(matchesQuickFind(issue(42, { title: "Room 7" }), "7")).toBe(true)
    expect(matchesQuickFind(issue(42), "#7")).toBe(false)
  })

  it("filters with OR inside a field and AND between fields, with a value for 'none'", () => {
    expect(ids({ priorities: ["high", "low"] })[0]).toEqual([2, 1])
    expect(ids({ priorities: [NO_VALUE] })[0]).toEqual([3])
    expect(ids({ tags: ["ui", "docs"] })[0]).toEqual([2, 4])
    expect(ids({ tags: [NO_VALUE] })).toEqual([[3], [], [], [], [5]])
    expect(ids({ priorities: ["high", "urgent"], tags: ["backend"] })[0]).toEqual([1])
    expect(ids({ priorities: ["low"], quickFind: "export" })[0]).toEqual([])
  })

  it("ignores a filter for a field that is switched off", () => {
    const off: WorkspaceConfig = {
      ...config,
      fields: { ...config.fields, priority: { mode: "off", visibility: "details_only" } },
    }
    expect(matchesFilters(SAMPLE[2] as never, { ...plain, priorities: ["high"] }, off)).toBe(true)
    expect(ids({ priorities: ["high"] }, SAMPLE, off)[0]).toEqual([3, 2, 1, 4])
  })

  it("sorts by priority, due date, or last update, with issues without a value last and ties in manual order", () => {
    expect(ids({ sort: { key: "priority", reversed: false } })[0]).toEqual([4, 1, 2, 3])
    expect(ids({ sort: { key: "priority", reversed: true } })[0]).toEqual([2, 1, 4, 3])
    expect(ids({ sort: { key: "due", reversed: false } })[0]).toEqual([3, 4, 1, 2])
    expect(ids({ sort: { key: "due", reversed: true } })[0]).toEqual([1, 3, 4, 2])
    expect(ids({ sort: { key: "updated", reversed: false } })[0]).toEqual([2, 3, 1, 4])
    expect(ids({ sort: { key: "updated", reversed: true } })[0]).toEqual([4, 1, 3, 2])
  })

  it("knows when the board is not in its plain manual order", () => {
    expect(isArranged(plain)).toBe(false)
    expect(isArranged({ ...plain, quickFind: "  " })).toBe(false)
    for (const view of [
      { quickFind: "x" },
      { priorities: ["high"] },
      { tags: [NO_VALUE] },
      { sort: { key: "due", reversed: false } },
    ] satisfies Partial<BoardView>[]) {
      expect(isArranged({ ...plain, ...view })).toBe(true)
    }
  })

  it("lists the tags in use once, sorted without regard to case", () => {
    expect(knownTags(SAMPLE)).toEqual(["backend", "docs", "ui"])
    expect(knownTags([issue(1, { tags: ["b", "A", "a"] })])).toEqual(["A", "a", "b"])
  })

  it("calls an issue overdue when its date has passed and its status is not a completed one", () => {
    const due = issue(1, { dueDate: "2026-11-20" })
    expect(isOverdue(due, config, "2026-11-21")).toBe(true)
    expect(isOverdue(due, config, "2026-11-20")).toBe(false)
    expect(isOverdue({ ...due, status: "done" }, config, "2026-11-21")).toBe(false)
    expect(isOverdue(issue(2), config, "2026-11-21")).toBe(false)
    // Local date, not UTC: late in the evening west of Greenwich it is still the same day.
    expect(localToday(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05")
  })

  it("names the neighbors of a place in a column and the fields a card shows", () => {
    expect(neighborsAt([1, 2, 3], 0)).toEqual({ previousId: null, nextId: 1 })
    expect(neighborsAt([1, 2, 3], 2)).toEqual({ previousId: 2, nextId: 3 })
    expect(neighborsAt([1, 2, 3], 3)).toEqual({ previousId: 3, nextId: null })
    expect(neighborsAt([], 0)).toEqual({ previousId: null, nextId: null })
    expect(showsOnCard(config, "priority")).toBe(true)
    expect(showsOnCard(config, "due_date")).toBe(false)
  })

  it("keeps the list of a column that holds the same issues in the same order, and takes the new one otherwise", () => {
    const before = boardColumns(SAMPLE, config, plain)
    const lists = (columns: readonly { issues: unknown }[]) => columns.map((column) => column.issues)

    // The same issues, sorted into columns anew: every column gets the list it had.
    const again = keepUnchangedLists(before, boardColumns(SAMPLE, config, plain))
    expect(lists(again)).toHaveLength(config.statuses.options.length)
    again.forEach((column, position) => {
      expect(column.issues).toBe(before[position]?.issues)
      expect(column.status).toBe(config.statuses.options[position])
    })

    // One issue goes from the first column that has any to the last column: those two change, the others do not.
    const from = before.findIndex((column) => column.issues.length > 0)
    const to = before.length - 1
    const moved = before[from]?.issues[0]
    expect(moved).toBeDefined()
    expect(from).not.toBe(to)
    const next = before.map((column, position) => ({
      status: column.status,
      issues:
        position === from
          ? column.issues.filter((entry) => entry !== moved)
          : position === to
            ? [...column.issues, ...(moved === undefined ? [] : [moved])]
            : [...column.issues],
    }))
    const kept = keepUnchangedLists(before, next)
    kept.forEach((column, position) => {
      if (position === from || position === to) {
        expect(column.issues).toBe(next[position]?.issues)
      } else {
        expect(column.issues).toBe(before[position]?.issues)
      }
    })
    expect(kept.map((column) => column.issues.map((entry) => entry.id))).toEqual(
      next.map((column) => column.issues.map((entry) => entry.id)),
    )
  })

  it("takes the new list when the order changed, when an issue was read anew, and when there was no list before", () => {
    const first = issue(1)
    const second = issue(2)
    const status = config.statuses.options[0]
    if (status === undefined) {
      throw new Error("The default configuration has no status.")
    }
    const before = [{ status, issues: [first, second] }]
    const reordered = [{ status, issues: [second, first] }]
    const reread = [{ status, issues: [first, { ...second }] }]
    const shorter = [{ status, issues: [first] }]
    const longer = [{ status, issues: [first, second, issue(3)] }]
    for (const next of [reordered, reread, shorter, longer]) {
      expect(keepUnchangedLists(before, next)[0]?.issues).toBe(next[0]?.issues)
    }
    expect(keepUnchangedLists([], before)[0]?.issues).toBe(before[0]?.issues)
    // An empty column stays the empty column it was.
    const empty = [{ status, issues: [] }]
    expect(keepUnchangedLists(empty, [{ status, issues: [] }])[0]?.issues).toBe(empty[0]?.issues)
  })
})
