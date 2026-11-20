import { describe, expect, it } from "vitest"
import { defaultWorkspaceConfig, validateWorkspaceConfig, type WorkspaceConfig } from "./workspace"

function change(edit: (config: WorkspaceConfig) => void): unknown {
  const config = structuredClone(defaultWorkspaceConfig("Project Alpha"))
  edit(config)
  return config
}

function messages(value: unknown): string[] {
  const result = validateWorkspaceConfig(value)
  return result.ok ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`)
}

describe("workspace configuration (spec 7.1, 7.2)", () => {
  it("starts a workspace with the documented defaults, which are valid", () => {
    const config = defaultWorkspaceConfig("Project Alpha")
    expect(validateWorkspaceConfig(config)).toEqual({ ok: true, config })
    expect(config.statuses.options.map((option) => `${option.id}:${option.category}`)).toEqual([
      "backlog:active",
      "todo:active",
      "in-progress:active",
      "in-review:active",
      "done:completed",
    ])
    expect(config.priorities.options.map((option) => option.id)).toEqual(["low", "medium", "high", "urgent"])
    expect(config.archiving.automatic).toEqual({ enabled: true, after_days: 30 })
  })

  it("drops keys it does not know from the value it returns", () => {
    const result = validateWorkspaceConfig({ ...defaultWorkspaceConfig("x"), plugin: { a: 1 } })
    expect(result.ok && "plugin" in result.config).toBe(false)
  })

  it.each([
    ["schema_version", (c: WorkspaceConfig) => Object.assign(c, { schema_version: 2 })],
    [
      "workspace.name",
      (c: WorkspaceConfig) => {
        c.workspace.name = " "
      },
    ],
    [
      "workspace.name",
      (c: WorkspaceConfig) => {
        c.workspace.name = "x".repeat(101)
      },
    ],
    [
      "statuses.options.0.name",
      (c: WorkspaceConfig) => {
        ;(c.statuses.options[0] as { name: string }).name = "two\nlines"
      },
    ],
    [
      "statuses.options.0.color",
      (c: WorkspaceConfig) => {
        ;(c.statuses.options[0] as { color: string }).color = "#12345"
      },
    ],
    [
      "statuses.options.0.category",
      (c: WorkspaceConfig) => Object.assign(c.statuses.options[0] as object, { category: "paused" }),
    ],
    [
      "statuses.options",
      (c: WorkspaceConfig) => {
        c.statuses.options = []
      },
    ],
    ["fields.tags.visibility", (c: WorkspaceConfig) => Object.assign(c.fields.tags, { visibility: "card_only" })],
    [
      "archiving.automatic.after_days",
      (c: WorkspaceConfig) => {
        c.archiving.automatic.after_days = 3651
      },
    ],
    [
      "archiving.automatic.after_days",
      (c: WorkspaceConfig) => {
        c.archiving.automatic.after_days = 1.5
      },
    ],
    ["archiving.automatic.enabled", (c: WorkspaceConfig) => Object.assign(c.archiving.automatic, { enabled: "yes" })],
    [
      "configuration_history.max_revisions",
      (c: WorkspaceConfig) => {
        c.configuration_history.max_revisions = 0
      },
    ],
    [
      "priorities.options.1.id",
      (c: WorkspaceConfig) => {
        ;(c.priorities.options[1] as { id: string }).id = "Not An Id"
      },
    ],
  ])("reports a broken rule at %s", (path, edit) => {
    const result = validateWorkspaceConfig(change(edit))
    expect(result.ok ? [] : result.issues.map((issue) => issue.path)).toContain(path)
  })

  it("checks the rules that span several values", () => {
    expect(
      messages(
        change((c) => {
          c.statuses.default = "done"
        }),
      ),
    ).toEqual(["statuses.default: The default status must be in the active category."])
    expect(
      messages(
        change((c) => {
          c.statuses.default = "gone"
        }),
      ),
    ).toEqual(['statuses.default: The default status "gone" does not exist.'])
    expect(
      messages(
        change((c) => {
          c.priorities.default = "gone"
        }),
      ),
    ).toEqual(['priorities.default: The default priority "gone" does not exist.'])
    expect(
      messages(
        change((c) => {
          c.priorities.options.push({ id: "low", name: "Again", color: "#000000" })
        }),
      ),
    ).toEqual(['priorities.options: The priority ID "low" is used more than once.'])
    expect(
      messages(
        change((c) => {
          c.statuses.options.push({ id: "todo", name: "Again", category: "active", color: "#000000" })
        }),
      ),
    ).toEqual(['statuses.options: The status ID "todo" is used more than once.'])
    expect(
      messages(
        change((c) => {
          c.priorities.options = []
        }),
      ),
    ).toEqual([])
    expect(
      messages(
        change((c) => {
          c.configuration_history.max_revisions = null
        }),
      ),
    ).toEqual([])
  })

  it("rejects values that are not a configuration at all", () => {
    for (const value of [null, undefined, "text", [], {}]) {
      expect(validateWorkspaceConfig(value).ok).toBe(false)
    }
  })
})
