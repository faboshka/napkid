import { describe, expect, it } from "vitest"
import { failureOf } from "../test-support/failures.ts"
import { NO_MAPPING, parseMapping } from "./mapping-file.ts"

describe("the mapping file (spec 11)", () => {
  it("reads what the specification shows", () => {
    const text = [
      "fields:",
      '  status: "Status"',
      '  priority: "Priority"',
      '  due_date: "Target date"',
      "",
      "statuses:",
      '  default: "Backlog"',
      "  completed:",
      '    - "Done"',
      '    - "Cancelled"',
      "",
      "priorities:",
      "  order:",
      '    - "P3"',
      '    - "P2"',
      '    - "P1"',
      '    - "P0"',
      "",
    ].join("\n")
    expect(parseMapping(text)).toEqual({
      fields: { status: "Status", priority: "Priority", dueDate: "Target date" },
      statuses: { default: "Backlog", completed: ["Done", "Cancelled"] },
      priorities: { order: ["P3", "P2", "P1", "P0"] },
    })
  })

  it("leaves to discovery what a file does not say, and a file may say nothing", () => {
    expect(parseMapping("statuses:\n  completed: [ Shipped ]\n")).toEqual({
      fields: {},
      statuses: { completed: ["Shipped"] },
      priorities: {},
    })
    for (const text of ["", "# nothing yet\n", "fields: {}\n"]) {
      expect(parseMapping(text), JSON.stringify(text)).toEqual(NO_MAPPING)
    }
    expect(parseMapping('fields:\n  status: "  Stage  "\n').fields).toEqual({ status: "Stage" })
  })

  it("refuses a key it does not know, at every level, and says which", () => {
    const cases: [string, string][] = [
      ["feilds:\n  status: Status\n", 'The mapping file is not valid. Unknown: feilds. Unrecognized key: "feilds"'],
      [
        "fields:\n  state: Status\n",
        'The mapping file is not valid. fields: Unknown: state. Unrecognized key: "state"',
      ],
      [
        "statuses:\n  done: [Done]\n",
        'The mapping file is not valid. statuses: Unknown: done. Unrecognized key: "done"',
      ],
      [
        "priorities:\n  lowest: P3\n",
        'The mapping file is not valid. priorities: Unknown: lowest. Unrecognized key: "lowest"',
      ],
    ]
    for (const [text, message] of cases) {
      const failure = failureOf(() => parseMapping(text))
      expect(failure.code).toBe("MAPPING_INVALID")
      expect(failure.message).toBe(message)
    }
  })

  it("refuses a value of the wrong kind, an empty name, and a name that is listed twice", () => {
    const cases: [string, RegExp][] = [
      ["fields:\n  status: 3\n", /^The mapping file is not valid\. fields\.status: /],
      ["fields:\n  status: [Status]\n", /fields\.status: /],
      ['fields:\n  priority: "  "\n', /fields\.priority: A name is needed here\.$/],
      ["statuses:\n  completed: Done\n", /statuses\.completed: /],
      ["statuses:\n  completed: [Done, Done]\n", /statuses\.completed: A name is listed more than once\.$/],
      ["priorities:\n  order: [P1, P0, P1]\n", /priorities\.order: A name is listed more than once\.$/],
      ["- a list\n", /^The mapping file is not valid\. /],
      ["just text\n", /^The mapping file is not valid\. /],
    ]
    for (const [text, message] of cases) {
      const failure = failureOf(() => parseMapping(text))
      expect(failure.code, text).toBe("MAPPING_INVALID")
      expect(failure.message, text).toMatch(message)
    }
  })

  it("refuses what is not YAML, with the line, and a key that comes twice", () => {
    expect(failureOf(() => parseMapping('fields:\n  status: "open\n')).message).toMatch(
      /^The mapping file is not valid\. It is not valid YAML on line \d+: /,
    )
    expect(failureOf(() => parseMapping("fields: {}\nfields: {}\n")).message).toMatch(
      /It is not valid YAML on line 2: /,
    )
    expect(failureOf(() => parseMapping("fields:\n  status: *missing\n")).message).toMatch(/It is not valid YAML/)
  })
})
