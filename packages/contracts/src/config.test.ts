import { describe, expect, it } from "vitest"
import { configHistoryCalls, tagCalls, workspaceCalls } from "./calls"
import {
  BulkChangeResultSchema,
  BulkProgressEventSchema,
  ConfigRevisionInfoSchema,
  ConfigRevisionSchema,
  ConfigUsageSchema,
  MergeTagsRequestSchema,
  RenameTagRequestSchema,
  RestoreConfigRequestSchema,
  TagInfoSchema,
  UpdateConfigRequestSchema,
} from "./config"
import { RevisionEventSchema } from "./history"
import { IPC_CHANNELS, IPC_EVENTS } from "./ipc/channels"
import { defaultWorkspaceConfig } from "./workspace"

const HASH = `sha256:${"a".repeat(64)}`
const TIME = "2026-11-12T09:00:00Z"

const request = {
  config: defaultWorkspaceConfig("Alpha"),
  seen: HASH,
  statusReplacements: { todo: "backlog" },
  priorityReplacements: { high: null, low: "medium" },
  unsaved: [3],
}

const info = { revision: 2, timestamp: TIME, source: "external", damaged: false, current: true }

describe("configuration contracts (spec 7.6 to 7.8)", () => {
  it("names a change by the configuration, the version it was made from, and the replacements", () => {
    expect(UpdateConfigRequestSchema.parse(request)).toEqual(request)
    expect(UpdateConfigRequestSchema.safeParse({ ...request, seen: "latest" }).success).toBe(false)
    expect(UpdateConfigRequestSchema.safeParse({ ...request, seen: undefined }).success).toBe(false)
    expect(UpdateConfigRequestSchema.safeParse({ ...request, unsaved: [0] }).success).toBe(false)
    expect(UpdateConfigRequestSchema.safeParse({ ...request, statusReplacements: { todo: null } }).success).toBe(false)
    expect(UpdateConfigRequestSchema.safeParse({ ...request, path: "/home/someone" }).success).toBe(false)
  })

  it("accepts only a configuration that keeps every rule of spec 7.2", () => {
    const broken = structuredClone(request)
    broken.config.statuses.default = "nowhere"
    const result = UpdateConfigRequestSchema.safeParse(broken)
    expect(result.success).toBe(false)
    expect(!result.success && result.error.issues.map((issue) => issue.path.join("."))).toEqual([
      "config.statuses.default",
    ])
  })

  it("counts use on the board and in the archive, never in the trash", () => {
    const usage = { statuses: { todo: { active: 2, archived: 1 } }, priorities: {} }
    expect(ConfigUsageSchema.parse(usage)).toEqual(usage)
    expect(
      ConfigUsageSchema.safeParse({ ...usage, statuses: { todo: { active: 2, archived: 1, trashed: 1 } } }).success,
    ).toBe(false)
    expect(ConfigUsageSchema.safeParse({ ...usage, statuses: { todo: { active: -1, archived: 0 } } }).success).toBe(
      false,
    )
    expect(BulkChangeResultSchema.parse({ rewritten: 0 })).toEqual({ rewritten: 0 })
    expect(BulkChangeResultSchema.safeParse({ rewritten: 1.5 }).success).toBe(false)
  })

  it("describes a version of the configuration, also one whose metadata cannot be read", () => {
    expect(ConfigRevisionInfoSchema.parse(info)).toEqual(info)
    const damaged = { revision: 1, timestamp: null, source: null, damaged: true, current: false }
    expect(ConfigRevisionInfoSchema.parse(damaged)).toEqual(damaged)
    expect(ConfigRevisionInfoSchema.safeParse({ ...info, source: "migration" }).success).toBe(false)
    expect(ConfigRevisionInfoSchema.safeParse({ ...info, revision: 0 }).success).toBe(false)
    const full = { ...info, text: "schema_version: 1\n", config: defaultWorkspaceConfig("Alpha") }
    expect(ConfigRevisionSchema.parse(full)).toEqual(full)
    expect(ConfigRevisionSchema.parse({ ...full, config: null }).config).toBeNull()
    expect(ConfigRevisionSchema.safeParse(info).success).toBe(false)
  })

  it("restores a version from the version the user saw", () => {
    const restore = { revision: 1, seen: HASH, unsaved: [] }
    expect(RestoreConfigRequestSchema.parse(restore)).toEqual(restore)
    expect(RestoreConfigRequestSchema.safeParse({ revision: 1, unsaved: [] }).success).toBe(false)
    expect(configHistoryCalls.get.request.safeParse({ revision: 1.5 }).success).toBe(false)
  })

  it("names tags by their text", () => {
    expect(TagInfoSchema.parse({ tag: "a", active: 1, archived: 0 })).toEqual({ tag: "a", active: 1, archived: 0 })
    expect(RenameTagRequestSchema.safeParse({ from: "a", to: "b", unsaved: [] }).success).toBe(true)
    expect(RenameTagRequestSchema.safeParse({ from: "a", unsaved: [] }).success).toBe(false)
    expect(MergeTagsRequestSchema.safeParse({ from: ["a", "b"], into: "c", unsaved: [1] }).success).toBe(true)
    expect(MergeTagsRequestSchema.safeParse({ from: [], into: "c", unsaved: [] }).success).toBe(false)
  })

  it("reports progress as steps done of all steps", () => {
    expect(BulkProgressEventSchema.parse({ done: 3, total: 12 })).toEqual({ done: 3, total: 12 })
    expect(BulkProgressEventSchema.safeParse({ done: -1, total: 12 }).success).toBe(false)
  })

  it("has a channel for every operation, and one for the progress", () => {
    expect(workspaceCalls.getConfigUsage.channel).toBe(IPC_CHANNELS.workspaceGetConfigUsage)
    expect(workspaceCalls.updateConfig.channel).toBe(IPC_CHANNELS.workspaceUpdateConfig)
    expect(Object.values(configHistoryCalls).map((call) => call.channel)).toEqual([
      "configHistory:list",
      "configHistory:get",
      "configHistory:restore",
    ])
    expect(Object.values(tagCalls).map((call) => call.channel)).toEqual(["tags:list", "tags:rename", "tags:merge"])
    expect(IPC_EVENTS.workspaceBulkProgress).toBe("workspace:bulkProgress")
  })

  it("records the completion time as a field that a change of category changed (spec 7.7, 9.2)", () => {
    const event = { type: "field_changed", field: "completed_at", from: null, to: TIME }
    expect(RevisionEventSchema.parse(event)).toEqual(event)
    expect(RevisionEventSchema.safeParse({ ...event, field: "rank" }).success).toBe(false)
  })
})
