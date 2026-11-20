import { defaultWorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { bytes } from "../test-support/bytes"
import { readConfig, renderDefaultConfig } from "./config"

function read(text: string) {
  return readConfig(bytes(text))
}

describe("workspace configuration", () => {
  it("writes the default configuration in the layout of spec 7.1, and reads it back", () => {
    const text = renderDefaultConfig('Project "Alpha"')
    expect(text).toContain('workspace:\n  name: "Project \\"Alpha\\""\n')
    expect(text).toContain('    - { id: in-progress, name: In Progress, category: active, color: "#D6A13C" }\n')
    expect(text).toContain("priorities:\n  default: null\n")
    expect(text.endsWith("configuration_history:\n  max_revisions: 30\n")).toBe(true)
    const result = read(text)
    expect(result).toMatchObject({ kind: "valid", config: defaultWorkspaceConfig('Project "Alpha"') })
    expect(result.kind === "valid" && result.hash).toMatch(/^sha256:/)
  })

  it("drops unknown keys from the value it returns", () => {
    const text = renderDefaultConfig("x").replace("workspace:\n", "plugin: { a: 1 }\nworkspace:\n  motto: hello\n")
    const result = read(text)
    expect(result.kind === "valid" && "plugin" in result.config).toBe(false)
    expect(result.kind === "valid" && result.config.workspace).toEqual({ name: "x" })
  })

  it("scenario H: recognizes a newer schema before judging anything else", () => {
    expect(read("schema_version: 2\nsomething: the app does not know\n")).toEqual({ kind: "newer", version: 2 })
    expect(read(renderDefaultConfig("x").replace("schema_version: 1", "schema_version: 7"))).toEqual({
      kind: "newer",
      version: 7,
    })
  })

  it.each([
    ["schema_version: 0", "schema_version"],
    ['schema_version: "1"', "schema_version"],
    ["schema_version: 1.5", "schema_version"],
  ])("rejects %s", (replacement, path) => {
    const result = read(renderDefaultConfig("x").replace("schema_version: 1", replacement))
    expect(result.kind === "invalid" && result.issues.map((issue) => issue.path)).toEqual([path])
  })

  it("reports every rule of spec 7.2 that is broken, with its place in the file", () => {
    const text = renderDefaultConfig("x")
      .replace("default: backlog", "default: done")
      .replace("id: todo,", "id: backlog,")
      .replace("id: low,", "id: Low_1,")
      .replace('color: "#5086D8"', 'color: "blue"')
      .replace("mode: optional", "mode: sometimes")
      .replace("after_days: 30", "after_days: 0")
      .replace("max_revisions: 30", "max_revisions: 0")
      .replace("name: In Review", `name: ${"n".repeat(41)}`)
    const result = read(text)
    expect(result.kind === "invalid" && result.issues.map((issue) => issue.path).sort()).toEqual([
      "archiving.automatic.after_days",
      "configuration_history.max_revisions",
      "fields.priority.mode",
      "priorities.options.0.id",
      "priorities.options.1.color",
      "statuses.options.3.name",
    ])
    const second = read(
      renderDefaultConfig("x").replace("default: backlog", "default: done").replace("id: todo,", "id: backlog,"),
    )
    expect(second.kind === "invalid" && second.issues).toEqual([
      { path: "statuses.options", message: 'The status ID "backlog" is used more than once.' },
      { path: "statuses.default", message: "The default status must be in the active category." },
    ])
  })

  it("requires an active status, an existing default status, and an existing default priority", () => {
    const allCompleted = read(renderDefaultConfig("x").replaceAll("category: active", "category: completed"))
    expect(allCompleted.kind === "invalid" && allCompleted.issues.map((issue) => issue.message)).toEqual([
      "At least one status must be in the active category.",
      "The default status must be in the active category.",
    ])
    const missing = read(
      renderDefaultConfig("x").replace("default: backlog", "default: nowhere").replace("default: null", "default: top"),
    )
    expect(missing.kind === "invalid" && missing.issues.map((issue) => issue.message)).toEqual([
      'The default status "nowhere" does not exist.',
      'The default priority "top" does not exist.',
    ])
    expect(read(renderDefaultConfig("x").replace("default: null", "default: high")).kind).toBe("valid")
    expect(read(renderDefaultConfig("x").replace("max_revisions: 30", "max_revisions: null")).kind).toBe("valid")
  })

  it("reports text that is not YAML, not UTF-8, or not a configuration at all", () => {
    expect(read("statuses: [unclosed\n")).toMatchObject({ kind: "invalid", issues: [{ path: "" }] })
    expect(read("a: *missing\n")).toMatchObject({ kind: "invalid", issues: [{ path: "" }] })
    // Aliases that multiply are a way to exhaust memory; the YAML library refuses to expand them.
    const bomb = [
      "a: &a [x, x, x, x, x, x, x, x, x, x, x]",
      "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a, *a]",
      "c: [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b, *b]",
    ]
    expect(read(`${bomb.join("\n")}\n`)).toMatchObject({ kind: "invalid", issues: [{ path: "" }] })
    expect(readConfig(new Uint8Array([0xff, 0xfe]))).toEqual({
      kind: "invalid",
      issues: [{ path: "", message: "The file is not valid UTF-8 text." }],
    })
    expect(read("").kind).toBe("invalid")
    expect(read("- a list\n").kind).toBe("invalid")
    const yaml = read("a: 1\n  b: 2\n")
    expect(yaml.kind === "invalid" && yaml.issues[0]?.message).toMatch(/^Not valid YAML on line \d+: .+\.$/)
  })
})
