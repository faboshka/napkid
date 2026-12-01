import { defaultWorkspaceConfig, validateWorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import type { ExtractedField } from "../github/types.ts"
import { failureOf } from "../test-support/failures.ts"
import { mapConfiguration } from "./configuration.ts"
import type { FieldMapping } from "./fields.ts"
import { type Mapping, NO_MAPPING } from "./mapping-file.ts"
import { OPTION_COLORS, oneLine, optionIds, tagOf } from "./names.ts"

function select(name: string, options: (string | [string, string])[]): ExtractedField {
  return {
    id: `F_${name}`,
    name,
    dataType: "SINGLE_SELECT",
    options: options.map((option, index) => {
      const [label, color] = typeof option === "string" ? [option, "GRAY"] : option
      return { id: `${name}_${index + 1}`, name: label, color }
    }),
  }
}
const DUE: ExtractedField = { id: "F_due", name: "Due date", dataType: "DATE", options: null }

function fields(more: Partial<FieldMapping>): FieldMapping {
  return { status: null, priority: null, dueDate: null, notes: [], unmapped: [], ...more }
}

const BOARD = select("Status", [
  ["Backlog", "GRAY"],
  ["In progress", "YELLOW"],
  ["In review", "PURPLE"],
  ["Done", "GREEN"],
])

describe("the configuration of the new workspace (spec 12, 13)", () => {
  it("MIG-A: makes the options of the status and priority fields the statuses and priorities, in napkid's form", () => {
    const priority = select("Priority", [
      ["P0", "RED"],
      ["P1", "ORANGE"],
      ["P2", "BLUE"],
    ])
    const made = mapConfiguration("Project Alpha", fields({ status: BOARD, priority, dueDate: DUE }), NO_MAPPING)
    expect(made.config).toEqual({
      schema_version: 1,
      workspace: { name: "Project Alpha" },
      fields: {
        priority: { mode: "optional", visibility: "card_and_details" },
        due_date: { mode: "optional", visibility: "details_only" },
        tags: { mode: "optional", visibility: "card_and_details" },
      },
      statuses: {
        default: "backlog",
        options: [
          { id: "backlog", name: "Backlog", category: "active", color: "#8893A4" },
          { id: "in-progress", name: "In progress", category: "active", color: "#D6A13C" },
          { id: "in-review", name: "In review", category: "active", color: "#8B78C8" },
          { id: "done", name: "Done", category: "completed", color: "#399C75" },
        ],
      },
      priorities: {
        default: null,
        // From the lowest to the highest: P0 is the most urgent.
        options: [
          { id: "p2", name: "P2", color: "#5086D8" },
          { id: "p1", name: "P1", color: "#D9824A" },
          { id: "p0", name: "P0", color: "#D35D5D" },
        ],
      },
      archiving: { automatic: { enabled: false, after_days: 30 } },
      configuration_history: { max_revisions: 30 },
    })
    expect(validateWorkspaceConfig(made.config).ok).toBe(true)
    expect(made.statuses.map((status) => [status.githubId, status.id])).toEqual([
      ["Status_1", "backlog"],
      ["Status_2", "in-progress"],
      ["Status_3", "in-review"],
      ["Status_4", "done"],
    ])
    expect(made.priorities.map((option) => option.githubId)).toEqual(["Priority_3", "Priority_2", "Priority_1"])
    expect(made.priorityOrder).toBe("recognized")
    expect(made.changes).toEqual([])
  })

  it("MIG-I: switches automatic archiving off, whatever else is mapped (spec 19.3)", () => {
    for (const given of [fields({}), fields({ status: BOARD })]) {
      expect(mapConfiguration("P", given, NO_MAPPING).config.archiving.automatic.enabled).toBe(false)
    }
    expect(defaultWorkspaceConfig("P").archiving.automatic.enabled).toBe(true)
  })

  it("gives a project without a status field napkid's own statuses, and switches off the fields it does not have (spec 12.5, 13.4, 14.1)", () => {
    const made = mapConfiguration("P", fields({}), NO_MAPPING)
    const base = defaultWorkspaceConfig("P")
    expect(made.config.statuses).toEqual(base.statuses)
    expect(made.config.priorities).toEqual(base.priorities)
    expect(made.config.fields.priority.mode).toBe("off")
    expect(made.config.fields.due_date.mode).toBe("off")
    expect(made.config.fields.tags.mode).toBe("optional")
    expect(made).toMatchObject({ statuses: [], priorities: [], priorityOrder: null })
  })

  it("knows the usual names of finished work and no others (spec 12.2)", () => {
    const names = ["Todo", "DONE", "Completed", "✅ Complete", "Closed", "Shipped", "Cancelled", "Done-ish", "Not done"]
    const made = mapConfiguration("P", fields({ status: select("Status", names) }), NO_MAPPING)
    expect(
      made.statuses.filter((status) => status.category === "completed").map((status) => status.githubName),
    ).toEqual(["DONE", "Completed", "✅ Complete", "Closed"])
  })

  it("takes the completed statuses from the mapping file, and then only those (spec 12.2)", () => {
    const status = select("Status", ["Up next", "Shipped", "Done", "Paused"])
    const mapping: Mapping = { ...NO_MAPPING, statuses: { completed: ["Shipped", "paused"] } }
    const made = mapConfiguration("P", fields({ status }), mapping)
    expect(made.statuses.map((one) => one.category)).toEqual(["active", "completed", "active", "completed"])
  })

  it("starts new work in a status with a usual name, else in the first active one, else where the file says (spec 12.3)", () => {
    const standard = (names: string[], mapping: Mapping = NO_MAPPING) =>
      mapConfiguration("P", fields({ status: select("Status", names) }), mapping).config.statuses.default
    expect(standard(["Icebox", "To do", "Done"])).toBe("to-do")
    expect(standard(["Done", "Doing", "Todo", "Backlog"])).toBe("todo")
    expect(standard(["Done", "Exploring", "Building"])).toBe("exploring")
    expect(standard(["Icebox", "To do", "Done"], { ...NO_MAPPING, statuses: { default: "Icebox" } })).toBe("icebox")
    // A usual name that the file counts as completed is not the default.
    expect(standard(["Backlog", "Next"], { ...NO_MAPPING, statuses: { completed: ["Backlog"] } })).toBe("next")
  })

  it("orders priorities by the usual words, by P and a number, by the file, or as GitHub has them (spec 13.2)", () => {
    const order = (names: string[], mapping: Mapping = NO_MAPPING) => {
      const made = mapConfiguration("P", fields({ priority: select("Priority", names) }), mapping)
      return [made.priorities.map((option) => option.githubName).join(" < "), made.priorityOrder]
    }
    expect(order(["Urgent", "High", "Medium", "Low"])).toEqual(["Low < Medium < High < Urgent", "recognized"])
    expect(order(["🔥 High", "low"])).toEqual(["low < 🔥 High", "recognized"])
    expect(order(["P1", "P10", "P0", "P2"])).toEqual(["P10 < P2 < P1 < P0", "recognized"])
    expect(order(["Now", "Next", "Later"])).toEqual(["Now < Next < Later", "as on GitHub"])
    // One name that is not of the system, and the system is not assumed.
    expect(order(["High", "Low", "Whenever"])).toEqual(["High < Low < Whenever", "as on GitHub"])
    expect(order(["P0", "P1", "Low"])).toEqual(["P0 < P1 < Low", "as on GitHub"])
    expect(order(["High", "HIGH"])).toEqual(["High < HIGH", "as on GitHub"])
    const file: Mapping = { ...NO_MAPPING, priorities: { order: ["Later", "next", "Now"] } }
    expect(order(["Now", "Next", "Later"], file)).toEqual(["Later < Next < Now", "mapping file"])
  })

  it("makes IDs that napkid accepts: from the name, numbered when nothing is left, told apart when they collide (spec 12.1)", () => {
    expect(
      optionIds(
        ["In Progress", "  Größe: XL!  ", "🚀", "", "in progress", "In-Progress", "---", "Café au lait"],
        "status",
      ),
    ).toEqual([
      "in-progress",
      "gro-e-xl",
      "status-3",
      "status-4",
      "in-progress-2",
      "in-progress-3",
      "status-7",
      "cafe-au-lait",
    ])
    const long = "A status with a name that is much longer than an ID may be"
    const [first, second] = optionIds([long, long], "priority")
    expect(first).toBe("a-status-with-a-name-that-is-muc")
    expect(second).toBe("a-status-with-a-name-that-is-m-2")
    for (const id of optionIds(["x".repeat(40), "x".repeat(40), "-a-", "a"], "status")) {
      expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,31}$/)
    }
  })

  it("shortens a name that is too long, keeps a line a line, and says what it changed (spec 12.1, 26.3)", () => {
    const long = "Companies Scale With Intelligence + Trust"
    const status = select("Status", [long, "Two\nlines", ["Odd", "TEAL"], "  "])
    const made = mapConfiguration(`  ${"T".repeat(120)}\n`, fields({ status }), NO_MAPPING)
    expect(made.config.workspace.name).toBe("T".repeat(100))
    expect(made.config.statuses.options.map((option) => option.name)).toEqual([
      "Companies Scale With Intelligence + Trus",
      "Two lines",
      "Odd",
      "Status 4",
    ])
    expect(made.config.statuses.options[2]?.color).toBe("#8893A4")
    expect(made.changes).toEqual([
      { what: "workspace name", from: `  ${"T".repeat(120)}\n`, to: "T".repeat(100) },
      { what: "status name", from: long, to: "Companies Scale With Intelligence + Trus" },
      { what: "status name", from: "Two\nlines", to: "Two lines" },
      { what: "color", from: "TEAL", to: "#8893A4" },
      { what: "status name", from: "  ", to: "Status 4" },
    ])
    expect(validateWorkspaceConfig(made.config).ok).toBe(true)
    expect(mapConfiguration(" \n ", fields({}), NO_MAPPING).config.workspace.name).toBe("GitHub project")
  })

  it("has a color for each of GitHub's eight names", () => {
    expect(Object.keys(OPTION_COLORS).sort()).toEqual(
      ["BLUE", "GRAY", "GREEN", "ORANGE", "PINK", "PURPLE", "RED", "YELLOW"].sort(),
    )
    for (const color of Object.values(OPTION_COLORS)) {
      expect(color).toMatch(/^#[0-9A-F]{6}$/)
    }
    expect(new Set(Object.values(OPTION_COLORS)).size).toBe(8)
  })
})

describe("the configuration: what cannot be settled without a mapping file, and what a file gets wrong", () => {
  it("needs a status that is not completed, and a status field with options", () => {
    const all = failureOf(() =>
      mapConfiguration("P", fields({ status: select("Status", ["Done", "Closed"]) }), NO_MAPPING),
    )
    expect(all.code).toBe("MAPPING_NEEDED")
    expect(all.message).toBe(
      'Every status of "Status" counts as completed, and a workspace needs one that is not. Say which statuses are completed in a mapping file, as statuses.completed.',
    )
    const none = failureOf(() => mapConfiguration("P", fields({ status: select("Status", []) }), NO_MAPPING))
    expect(none.code).toBe("MAPPING_NEEDED")
    expect(none.message).toContain('The status field "Status" has no options')
  })

  it("refuses a file that names an option the field does not have, a completed default, or an order that is not whole", () => {
    const priority = select("Priority", ["Now", "Next", "Later"])
    const given = fields({ status: BOARD, priority })
    const cases: [Mapping, string][] = [
      [
        { ...NO_MAPPING, statuses: { completed: ["Shipped"] } },
        'The mapping file names "Shipped" under statuses.completed, and the field "Status" has no such option.',
      ],
      [
        { ...NO_MAPPING, statuses: { default: "Triage" } },
        'The mapping file names "Triage" under statuses.default, and the field "Status" has no such option.',
      ],
      [
        { ...NO_MAPPING, statuses: { default: "Done" } },
        'The mapping file names "Done" as the default status, and that status is a completed one. The default must be a status that work starts in.',
      ],
      [
        { ...NO_MAPPING, priorities: { order: ["Later", "Now"] } },
        'priorities.order of the mapping file must list every option of "Priority" once; missing: "Next".',
      ],
      [
        { ...NO_MAPPING, priorities: { order: ["Later", "Now", "Next", "Soon"] } },
        'The mapping file names "Soon" under priorities.order, and the field "Priority" has no such option.',
      ],
      [
        { ...NO_MAPPING, priorities: { order: ["Now", "now", "Next", "Later"] } },
        'priorities.order of the mapping file must list every option of "Priority" once.',
      ],
    ]
    for (const [mapping, message] of cases) {
      const failure = failureOf(() => mapConfiguration("P", given, mapping))
      expect(failure.code).toBe("MAPPING_INVALID")
      expect(failure.message).toBe(message)
    }
    const twice = select("Status", ["Next", "NEXT", "Done"])
    expect(
      failureOf(() =>
        mapConfiguration("P", fields({ status: twice }), { ...NO_MAPPING, statuses: { default: "next" } }),
      ).message,
    ).toContain("has several options of that name")
  })

  it("refuses a file that speaks of statuses or priorities when the project has no such field", () => {
    for (const [mapping, word] of [
      [{ ...NO_MAPPING, statuses: { default: "Todo" } }, "statuses"],
      [{ ...NO_MAPPING, statuses: { completed: ["Done"] } }, "statuses"],
      [{ ...NO_MAPPING, priorities: { order: ["P1"] } }, "priorities"],
    ] as const) {
      const failure = failureOf(() => mapConfiguration("P", fields({}), mapping))
      expect(failure.code).toBe("MAPPING_INVALID")
      expect(failure.message).toContain(word)
    }
  })
})

describe("names as napkid takes them", () => {
  it("makes one line of a text, of at most so many characters, counted as napkid counts them", () => {
    expect(oneLine("  plain  ", 10)).toBe("plain")
    expect(oneLine("a\r\nb\tc\u0085d", 10)).toBe("a b c d")
    expect(oneLine("\n\n", 10)).toBe("")
    expect(oneLine("ab cd", 3)).toBe("ab")
    // Two code units, one character: an emoji is not cut in half.
    expect(oneLine("🚀🚀🚀", 2)).toBe("🚀🚀")
    expect(oneLine(`a${String.fromCharCode(0xd800)}b`, 10)).toBe(`a${String.fromCharCode(0xfffd)}b`)
  })

  it("makes a tag of a label with the smallest change (spec 14.2)", () => {
    expect(tagOf("area: api/v2 🚀")).toBe("area: api/v2 🚀")
    expect(tagOf("needs, comma")).toBe("needs comma")
    expect(tagOf(" two\nlines ")).toBe("two lines")
    expect(tagOf("x".repeat(60))).toBe("x".repeat(50))
    expect(tagOf(" , ")).toBe("")
  })
})
