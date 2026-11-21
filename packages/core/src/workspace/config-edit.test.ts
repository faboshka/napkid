import type { WorkspaceConfig } from "@napkid/contracts"
import { parseDocument } from "yaml"
import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import { readConfig, renderDefaultConfig } from "./config"
import { editConfig } from "./config-edit"

const STANDARD = renderDefaultConfig("Project Alpha")

/** A file a person has worked on: comments, keys napkid does not know, three ways to write a mapping. */
const COMMENTED = `# Team board. Do not reformat.
schema_version: 1
plugin: { a: 1 }   # not napkid's

workspace:
  name: Project Alpha   # plain on purpose
  motto: hello

fields:
  priority: { mode: optional, visibility: card_and_details }
  due_date:
    mode: optional   # dates matter
    visibility: details_only
  tags:
    mode: optional
    visibility: card_and_details

statuses:
  default: backlog
  # The columns, left to right.
  options:
    - { id: backlog, name: Backlog, category: active, color: "#8893A4" }
    # Work in progress is limited.
    - { id: doing, name: Doing, category: active, color: "#D6A13C", wip: 3 }   # ask before raising

    - { id: done, name: Done, category: completed, color: "#399C75" }
  # after the columns

priorities:
  default:
  options:
  - id: low
    name: Low        # rarely used
    color: "#64748B"
  - id: high
    name: High
    color: "#D35D5D"
    icon: flame

archiving:
  automatic: { enabled: true, after_days: 30 }

configuration_history:
  max_revisions: 30
`

/** Everything on as few lines as YAML allows. */
const FLOW = `schema_version: 1
workspace: { name: x }
fields: { priority: { mode: optional, visibility: card_and_details }, due_date: { mode: optional, visibility: details_only }, tags: { mode: optional, visibility: card_and_details } }
statuses: { default: a, options: [ { id: a, name: A, category: active, color: "#000000", extra: 1 }, { id: b, name: B, category: completed, color: "#111111" } ] }
priorities: { default: null, options: [] }
archiving: { automatic: { enabled: true, after_days: 30 } }
configuration_history: { max_revisions: 30 }
`

function configOf(yaml: string): WorkspaceConfig {
  const result = readConfig(bytes(yaml))
  if (result.kind !== "valid") {
    throw new Error(`Not a valid configuration: ${JSON.stringify(result)}`)
  }
  return result.config
}

/** Changes what the text says and returns the new text. A refused edit fails the test. */
function edited(yaml: string, change: (config: WorkspaceConfig) => void): string {
  const next = structuredClone(configOf(yaml))
  change(next)
  const result = editConfig(bytes(yaml), next)
  if (!result.ok) {
    throw new Error(result.message)
  }
  const after = text(result.bytes)
  expect(configOf(after)).toEqual(next)
  return after
}

function comments(yaml: string): string[] {
  return [...yaml.matchAll(/(?:^|\s)(#(?![0-9A-Fa-f]{6}").*)$/gm)].flatMap((match) => match[1] ?? []).sort()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The keys of a file that napkid does not know, by the place they are in. */
function configKeys(yaml: string): { top: string[]; workspace: string[]; statuses: string[]; priorities: string[] } {
  const file: unknown = parseDocument(yaml).toJS()
  const at = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined)
  const keys = (value: unknown): string[] => (isRecord(value) ? Object.keys(value) : [])
  const known = [
    "schema_version",
    "workspace",
    "fields",
    "statuses",
    "priorities",
    "archiving",
    "configuration_history",
  ]
  const inOptions = (section: string): string[] => {
    const options = at(at(file, section), "options")
    return (Array.isArray(options) ? options : []).flatMap((option: unknown) =>
      keys(option).filter((key) => !["id", "name", "category", "color"].includes(key)),
    )
  }
  return {
    top: keys(file).filter((key) => !known.includes(key)),
    workspace: keys(at(file, "workspace")).filter((key) => key !== "name"),
    statuses: inOptions("statuses"),
    priorities: inOptions("priorities"),
  }
}

const move = <T>(list: T[], from: number, to: number): void => {
  list.splice(to, 0, ...list.splice(from, 1))
}

function byId<T extends { id: string }>(list: readonly T[], id: string): T {
  const found = list.find((option) => option.id === id)
  if (found === undefined) {
    throw new Error(`No option "${id}".`)
  }
  return found
}

const BOM = String.fromCharCode(0xfeff)
/** A name in a script that YAML has no plain form for here. */
const ARABIC = String.fromCodePoint(0x645, 0x624, 0x62c, 0x644)

describe("changing config.yaml in place", () => {
  it.each([
    ["the standard layout", STANDARD],
    ["a commented file", COMMENTED],
    ["a file on few lines", FLOW],
  ])("W1: returns the bytes it was given when nothing changes, for %s", (_name, yaml) => {
    const result = editConfig(bytes(yaml), configOf(yaml))
    expect(result).toEqual({ ok: true, bytes: bytes(yaml), changed: false })
  })

  it.each<[string, (config: WorkspaceConfig) => void, string, string]>([
    [
      "the name of the workspace",
      (config) => {
        config.workspace.name = 'Beta "2"'
      },
      'name: "Project Alpha"',
      'name: "Beta \\"2\\""',
    ],
    [
      "the mode of a field",
      (config) => {
        config.fields.priority.mode = "required"
      },
      "  priority:\n    mode: optional",
      "  priority:\n    mode: required",
    ],
    [
      "a field that is switched off, in quotes, because older YAML reads the bare word as false",
      (config) => {
        config.fields.due_date.mode = "off"
      },
      "  due_date:\n    mode: optional",
      '  due_date:\n    mode: "off"',
    ],
    [
      "the visibility of a field",
      (config) => {
        config.fields.due_date.visibility = "card_and_details"
      },
      "visibility: details_only",
      "visibility: card_and_details",
    ],
    [
      "the default status",
      (config) => {
        config.statuses.default = "todo"
      },
      "default: backlog",
      "default: todo",
    ],
    [
      "the default priority",
      (config) => {
        config.priorities.default = "high"
      },
      "default: null",
      "default: high",
    ],
    [
      "automatic archiving",
      (config) => {
        config.archiving.automatic.enabled = false
      },
      "enabled: true",
      "enabled: false",
    ],
    [
      "the days before archiving",
      (config) => {
        config.archiving.automatic.after_days = 7
      },
      "after_days: 30",
      "after_days: 7",
    ],
    [
      "the limit of the configuration history",
      (config) => {
        config.configuration_history.max_revisions = null
      },
      "max_revisions: 30",
      "max_revisions: null",
    ],
    [
      "the name of a status",
      (config) => {
        byId(config.statuses.options, "todo").name = "To do"
      },
      "name: Todo,",
      "name: To do,",
    ],
    [
      "a name that YAML would read as something else",
      (config) => {
        byId(config.statuses.options, "todo").name = "Won't fix: later"
      },
      "name: Todo,",
      'name: "Won\'t fix: later",',
    ],
    [
      "the color of a status",
      (config) => {
        byId(config.statuses.options, "backlog").color = "#ABCDEF"
      },
      '"#8893A4"',
      '"#ABCDEF"',
    ],
    [
      "the category of a status",
      (config) => {
        byId(config.statuses.options, "in-review").category = "completed"
      },
      "name: In Review, category: active",
      "name: In Review, category: completed",
    ],
    [
      "the name of a priority",
      (config) => {
        byId(config.priorities.options, "urgent").name = "Now"
      },
      "name: Urgent,",
      "name: Now,",
    ],
  ])("W2: changes %s and nothing else", (_name, change, before, after) => {
    expect(STANDARD.split(before)).toHaveLength(2)
    expect(edited(STANDARD, change)).toBe(STANDARD.replace(before, after))
  })

  it("adds an option as one line in the style of the list, where it belongs", () => {
    const review = '    - { id: in-review, name: In Review, category: active, color: "#8B78C8" }\n'
    const blocked = '    - { id: blocked, name: Blocked, category: active, color: "#D35D5D" }\n'
    const added = { id: "blocked", name: "Blocked", category: "active" as const, color: "#D35D5D" }

    expect(edited(STANDARD, (config) => config.statuses.options.splice(4, 0, added))).toBe(
      STANDARD.replace(review, review + blocked),
    )
    expect(edited(STANDARD, (config) => config.statuses.options.unshift(added))).toBe(
      STANDARD.replace("  options:\n    - { id: backlog", `  options:\n${blocked}    - { id: backlog`),
    )
    const last = edited(STANDARD, (config) =>
      config.priorities.options.push({ id: "top", name: "Top", color: "#000000" }),
    )
    expect(last).toBe(
      STANDARD.replace(
        '    - { id: urgent, name: Urgent, color: "#D35D5D" }\n',
        '    - { id: urgent, name: Urgent, color: "#D35D5D" }\n    - { id: top, name: Top, color: "#000000" }\n',
      ),
    )
  })

  it("removes the line of an option that is deleted, and moves lines when the order changes", () => {
    const todo = '    - { id: todo, name: Todo, category: active, color: "#64748B" }\n'
    const backlog = '    - { id: backlog, name: Backlog, category: active, color: "#8893A4" }\n'
    expect(edited(STANDARD, (config) => config.statuses.options.splice(1, 1))).toBe(STANDARD.replace(todo, ""))
    expect(edited(STANDARD, (config) => move(config.statuses.options, 0, 1))).toBe(
      STANDARD.replace(backlog + todo, todo + backlog),
    )
  })

  it("renames, reorders, adds, and deletes in one change", () => {
    const after = edited(STANDARD, (config) => {
      const { options } = config.statuses
      config.statuses.options = [
        { ...byId(options, "in-progress"), name: "Doing" },
        byId(options, "backlog"),
        { id: "shipped", name: "Shipped", category: "completed", color: "#123456" },
        byId(options, "done"),
        byId(options, "todo"),
      ]
    })
    expect(after).toContain(
      [
        "  options:",
        '    - { id: in-progress, name: Doing, category: active, color: "#D6A13C" }',
        '    - { id: backlog, name: Backlog, category: active, color: "#8893A4" }',
        '    - { id: shipped, name: Shipped, category: completed, color: "#123456" }',
        '    - { id: done, name: Done, category: completed, color: "#399C75" }',
        '    - { id: todo, name: Todo, category: active, color: "#64748B" }',
        "",
        "priorities:",
      ].join("\n"),
    )
  })

  it("writes an ID or a name in quotes when YAML would read the bare word as something else", () => {
    const after = edited(STANDARD, (config) => {
      config.statuses.options.push({ id: "123", name: "null", category: "active", color: "#000000" })
      config.statuses.options.push({ id: "no", name: ARABIC, category: "active", color: "#000000" })
    })
    expect(after).toContain('    - { id: "123", name: "null", category: active, color: "#000000" }\n')
    expect(after).toContain(`    - { id: "no", name: "${ARABIC}", category: active, color: "#000000" }\n`)
  })

  describe("INV-2: in a file a person has worked on", () => {
    const changes: [string, (config: WorkspaceConfig) => void, readonly string[]][] = [
      [
        "a rename of the workspace",
        (config) => {
          config.workspace.name = "Beta"
        },
        [],
      ],
      [
        "a field mode inside braces",
        (config) => {
          config.fields.priority.mode = "required"
        },
        [],
      ],
      [
        "a field mode on its own line",
        (config) => {
          config.fields.due_date.mode = "off"
        },
        [],
      ],
      [
        "a default that had no value",
        (config) => {
          config.priorities.default = "high"
        },
        [],
      ],
      [
        "a setting inside braces",
        (config) => {
          config.archiving.automatic.enabled = false
        },
        [],
      ],
      ["a new order of the statuses", (config) => move(config.statuses.options, 1, 0), []],
      [
        "a new status",
        (config) => void config.statuses.options.push({ id: "x", name: "X", category: "active", color: "#000000" }),
        [],
      ],
      [
        "a deleted status",
        (config) => void config.statuses.options.splice(1, 1),
        ["# Work in progress is limited.", "# ask before raising"],
      ],
      [
        "a renamed priority",
        (config) => {
          byId(config.priorities.options, "low").name = "Lowest"
        },
        [],
      ],
      ["a new order of the priorities", (config) => move(config.priorities.options, 1, 0), []],
      [
        "a new priority in the middle",
        (config) => void config.priorities.options.splice(1, 0, { id: "mid", name: "Mid", color: "#5086D8" }),
        [],
      ],
      ["a deleted priority", (config) => void config.priorities.options.splice(0, 1), ["# rarely used"]],
    ]

    it.each(changes)("keeps every comment and every unknown key through %s", (_name, change, lost) => {
      const after = edited(COMMENTED, change)
      expect(comments(after)).toEqual(comments(COMMENTED).filter((comment) => !lost.includes(comment)))
      const now = configKeys(after)
      expect(now.top).toEqual(configKeys(COMMENTED).top)
      expect(now.workspace).toEqual(["motto"])
      if (lost.length === 0) {
        expect(now.statuses).toEqual(["wip"])
        expect(now.priorities).toEqual(["icon"])
      }
    })

    it("changes a value in place and leaves the comment behind it where it is", () => {
      expect(
        edited(COMMENTED, (config) => {
          config.workspace.name = "Beta"
        }),
      ).toBe(COMMENTED.replace("name: Project Alpha   # plain on purpose", 'name: "Beta"   # plain on purpose'))
      expect(
        edited(COMMENTED, (config) => {
          byId(config.priorities.options, "low").name = "Lowest"
        }),
      ).toBe(COMMENTED.replace("name: Low        # rarely used", "name: Lowest        # rarely used"))
      expect(
        edited(COMMENTED, (config) => {
          config.priorities.default = "high"
        }),
      ).toBe(COMMENTED.replace("priorities:\n  default:\n", "priorities:\n  default: high\n"))
      expect(
        edited(COMMENTED, (config) => {
          config.fields.priority.mode = "required"
        }),
      ).toBe(COMMENTED.replace("priority: { mode: optional,", "priority: { mode: required,"))
    })

    it("moves an option with the comment above it and the comment behind it", () => {
      const after = edited(COMMENTED, (config) => move(config.statuses.options, 1, 0))
      expect(after).toContain(
        [
          "  # The columns, left to right.",
          "  options:",
          "    # Work in progress is limited.",
          '    - { id: doing, name: Doing, category: active, color: "#D6A13C", wip: 3 }   # ask before raising',
          '    - { id: backlog, name: Backlog, category: active, color: "#8893A4" }',
          "",
          '    - { id: done, name: Done, category: completed, color: "#399C75" }',
          "  # after the columns",
        ].join("\n"),
      )
    })

    it("writes a new option the way the others of its list are written", () => {
      const after = edited(COMMENTED, (config) =>
        config.priorities.options.splice(1, 0, { id: "mid", name: "Mid", color: "#5086D8" }),
      )
      expect(after).toContain(
        [
          "  - id: low",
          "    name: Low        # rarely used",
          '    color: "#64748B"',
          "  - id: mid",
          "    name: Mid",
          '    color: "#5086D8"',
          "  - id: high",
        ].join("\n"),
      )
    })

    it("takes a deleted option with the comments on it, and nothing else", () => {
      expect(edited(COMMENTED, (config) => void config.statuses.options.splice(1, 1))).toBe(
        COMMENTED.replace(
          '    # Work in progress is limited.\n    - { id: doing, name: Doing, category: active, color: "#D6A13C", wip: 3 }   # ask before raising\n',
          "",
        ),
      )
    })
  })

  it("keeps CRLF line endings and a byte-order mark, and writes new lines the same way", () => {
    const windows = `${BOM}${STANDARD.replaceAll("\n", "\r\n")}`
    const after = edited(windows, (config) => {
      config.workspace.name = "Beta"
      config.priorities.options.push({ id: "top", name: "Top", color: "#000000" })
    })
    expect(after.startsWith(BOM)).toBe(true)
    expect(after.replaceAll("\r\n", "")).not.toContain("\n")
    expect(after).toContain('    - { id: top, name: Top, color: "#000000" }\r\n')
    expect(after.replaceAll("\r\n", "\n").slice(1)).toBe(
      STANDARD.replace('"Project Alpha"', '"Beta"').replace(
        '    - { id: urgent, name: Urgent, color: "#D35D5D" }\n',
        '    - { id: urgent, name: Urgent, color: "#D35D5D" }\n    - { id: top, name: Top, color: "#000000" }\n',
      ),
    )
  })

  it("writes an emptied list as [] and a list that gets its first option as lines again", () => {
    const emptied = edited(STANDARD, (config) => {
      config.priorities.options = []
    })
    expect(emptied).toContain("priorities:\n  default: null\n  options: []\n\narchiving:")
    const filled = edited(emptied, (config) => {
      config.priorities.options = [
        { id: "low", name: "Low", color: "#64748B" },
        { id: "high", name: "High", color: "#D6A13C" },
      ]
    })
    expect(filled).toContain(
      'priorities:\n  default: null\n  options:\n    - { id: low, name: Low, color: "#64748B" }\n    - { id: high, name: High, color: "#D6A13C" }\n\narchiving:',
    )
  })

  it("changes lists that are written on one line, and keeps them on one line", () => {
    expect(
      edited(FLOW, (config) => {
        byId(config.statuses.options, "a").name = "First"
      }),
    ).toBe(FLOW.replace("name: A,", "name: First,"))
    const added = edited(FLOW, (config) => {
      config.statuses.options.push({ id: "c", name: "C", category: "active", color: "#222222" })
      config.priorities.options.push({ id: "low", name: "Low", color: "#64748B" })
    })
    expect(added).toContain(
      'options: [{ id: a, name: A, category: active, color: "#000000", extra: 1 }, { id: b, name: B, category: completed, color: "#111111" }, { id: c, name: C, category: active, color: "#222222" }] }',
    )
    expect(added).toContain('priorities: { default: null, options: [{ id: low, name: Low, color: "#64748B" }] }')
    const reordered = edited(FLOW, (config) => {
      config.statuses.options.reverse()
      config.statuses.default = "a"
    })
    expect(reordered).toContain(
      'options: [{ id: b, name: B, category: completed, color: "#111111" }, { id: a, name: A, category: active, color: "#000000", extra: 1 }] }',
    )
    const removed = edited(FLOW, (config) => void config.statuses.options.splice(1, 1))
    expect(removed).toContain('options: [{ id: a, name: A, category: active, color: "#000000", extra: 1 }] }')
  })

  it("ends the file with a line ending when it adds to the last line", () => {
    const cut = STANDARD.indexOf("archiving:")
    const open = STANDARD.slice(0, cut)
      .replace("priorities:", `${STANDARD.slice(cut)}\npriorities:`)
      .trimEnd()
    expect(open.endsWith('color: "#D35D5D" }')).toBe(true)
    const after = edited(
      open,
      (config) => void config.priorities.options.push({ id: "top", name: "Top", color: "#000000" }),
    )
    expect(
      after.endsWith(
        '    - { id: urgent, name: Urgent, color: "#D35D5D" }\n    - { id: top, name: Top, color: "#000000" }\n',
      ),
    ).toBe(true)
  })

  it("W3: refuses a change that would alter another value through an alias, and replaces an alias by its own value", () => {
    const shared = STANDARD.replace(
      'category: active, color: "#64748B"',
      'category: active, color: &grey "#64748B"',
    ).replace('name: Low, color: "#64748B"', "name: Low, color: *grey")
    expect(configOf(shared)).toEqual(configOf(STANDARD))
    const next = structuredClone(configOf(shared))
    byId(next.statuses.options, "todo").color = "#000000"
    const refused = editConfig(bytes(shared), next)
    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.message).toMatch(/cannot change .*config\.yaml.* by hand/i)

    expect(
      edited(shared, (config) => {
        byId(config.priorities.options, "low").color = "#000000"
      }),
    ).toBe(shared.replace("color: *grey", 'color: "#000000"'))
  })

  it("W3, INV-2: refuses a change that would alter a key napkid does not know through an alias", () => {
    // The label of a plugin follows the name of a status. Renaming the status would change the label too.
    // An alias comes after its anchor, so the label is at the end of the file.
    const linked = `${STANDARD.replace("name: Todo,", "name: &todo Todo,")}plugin:\n  label: *todo\n`
    expect(configOf(linked)).toEqual(configOf(STANDARD))
    const next = structuredClone(configOf(linked))
    byId(next.statuses.options, "todo").name = "To do"
    expect(editConfig(bytes(linked), next)).toMatchObject({ ok: false })
    // A change elsewhere leaves both where they are.
    expect(
      edited(linked, (config) => {
        byId(config.statuses.options, "done").name = "Finished"
      }),
    ).toBe(linked.replace("name: Done,", "name: Finished,"))
  })

  it("refuses a configuration that is not valid, and a file that is not one", () => {
    const next = structuredClone(configOf(STANDARD))
    next.statuses.default = "nowhere"
    expect(editConfig(bytes(STANDARD), next)).toMatchObject({ ok: false })
    expect(editConfig(bytes("statuses: [unclosed\n"), configOf(STANDARD))).toMatchObject({ ok: false })
    expect(editConfig(new Uint8Array([0xff, 0xfe]), configOf(STANDARD))).toMatchObject({ ok: false })
  })
})
