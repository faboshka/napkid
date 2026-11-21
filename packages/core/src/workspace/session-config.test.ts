import { EMPTY_REGION_HASH, type UpdateConfigRequest, type WorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { listRevisions, readHead } from "../history/revisions"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import type { FileSystem } from "../persistence/file-system"
import { bytes, text } from "../test-support/bytes"
import {
  expectError,
  expectOk,
  issueText,
  newWorkspace,
  readText,
  reopen,
  snapshot,
  type TestWorkspace,
  writeExternally,
} from "../test-support/workspace"
import { renderDefaultConfig } from "./config"
import { listConfigSnapshots, renderConfigSnapshotMetadata } from "./config-history"
import type { WorkspaceEvent } from "./events"
import type { WorkspaceSession } from "./session"
import { openWorkspace } from "./workspace"

const CONFIG = ".napkid/config.yaml"
const HISTORY = ".napkid/config-history"
const ARCHIVE = ".napkid/archive"
const TRASH = ".napkid/trash"
const HOUR = 60 * 60 * 1000

/**
 * A board with every place an issue can be in:
 * todo holds issues 2 and 1 (top to bottom), backlog issue 3, done issue 4;
 * issue 5 (todo, priority high) is archived and issue 6 (todo, priority high) is in the trash.
 */
async function board(options: Parameters<typeof newWorkspace>[0] = {}): Promise<TestWorkspace> {
  const workspace = await newWorkspace(options)
  const { session } = workspace
  expectOk(await session.createIssue({ title: "One", status: "todo", priority: "high", tags: ["a", "b"] }))
  expectOk(await session.createIssue({ title: "Two", status: "todo", priority: "low" }))
  expectOk(await session.createIssue({ title: "Three" }))
  expectOk(await session.createIssue({ title: "Four", status: "done" }))
  expectOk(await session.createIssue({ title: "Five", status: "todo", priority: "high", tags: ["a"] }))
  expectOk(await session.createIssue({ title: "Six", status: "todo", priority: "high", tags: ["a", "c"] }))
  expectOk(await session.archiveIssue(5))
  expectOk(await session.trashIssue({ id: 6, from: "board" }))
  workspace.environment.advance(HOUR)
  return workspace
}

function changed(session: WorkspaceSession, change: (config: WorkspaceConfig) => void): WorkspaceConfig {
  const config = structuredClone(session.config())
  change(config)
  return config
}

function save(
  session: WorkspaceSession,
  change: (config: WorkspaceConfig) => void,
  extra: Partial<UpdateConfigRequest> = {},
) {
  return session.updateConfig({
    config: changed(session, change),
    seen: session.configVersion(),
    statusReplacements: {},
    priorityReplacements: {},
    unsaved: [],
    ...extra,
  })
}

const without = (config: WorkspaceConfig, kind: "statuses" | "priorities", id: string): void => {
  if (kind === "statuses") {
    config.statuses.options = config.statuses.options.filter((option) => option.id !== id)
  } else {
    config.priorities.options = config.priorities.options.filter((option) => option.id !== id)
  }
}

function status(config: WorkspaceConfig, id: string) {
  const found = config.statuses.options.find((option) => option.id === id)
  if (found === undefined) {
    throw new Error(`No status "${id}".`)
  }
  return found
}

/** Everything in the workspace except the configuration and its history. */
async function issueData(fs: FileSystem): Promise<Record<string, string>> {
  const files = await snapshot(fs)
  return Object.fromEntries(
    Object.entries(files).filter(([path]) => path !== CONFIG && !path.startsWith(`${HISTORY}/`)),
  )
}

async function under(fs: FileSystem, directory: string): Promise<Record<string, string>> {
  return (await fs.stat(directory)) === null ? {} : snapshot(fs, directory)
}

function listen(session: WorkspaceSession): WorkspaceEvent[] {
  const events: WorkspaceEvent[] = []
  session.on((event) => events.push(event))
  return events
}

const types = (events: readonly WorkspaceEvent[]): string[] => events.map((event) => event.type)

async function newest(fs: FileSystem, id: number) {
  const revisions = await listRevisions(fs, id)
  const last = revisions.at(-1)
  if (last === undefined) {
    throw new Error(`Issue ${id} has no history.`)
  }
  return { count: revisions.length, source: last.source, events: last.events }
}

async function sources(fs: FileSystem): Promise<(string | null)[]> {
  return (await listConfigSnapshots(fs)).map((entry) => entry.source)
}

const column = (session: WorkspaceSession, id: string): number[] =>
  session
    .listActive()
    .filter((issue) => issue.status === id)
    .map((issue) => issue.id)

describe("saving a configuration (spec 7.7)", () => {
  it("renaming a status rewrites no issue, and changes one value in config.yaml", async () => {
    const { fs, session } = await board()
    const before = await issueData(fs)
    const version = session.configVersion()
    const events = listen(session)

    expect(
      expectOk(
        await save(session, (config) => {
          status(config, "todo").name = "To do"
        }),
      ),
    ).toEqual({
      rewritten: 0,
    })

    expect(await issueData(fs)).toEqual(before)
    expect(await readText(fs, CONFIG)).toBe(renderDefaultConfig("Test").replace("name: Todo,", "name: To do,"))
    expect(status(session.config(), "todo").name).toBe("To do")
    expect(session.configVersion()).not.toBe(version)
    expect(types(events)).toEqual(["config-changed"])
    // One snapshot for the change, after the one the workspace was created with.
    expect(await sources(fs)).toEqual(["application", "application"])
    expect(await readText(fs, `${HISTORY}/000002.yaml`)).toBe(await readText(fs, CONFIG))
  })

  it.each<[string, (config: WorkspaceConfig) => void]>([
    [
      "a new name of the workspace",
      (config) => {
        config.workspace.name = "Renamed"
      },
    ],
    [
      "a new color",
      (config) => {
        status(config, "todo").color = "#123456"
      },
    ],
    ["a new order of the columns", (config) => void config.statuses.options.reverse()],
    [
      "a new status",
      (config) =>
        void config.statuses.options.push({ id: "blocked", name: "Blocked", category: "active", color: "#D35D5D" }),
    ],
    [
      "another default status",
      (config) => {
        config.statuses.default = "todo"
      },
    ],
    [
      "a default priority",
      (config) => {
        config.priorities.default = "medium"
      },
    ],
    ["a new priority", (config) => void config.priorities.options.push({ id: "top", name: "Top", color: "#000000" })],
    [
      "a field that becomes required",
      (config) => {
        config.fields.due_date.mode = "required"
      },
    ],
    [
      "a field that goes to the card",
      (config) => {
        config.fields.due_date.visibility = "card_and_details"
      },
    ],
    [
      "automatic archiving switched off",
      (config) => {
        config.archiving.automatic.enabled = false
      },
    ],
    [
      "another waiting time",
      (config) => {
        config.archiving.automatic.after_days = 7
      },
    ],
    [
      "a history without a limit",
      (config) => {
        config.configuration_history.max_revisions = null
      },
    ],
    ["a status nothing carries, deleted", (config) => without(config, "statuses", "in-review")],
    ["a priority nothing carries, deleted", (config) => without(config, "priorities", "medium")],
  ])("writes no issue file for %s", async (_name, change) => {
    const { fs, session } = await board()
    const before = await issueData(fs)
    const wanted = changed(session, change)

    expect(expectOk(await save(session, change))).toEqual({ rewritten: 0 })

    expect(await issueData(fs)).toEqual(before)
    expect(session.config()).toEqual(wanted)
  })

  it("is in effect after the workspace is opened again", async () => {
    const { fs, environment, session } = await board()
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Renamed"
      }),
    )
    const wanted = session.config()
    await session.close()
    const reopened = await reopen(fs, environment)
    expect(reopened.config()).toEqual(wanted)
    // Opening found what the history already holds, and recorded nothing.
    expect(await sources(fs)).toEqual(["application", "application"])
  })

  it("INV-3: saving what is already there does nothing", async () => {
    const { fs, session } = await board()
    const before = await snapshot(fs)
    const events = listen(session)
    expect(expectOk(await save(session, () => undefined))).toEqual({ rewritten: 0 })
    expect(await snapshot(fs)).toEqual(before)
    expect(events).toEqual([])
  })

  it("INV-1: refuses a change that was made from another version of the configuration", async () => {
    const { fs, session } = await board()
    const stale = session.configVersion()
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "First"
      }),
    )
    const before = await snapshot(fs)

    const error = expectError(
      await save(
        session,
        (config) => {
          config.workspace.name = "Second"
        },
        { seen: stale },
      ),
      "CONFIG_CONFLICT",
    )
    expect(error.message).toContain("Nothing was saved")
    expect(error.details).toEqual({ version: session.configVersion() })
    expect(await snapshot(fs)).toEqual(before)
    expect(session.config().workspace.name).toBe("First")
  })

  it("refuses a configuration that breaks a rule of spec 7.2, and says where", async () => {
    const { fs, session } = await board()
    const before = await snapshot(fs)
    const error = expectError(
      await save(session, (config) => {
        config.statuses.default = "nowhere"
        status(config, "todo").color = "blue"
      }),
      "CONFIG_INVALID",
    )
    expect(error.details).toEqual([
      { path: "statuses.options.1.color", message: "A color is written as #RRGGBB." },
      { path: "statuses.default", message: 'The default status "nowhere" does not exist.' },
    ])
    // What the types rule out can still arrive over IPC, so this is asserted past the types.
    expectError(await session.updateConfig({ config: session.config() } as never), "VALIDATION_ERROR")
    expect(await snapshot(fs)).toEqual(before)
  })

  it("switching a field off loses no values, and switching it on again shows them", async () => {
    const { fs, session } = await board()
    const before = await issueData(fs)
    const off = (config: WorkspaceConfig): void => {
      config.fields.priority.mode = "off"
      config.fields.tags.mode = "off"
      config.fields.due_date.mode = "off"
    }
    expectOk(await save(session, off))
    expect(await issueData(fs)).toEqual(before)
    // A change to the issue while the fields are off leaves their values where they are.
    expectOk(await session.applyChange(1, { type: "set-title", value: "One, renamed", seen: "One" }))
    const file = await readText(fs, "000001.md")
    expect(file).toMatch(/^priority: high$/m)
    expect(file).toContain("  - a\n  - b\n")

    expectOk(
      await save(session, (config) => {
        config.fields.priority.mode = "optional"
        config.fields.tags.mode = "optional"
        config.fields.due_date.mode = "optional"
      }),
    )
    expect(expectOk(await session.getIssue(1))).toMatchObject({ priority: "high", tags: ["a", "b"] })
    expect(expectOk(await session.getIssue(2))).toMatchObject({ priority: "low" })
  })

  it("judges every issue against the new configuration, without writing to it", async () => {
    const { fs, session } = await board()
    const before = await issueData(fs)
    const warnings = (id: number): string[] =>
      session
        .listActive()
        .filter((issue) => issue.id === id)
        .flatMap((issue) => issue.warnings.map((warning) => warning.code))
    expect(warnings(3)).toEqual([])
    expectOk(
      await save(session, (config) => {
        config.fields.priority.mode = "required"
      }),
    )
    expect(warnings(3)).toEqual(["required-field-missing"])
    expect(warnings(1)).toEqual([])
    expectOk(
      await save(session, (config) => {
        config.fields.priority.mode = "off"
      }),
    )
    expect(warnings(3)).toEqual([])
    expect(await issueData(fs)).toEqual(before)
  })
})

describe("bulk changes (spec 7.7)", () => {
  it("deleting a status in use goes through a bulk change: active and archived issues move, the trash is untouched", async () => {
    const { fs, environment, session } = await board()
    const trash = await under(fs, TRASH)
    const untouched = { three: await readText(fs, "000003.md"), four: await readText(fs, "000004.md") }
    const events = listen(session)
    expect(column(session, "todo")).toEqual([2, 1])

    const result = await save(session, (config) => without(config, "statuses", "todo"), {
      statusReplacements: { todo: "backlog" },
    })
    expect(expectOk(result)).toEqual({ rewritten: 3 })

    // The issues that moved are at the top of their new column, in the order they had.
    expect(column(session, "backlog")).toEqual([2, 1, 3])
    expect(session.config().statuses.options.map((option) => option.id)).toEqual([
      "backlog",
      "in-progress",
      "in-review",
      "done",
    ])
    for (const id of [1, 2]) {
      const file = await readText(fs, `00000${id}.md`)
      expect(file).toMatch(/^status: backlog$/m)
      expect(file).toMatch(/^updated_at: "2026-11-12T10:00:00Z"$/m)
      expect(await newest(fs, id)).toEqual({
        count: 2,
        source: "migration",
        events: [{ type: "field_changed", field: "status", from: "todo", to: "backlog" }],
      })
      // INV-6: the newest revision is the file.
      expect(text((await readHead(fs, id))?.bytes ?? new Uint8Array())).toBe(file)
    }
    const archived = await readText(fs, `${ARCHIVE}/000005.md`)
    expect(archived).toMatch(/^status: backlog$/m)
    expect(archived).toMatch(/^archived_at: /m)
    expect((await newest(fs, 5)).source).toBe("migration")
    expect(text((await readHead(fs, 5))?.bytes ?? new Uint8Array())).toBe(archived)
    // Spec 7.7: trash is never touched.
    expect(await under(fs, TRASH)).toEqual(trash)
    expect(await readText(fs, `${TRASH}/000006.md`)).toMatch(/^status: todo$/m)
    expect(await readText(fs, "000003.md")).toBe(untouched.three)
    expect(await readText(fs, "000004.md")).toBe(untouched.four)

    expect(types(events).filter((type) => type !== "bulk-progress")).toEqual([
      "issue-changed",
      "issue-changed",
      "stored-changed",
      "config-changed",
    ])
    // Nothing is left of the transaction, and the workspace opens to the same state.
    expect(await under(fs, ".napkid/recovery")).toEqual({})
    await session.close()
    const reopened = await reopen(fs, environment)
    expect(reopened.problems()).toEqual([])
    expect(column(reopened, "backlog")).toEqual([2, 1, 3])
  })

  it("refuses to delete a status in use without a replacement that the new configuration has", async () => {
    const { fs, session } = await board()
    const before = await snapshot(fs)
    for (const statusReplacements of [{}, { todo: "nowhere" }, { todo: "todo" }]) {
      const error = expectError(
        await save(session, (config) => without(config, "statuses", "todo"), { statusReplacements }),
        "VALIDATION_ERROR",
      )
      expect(error.details).toEqual({ reason: "replacement-needed", statuses: ["todo"], priorities: [] })
    }
    expect(await snapshot(fs)).toEqual(before)
    expect(column(session, "todo")).toEqual([2, 1])
  })

  it("sets and removes the completion time as an issue enters or leaves a completed status (spec 8.9)", async () => {
    const { fs, session } = await board()
    expectOk(
      await save(session, (config) => without(config, "statuses", "todo"), { statusReplacements: { todo: "done" } }),
    )
    for (const path of ["000001.md", "000002.md", `${ARCHIVE}/000005.md`]) {
      expect(await readText(fs, path)).toMatch(/^completed_at: "2026-11-12T10:00:00Z"$/m)
    }
    expect(column(session, "done")).toEqual([2, 1, 4])

    // And back: a completed status is deleted in favor of an active one.
    expectOk(
      await save(session, (config) => without(config, "statuses", "done"), { statusReplacements: { done: "backlog" } }),
    )
    for (const path of ["000001.md", "000002.md", "000004.md", `${ARCHIVE}/000005.md`]) {
      const file = await readText(fs, path)
      expect(file).toMatch(/^status: backlog$/m)
      expect(file).not.toMatch(/^completed_at/m)
    }
    expect(session.listActive().flatMap((issue) => issue.warnings)).toEqual([])
  })

  it("replaces a deleted priority, or removes it, in active and archived issues", async () => {
    const { fs, session } = await board()
    const trash = await under(fs, TRASH)
    expectError(await save(session, (config) => without(config, "priorities", "high")), "VALIDATION_ERROR")
    expectError(
      await save(session, (config) => without(config, "priorities", "high"), {
        priorityReplacements: { high: "nowhere" },
      }),
      "VALIDATION_ERROR",
    )

    expect(
      expectOk(
        await save(session, (config) => without(config, "priorities", "high"), {
          priorityReplacements: { high: "urgent" },
        }),
      ),
    ).toEqual({ rewritten: 2 })
    expect(await readText(fs, "000001.md")).toMatch(/^priority: urgent$/m)
    expect(await readText(fs, `${ARCHIVE}/000005.md`)).toMatch(/^priority: urgent$/m)
    expect(await newest(fs, 1)).toMatchObject({
      source: "migration",
      events: [{ type: "field_changed", field: "priority", from: "high", to: "urgent" }],
    })

    // Deleted with nothing in its place: the issues lose the priority.
    expect(
      expectOk(
        await save(session, (config) => without(config, "priorities", "urgent"), {
          priorityReplacements: { urgent: null },
        }),
      ),
    ).toEqual({ rewritten: 2 })
    expect(await readText(fs, "000001.md")).not.toMatch(/^priority/m)
    expect(await readText(fs, `${ARCHIVE}/000005.md`)).not.toMatch(/^priority/m)
    expect((await newest(fs, 5)).events).toEqual([
      { type: "field_changed", field: "priority", from: "urgent", to: null },
    ])
    expect(await under(fs, TRASH)).toEqual(trash)
  })

  it("changing the category of a status sets or removes the completion time of the issues in it", async () => {
    const { fs, session } = await board()
    const trash = await under(fs, TRASH)
    const three = await readText(fs, "000003.md")
    expect(
      expectOk(
        await save(session, (config) => {
          status(config, "todo").category = "completed"
        }),
      ),
    ).toEqual({
      rewritten: 3,
    })
    for (const path of ["000001.md", "000002.md", `${ARCHIVE}/000005.md`]) {
      const file = await readText(fs, path)
      expect(file).toMatch(/^status: todo$/m)
      expect(file).toMatch(/^completed_at: "2026-11-12T10:00:00Z"$/m)
    }
    expect(await newest(fs, 1)).toMatchObject({
      source: "migration",
      events: [{ type: "field_changed", field: "completed_at", from: null, to: "2026-11-12T10:00:00Z" }],
    })
    // The order of the column is as it was: nothing moved.
    expect(column(session, "todo")).toEqual([2, 1])
    expect(await readText(fs, "000003.md")).toBe(three)

    expect(
      expectOk(
        await save(session, (config) => {
          status(config, "done").category = "active"
        }),
      ),
    ).toEqual({
      rewritten: 1,
    })
    expect(await readText(fs, "000004.md")).not.toMatch(/^completed_at/m)
    expect((await newest(fs, 4)).events).toEqual([
      { type: "field_changed", field: "completed_at", from: "2026-11-12T09:00:00Z", to: null },
    ])
    expect(await under(fs, TRASH)).toEqual(trash)
    expect(session.listActive().flatMap((issue) => issue.warnings)).toEqual([])
  })

  it("leaves an issue alone whose completion time already fits the new category", async () => {
    const { fs, session } = await board()
    // An issue in an active status that carries a completion time: a Warning, and the user's to fix.
    await writeExternally(
      fs,
      "000003.md",
      (await readText(fs, "000003.md")).replace("created_at:", 'completed_at: "2026-01-01T00:00:00Z"\ncreated_at:'),
    )
    expectOk(await session.refresh())
    const result = await save(session, (config) => {
      config.statuses.default = "todo"
      status(config, "backlog").category = "completed"
    })
    expect(expectOk(result)).toEqual({ rewritten: 0 })
    expect(await readText(fs, "000003.md")).toMatch(/^completed_at: "2026-01-01T00:00:00Z"$/m)
  })

  it("does several things in one change, with one snapshot of the configuration", async () => {
    const { fs, session } = await board()
    const result = await save(
      session,
      (config) => {
        config.workspace.name = "Renamed"
        without(config, "statuses", "todo")
        without(config, "priorities", "high")
        status(config, "backlog").category = "completed"
        config.statuses.default = "in-progress"
      },
      { statusReplacements: { todo: "backlog" }, priorityReplacements: { high: null } },
    )
    // Issues 1, 2, and 5 move and lose what they lost; issue 3 was in the status that changed its category.
    expect(expectOk(result)).toEqual({ rewritten: 4 })
    const one = await readText(fs, "000001.md")
    expect(one).toMatch(/^status: backlog$/m)
    expect(one).toMatch(/^completed_at: /m)
    expect(one).not.toMatch(/^priority/m)
    expect((await newest(fs, 1)).events).toEqual([
      { type: "field_changed", field: "status", from: "todo", to: "backlog" },
      { type: "field_changed", field: "priority", from: "high", to: null },
    ])
    expect(await readText(fs, "000003.md")).toMatch(/^completed_at: /m)
    expect(await sources(fs)).toEqual(["application", "application"])
  })

  it("stops before changing anything when a file it concerns is one napkid cannot manage", async () => {
    const { fs, session } = await board()
    // Two files with the status that is deleted, under names napkid does not use.
    await writeExternally(fs, "7.md", issueText(7))
    await writeExternally(fs, `${ARCHIVE}/8.md`, issueText(8))
    expectOk(await session.refresh())
    expect(session.problems().map((problem) => problem.path)).toEqual(["7.md"])
    const before = await snapshot(fs)

    const error = expectError(
      await save(session, (config) => without(config, "statuses", "todo"), { statusReplacements: { todo: "backlog" } }),
      "VALIDATION_ERROR",
    )
    expect(error.message).toContain("7.md, .napkid/archive/8.md")
    expect(error.details).toEqual({ reason: "problems", paths: ["7.md", ".napkid/archive/8.md"] })
    expect(await snapshot(fs)).toEqual(before)
    // A change that does not concern those files goes through.
    expectOk(
      await save(session, (config) => without(config, "priorities", "high"), { priorityReplacements: { high: null } }),
    )
  })

  it("passes by a file that cannot be read far enough to say what it carries", async () => {
    const { fs, session } = await board()
    await writeExternally(fs, "000009.md", "not an issue file\n")
    expectOk(await session.refresh())
    expect(session.problems().map((problem) => problem.code)).toEqual(["frontmatter-missing"])
    expectOk(
      await save(session, (config) => without(config, "statuses", "todo"), { statusReplacements: { todo: "backlog" } }),
    )
    expect(await readText(fs, "000009.md")).toBe("not an issue file\n")
  })

  it("stops before changing anything when an issue it rewrites has unsaved text", async () => {
    const { fs, session } = await board()
    const before = await snapshot(fs)
    const request = { statusReplacements: { todo: "backlog" } }
    const delete_ = (config: WorkspaceConfig): void => without(config, "statuses", "todo")

    // Text the window holds.
    const inWindow = expectError(await save(session, delete_, { ...request, unsaved: [3, 1] }), "VALIDATION_ERROR")
    expect(inWindow.details).toEqual({ reason: "unsaved", issues: [1] })
    expect(inWindow.message).toContain("#1")
    expect(await snapshot(fs)).toEqual(before)

    // Text a crash left on disk, also of an archived issue.
    expectOk(
      await session.saveDraft({ issueId: 5, type: "update", updateId: null, baseHash: EMPTY_REGION_HASH, text: "x" }),
    )
    const onDisk = expectError(await save(session, delete_, request), "VALIDATION_ERROR")
    expect(onDisk.details).toEqual({ reason: "unsaved", issues: [5] })
    expectOk(await session.discardDraft({ issueId: 5, type: "update", updateId: null }))

    // Unsaved text of an issue the change does not rewrite is no obstacle.
    expect(expectOk(await save(session, delete_, { ...request, unsaved: [3, 4] }))).toEqual({ rewritten: 3 })
  })

  it("gives the whole column new ranks when none fits in front of it", async () => {
    const { fs, environment, session } = await board()
    await session.close()
    await writeExternally(fs, "000003.md", (await readText(fs, "000003.md")).replace(/^rank: .*$/m, 'rank: "0"'))
    const reopened = await reopen(fs, environment)
    const three = expectOk(await reopened.getIssue(3))

    expect(
      expectOk(
        await save(reopened, (config) => without(config, "statuses", "todo"), {
          statusReplacements: { todo: "backlog" },
        }),
      ),
    ).toEqual({ rewritten: 4 })

    expect(column(reopened, "backlog")).toEqual([2, 1, 3])
    const ranks = reopened.listActive().filter((issue) => issue.status === "backlog")
    expect(new Set(ranks.map((issue) => issue.rank)).size).toBe(3)
    expect(ranks.flatMap((issue) => issue.warnings)).toEqual([])
    // The issue that was there got a rank and nothing else: that is not an update of it.
    const after = expectOk(await reopened.getIssue(3))
    expect(after.rank).not.toBe("0")
    expect(after.updatedAt).toBe(three.updatedAt)
    expect((await newest(fs, 3)).source).toBe("migration")
    expect((await newest(fs, 3)).events).toEqual([{ type: "rank_changed", from: "0", to: after.rank }])
  })

  it("says how far it is while it writes", async () => {
    const { session } = await board()
    const events = listen(session)
    expectOk(
      await save(session, (config) => without(config, "statuses", "todo"), { statusReplacements: { todo: "backlog" } }),
    )
    const progress = events.flatMap((event) => (event.type === "bulk-progress" ? [event] : []))
    expect(progress.length).toBeGreaterThan(2)
    expect(progress.every((event, index) => index === 0 || event.done > (progress[index - 1]?.done ?? 0))).toBe(true)
    expect(progress.at(-1)?.done).toBe(progress.at(-1)?.total)
    // A change that writes no issue file reports nothing.
    events.length = 0
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Renamed"
      }),
    )
    expect(types(events)).toEqual(["config-changed"])
  })

  it("waits when a file is busy, loses nothing, and is in effect once it is finished", async () => {
    const { fs, environment, session } = await board()
    await session.close()
    const busy = createFaultFileSystem(fs, {
      failures: [{ operation: "rename", path: "000001.md", reason: "busy", times: 1 }],
    })
    const opened = expectOk(await openWorkspace(busy, environment))
    const events = listen(opened)

    expectError(
      await save(opened, (config) => without(config, "statuses", "todo"), { statusReplacements: { todo: "backlog" } }),
      "OPERATION_PENDING",
    )
    expect(opened.pendingOperation()).toMatchObject({ operation: "Change the configuration", path: "000001.md" })
    // The old configuration stays in effect until the change is through, and nothing else is written.
    expect(opened.config().statuses.options.map((option) => option.id)).toContain("todo")
    expectError(
      await save(opened, (config) => {
        config.workspace.name = "No"
      }),
      "OPERATION_PENDING",
    )

    expectOk(await opened.retryPendingOperation())
    expect(opened.config().statuses.options.map((option) => option.id)).not.toContain("todo")
    expect(column(opened, "backlog")).toEqual([2, 1, 3])
    expect(await readText(fs, `${ARCHIVE}/000005.md`)).toMatch(/^status: backlog$/m)
    expect(types(events)).toContain("config-changed")
    expect(types(events)).toContain("stored-changed")
    expect(await sources(fs)).toEqual(["application", "application"])
    expect(await under(fs, ".napkid/recovery")).toEqual({})
  })
})

describe("the order of a change to the configuration (spec 10.4, 10.5)", () => {
  it("writes the issue files before config.yaml, so that a change given up half-way leaves no issue without a status", async () => {
    const { fs, environment, session } = await board()
    await session.close()
    const busy = createFaultFileSystem(fs, {
      failures: [{ operation: "rename", path: CONFIG, reason: "busy", times: 1 }],
    })
    const opened = expectOk(await openWorkspace(busy, environment))

    expectError(
      await save(opened, (config) => without(config, "statuses", "todo"), { statusReplacements: { todo: "backlog" } }),
      "OPERATION_PENDING",
    )

    // The change waits at config.yaml. Every issue it rewrites is rewritten already, and the status
    // they left is still in the file: nothing on disk names a status that does not exist.
    expect(opened.pendingOperation()).toMatchObject({ path: CONFIG })
    expect(await readText(fs, CONFIG)).toContain("id: todo")
    for (const path of ["000001.md", "000002.md", `${ARCHIVE}/000005.md`]) {
      expect(await readText(fs, path)).toMatch(/^status: backlog$/m)
    }
    expect(await sources(fs)).toEqual(["application"])
    expectOk(await opened.retryPendingOperation())
    expect(await readText(fs, CONFIG)).not.toContain("id: todo")
    expect(await sources(fs)).toEqual(["application", "application"])
  })

  it("records the configuration as it is before it changes it, when the history does not have it", async () => {
    const { fs, session } = await board()
    const found = await readText(fs, CONFIG)
    // The history is gone, for example because another program removed the folder.
    await fs.remove(HISTORY)

    expectOk(await save(session, (config) => void config.statuses.options.reverse()))

    expect((await listConfigSnapshots(fs)).map((entry) => [entry.revision, entry.source])).toEqual([
      [1, "external"],
      [2, "application"],
    ])
    expect(await readText(fs, `${HISTORY}/000001.yaml`)).toBe(found)
    expect(await readText(fs, `${HISTORY}/000002.yaml`)).toBe(await readText(fs, CONFIG))
  })
})

describe("tags (spec 7.6)", () => {
  it("lists the tags of the active and the archived issues, with how often each is used", async () => {
    const { session } = await board()
    expectOk(await session.createIssue({ title: "Seven", tags: ["A", "b", "Zeta", "B"] }))
    // Identity is the exact string: "A" and "a" are two tags. The trash is not counted. The order is
    // without regard to case, so that the two stand together.
    expect(expectOk(await session.listTags())).toEqual([
      { tag: "A", active: 1, archived: 0 },
      { tag: "a", active: 1, archived: 1 },
      { tag: "B", active: 1, archived: 0 },
      { tag: "b", active: 2, archived: 0 },
      { tag: "Zeta", active: 1, archived: 0 },
    ])
  })

  it("renames a tag in every active and archived issue, and leaves the trash and the configuration alone", async () => {
    const { fs, session } = await board()
    const trash = await under(fs, TRASH)
    const config = { file: await readText(fs, CONFIG), history: await under(fs, HISTORY) }
    const events = listen(session)

    expect(expectOk(await session.renameTag({ from: "a", to: " area ", unsaved: [] }))).toEqual({ rewritten: 2 })

    expect(expectOk(await session.getIssue(1)).tags).toEqual(["area", "b"])
    expect(await readText(fs, "000001.md")).toContain("tags:\n  - area\n  - b\n")
    expect(await readText(fs, `${ARCHIVE}/000005.md`)).toContain("tags:\n  - area\n")
    expect(await newest(fs, 1)).toMatchObject({
      source: "migration",
      events: [{ type: "field_changed", field: "tags", from: ["a", "b"], to: ["area", "b"] }],
    })
    expect(text((await readHead(fs, 5))?.bytes ?? new Uint8Array())).toBe(await readText(fs, `${ARCHIVE}/000005.md`))
    expect(await under(fs, TRASH)).toEqual(trash)
    // Not a configuration change: no snapshot (spec 7.7).
    expect({ file: await readText(fs, CONFIG), history: await under(fs, HISTORY) }).toEqual(config)
    expect(types(events).filter((type) => type !== "bulk-progress")).toEqual(["issue-changed", "stored-changed"])
    expect(expectOk(await session.listTags()).map((entry) => entry.tag)).toEqual(["area", "b"])
  })

  it("refuses to rename a tag to one that is in use, and allows a name that differs only by case", async () => {
    const { fs, session } = await board()
    const before = await snapshot(fs)
    const error = expectError(await session.renameTag({ from: "a", to: "b", unsaved: [] }), "VALIDATION_ERROR")
    expect(error.details).toEqual({ reason: "tag-exists", tag: "b" })
    expect(error.message).toContain("merge")
    expect(await snapshot(fs)).toEqual(before)

    expect(expectOk(await session.renameTag({ from: "a", to: "A", unsaved: [] }))).toEqual({ rewritten: 2 })
    expect(expectOk(await session.getIssue(1)).tags).toEqual(["A", "b"])
  })

  it("merges tags into one, keeps the order, and removes the repeat", async () => {
    const { fs, session } = await board()
    expectOk(await session.createIssue({ title: "Seven", tags: ["x", "b", "a"] }))
    expect(expectOk(await session.mergeTags({ from: ["a", "b"], into: "area", unsaved: [] }))).toEqual({ rewritten: 3 })
    expect(expectOk(await session.getIssue(1)).tags).toEqual(["area"])
    expect(expectOk(await session.getIssue(7)).tags).toEqual(["x", "area"])
    expect(await readText(fs, `${ARCHIVE}/000005.md`)).toContain("tags:\n  - area\n")

    // Into a tag that exists: the others go into it.
    expect(expectOk(await session.mergeTags({ from: ["x"], into: "area", unsaved: [] }))).toEqual({ rewritten: 1 })
    expect(expectOk(await session.getIssue(7)).tags).toEqual(["area"])
  })

  it("refuses a name that is not a tag, and does nothing for a tag that no issue carries", async () => {
    const { fs, session } = await board()
    const before = await snapshot(fs)
    for (const to of ["", "  ", "a,b", "two\nlines", "x".repeat(51)]) {
      expectError(await session.renameTag({ from: "a", to, unsaved: [] }), "VALIDATION_ERROR")
    }
    expectError(await session.mergeTags({ from: [], into: "x", unsaved: [] }), "VALIDATION_ERROR")
    expect(expectOk(await session.renameTag({ from: "nobody", to: "x", unsaved: [] }))).toEqual({ rewritten: 0 })
    expect(expectOk(await session.renameTag({ from: "a", to: "a", unsaved: [] }))).toEqual({ rewritten: 0 })
    expect(await snapshot(fs)).toEqual(before)
  })

  it("stops when an issue it rewrites has unsaved text, and while the field is switched off", async () => {
    const { fs, session } = await board()
    const before = await snapshot(fs)
    const error = expectError(await session.renameTag({ from: "a", to: "area", unsaved: [1] }), "VALIDATION_ERROR")
    expect(error.details).toEqual({ reason: "unsaved", issues: [1] })
    expect(await snapshot(fs)).toEqual(before)

    expectOk(
      await save(session, (config) => {
        config.fields.tags.mode = "off"
      }),
    )
    expectError(await session.renameTag({ from: "a", to: "area", unsaved: [] }), "VALIDATION_ERROR")
    expect(await readText(fs, "000001.md")).toContain("  - a\n")
  })
})

describe("configuration history (spec 7.8)", () => {
  it("lists the versions, oldest first, and says which one is the configuration now", async () => {
    const { environment, session } = await board()
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Second"
      }),
    )
    environment.advance(HOUR)
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Third"
      }),
    )

    expect(expectOk(await session.listConfigRevisions())).toEqual([
      { revision: 1, timestamp: "2026-11-12T09:00:00Z", source: "application", damaged: false, current: false },
      { revision: 2, timestamp: "2026-11-12T10:00:00Z", source: "application", damaged: false, current: false },
      { revision: 3, timestamp: "2026-11-12T11:00:00Z", source: "application", damaged: false, current: true },
    ])
    const second = expectOk(await session.getConfigRevision(2))
    expect(second).toMatchObject({ revision: 2, source: "application", damaged: false, current: false })
    expect(second.text).toBe(renderDefaultConfig("Second"))
    expect(second.config?.workspace.name).toBe("Second")
    expectError(await session.getConfigRevision(9), "VALIDATION_ERROR")
    expectError(await session.getConfigRevision(0), "VALIDATION_ERROR")
  })

  it("restores a version: the file is what it was, and the restore is a version of its own", async () => {
    const { fs, session } = await board()
    const first = await readText(fs, CONFIG)
    const before = await issueData(fs)
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Second"
      }),
    )
    const events = listen(session)

    const result = await session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [] })
    expect(expectOk(result)).toEqual({ rewritten: 0 })

    expect(await readText(fs, CONFIG)).toBe(first)
    expect(session.config().workspace.name).toBe("Test")
    expect(await sources(fs)).toEqual(["application", "application", "application"])
    expect(await readText(fs, `${HISTORY}/000003.yaml`)).toBe(first)
    expect(await issueData(fs)).toEqual(before)
    expect(types(events)).toEqual(["config-changed"])
    // The version that is the configuration is not restored again.
    expect(
      expectOk(await session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [] })),
    ).toEqual({ rewritten: 0 })
    expect(await sources(fs)).toHaveLength(3)
  })

  it("only compatible configuration snapshots restore: one that lacks what issues carry is refused", async () => {
    const { fs, session } = await board()
    // Version 2 gets a status and a priority, and issues come to carry them: one active, one archived.
    expectOk(
      await save(session, (config) => {
        config.statuses.options.push({ id: "blocked", name: "Blocked", category: "active", color: "#D35D5D" })
        config.priorities.options.push({ id: "top", name: "Top", color: "#000000" })
      }),
    )
    expectOk(await session.applyChange(3, { type: "set-status", value: "blocked", seen: "backlog" }))
    expectOk(await session.applyChange(4, { type: "set-priority", value: "top", seen: null }))
    expectOk(await session.archiveIssue(4))
    const before = await snapshot(fs)

    const error = expectError(
      await session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [] }),
      "VALIDATION_ERROR",
    )
    expect(error.message).toBe(
      'Version 1 cannot be restored: issues carry the status "blocked" and the priority "top", which it does not have. Nothing was changed.',
    )
    expect(error.details).toEqual({ reason: "incompatible", statuses: ["blocked"], priorities: ["top"] })
    expect(await snapshot(fs)).toEqual(before)

    // What only a trashed issue carries is no obstacle: the trash is judged when an issue comes back.
    expectOk(await session.applyChange(3, { type: "set-status", value: "backlog", seen: "blocked" }))
    expectOk(await session.trashIssue({ id: 4, from: "archive" }))
    expectOk(await session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [] }))
    expect(session.config().statuses.options.map((option) => option.id)).not.toContain("blocked")
    expect(await readText(fs, `${TRASH}/000004.md`)).toMatch(/^priority: top$/m)
  })

  it("brings the issues in line when the restored version gives a status another category", async () => {
    const { fs, session } = await board()
    expectOk(
      await save(session, (config) => {
        status(config, "todo").category = "completed"
      }),
    )
    expect(await readText(fs, "000001.md")).toMatch(/^completed_at: /m)

    expect(
      expectOk(await session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [] })),
    ).toEqual({ rewritten: 3 })
    expect(await readText(fs, "000001.md")).not.toMatch(/^completed_at/m)
    expect(await readText(fs, `${ARCHIVE}/000005.md`)).not.toMatch(/^completed_at/m)
    expect(session.listActive().flatMap((issue) => issue.warnings)).toEqual([])
    // The same preflight as for any bulk change.
    expectOk(
      await save(session, (config) => {
        status(config, "todo").category = "completed"
      }),
    )
    expectError(
      await session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [2] }),
      "VALIDATION_ERROR",
    )
  })

  it("does not restore a version that is damaged, not a configuration, or not there", async () => {
    const { fs, session } = await board()
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Second"
      }),
    )
    const restore = (revision: number) =>
      session.restoreConfigRevision({ revision, seen: session.configVersion(), unsaved: [] })

    expectError(await restore(7), "VALIDATION_ERROR")
    await writeExternally(fs, `${HISTORY}/000001.yaml`, renderDefaultConfig("Tampered"))
    expect(expectError(await restore(1), "VALIDATION_ERROR").message).toContain("damaged")
    expect(expectOk(await session.getConfigRevision(1)).damaged).toBe(true)

    // A snapshot that is what its metadata says, and says nothing napkid can use.
    const useless = bytes("schema_version: 1\nnothing: else\n")
    await fs.createExclusive(`${HISTORY}/000009.yaml`, useless)
    await fs.createExclusive(
      `${HISTORY}/000009.json`,
      renderConfigSnapshotMetadata({ number: 9, timestampMs: 0, source: "external", bytes: useless }),
    )
    expect(expectOk(await session.getConfigRevision(9))).toMatchObject({ damaged: false, config: null })
    expect(expectError(await restore(9), "VALIDATION_ERROR").message).toContain(
      "not a configuration this napkid can use",
    )
    expect(session.config().workspace.name).toBe("Second")
  })

  it("INV-1: refuses to restore from another version of the configuration than the one the user saw", async () => {
    const { fs, session } = await board()
    const stale = session.configVersion()
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Second"
      }),
    )
    const before = await snapshot(fs)
    expectError(await session.restoreConfigRevision({ revision: 1, seen: stale, unsaved: [] }), "CONFIG_CONFLICT")
    expect(await snapshot(fs)).toEqual(before)
  })

  it("INV-9: keeps as many versions as the configuration says, and removes the older ones when one is added", async () => {
    const { fs, session } = await board()
    expectOk(
      await save(session, (config) => {
        config.configuration_history.max_revisions = 2
      }),
    )
    expect(Object.keys(await under(fs, HISTORY))).toEqual([
      `${HISTORY}/000001.json`,
      `${HISTORY}/000001.yaml`,
      `${HISTORY}/000002.json`,
      `${HISTORY}/000002.yaml`,
    ])
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Third"
      }),
    )
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Fourth"
      }),
    )
    expect(Object.keys(await under(fs, HISTORY))).toEqual([
      `${HISTORY}/000003.json`,
      `${HISTORY}/000003.yaml`,
      `${HISTORY}/000004.json`,
      `${HISTORY}/000004.yaml`,
    ])
    expect(expectOk(await session.listConfigRevisions()).map((entry) => entry.revision)).toEqual([3, 4])
    // A limit that is lowered holds for the change that lowers it.
    expectOk(
      await save(session, (config) => {
        config.configuration_history.max_revisions = 1
      }),
    )
    expect(expectOk(await session.listConfigRevisions()).map((entry) => entry.revision)).toEqual([5])
    // No issue data went with them.
    expect(session.listActive().map((issue) => issue.id)).toEqual([3, 2, 1, 4])
  })
})

describe("config.yaml changed by another program (spec 7.10)", () => {
  const edited = renderDefaultConfig("Edited outside").replace(
    '    - { id: todo, name: Todo, category: active, color: "#64748B" }\n',
    "",
  )

  it("adopts a valid change made while the workspace was closed, and records it", async () => {
    const { fs, environment, session } = await board()
    await session.close()
    environment.advance(HOUR)
    await writeExternally(fs, CONFIG, edited)
    const before = await issueData(fs)
    environment.advance(HOUR)

    const reopened = await reopen(fs, environment)
    expect(reopened.config().workspace.name).toBe("Edited outside")
    // The snapshot carries the time of the file, not the time it was found.
    expect((await listConfigSnapshots(fs)).map((entry) => [entry.source, entry.timestamp])).toEqual([
      ["application", "2026-11-12T09:00:00Z"],
      ["external", "2026-11-12T11:00:00Z"],
    ])
    expect(await readText(fs, `${HISTORY}/000002.yaml`)).toBe(edited)
    // No issue file is changed. Issues whose status is gone are Problems that Choose status can fix.
    expect(await issueData(fs)).toEqual(before)
    expect(reopened.problems().map((problem) => [problem.path, problem.code])).toEqual([
      ["000001.md", "status-unknown"],
      ["000002.md", "status-unknown"],
    ])
    expect(reopened.listActive().map((issue) => issue.id)).toEqual([3, 4])
    // Opened again, nothing more is recorded.
    await reopened.close()
    await (await reopen(fs, environment)).close()
    expect(await sources(fs)).toEqual(["application", "external"])
  })

  it("judges issues whose files did not change against what the other program wrote", async () => {
    const { fs, environment, session } = await board()
    await session.close()
    // Opened anew, long after the files were written: the index knows every file as unchanged.
    environment.advance(HOUR)
    const reopened = await reopen(fs, environment)
    environment.advance(HOUR)
    expectOk(await reopened.refresh())
    expect(reopened.problems()).toEqual([])

    await writeExternally(fs, CONFIG, edited)
    expectOk(await reopened.refresh())

    // No issue file was touched, and two of them carry a status that is gone.
    expect(reopened.problems().map((problem) => [problem.path, problem.code])).toEqual([
      ["000001.md", "status-unknown"],
      ["000002.md", "status-unknown"],
    ])
    expect(reopened.listActive().map((issue) => issue.id)).toEqual([3, 4])
    // Put back, they are on the board again.
    await writeExternally(fs, CONFIG, renderDefaultConfig("Test"))
    expectOk(await reopened.refresh())
    expect(reopened.problems()).toEqual([])
    expect(reopened.listActive().map((issue) => issue.id)).toEqual([3, 2, 1, 4])
  })

  it("adopts a valid change made while the workspace is open, after the watcher reports it", async () => {
    const { fs, environment, session } = await board()
    const before = await issueData(fs)
    const events = listen(session)
    environment.advance(HOUR)

    await writeExternally(fs, CONFIG, edited)
    expect(session.config().workspace.name).toBe("Test")
    await environment.elapse()
    expectOk(await session.listDrafts())

    expect(session.config().workspace.name).toBe("Edited outside")
    expect(session.configIssues()).toEqual([])
    expect(await sources(fs)).toEqual(["application", "external"])
    expect(await issueData(fs)).toEqual(before)
    expect(session.listActive().map((issue) => issue.id)).toEqual([3, 4])
    expect(types(events)).toEqual(["issue-removed", "issue-removed", "problems-changed", "config-changed"])

    // The app's own write is reported by the watcher too, and is nothing new (spec 11.4).
    events.length = 0
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Saved here"
      }),
    )
    await environment.elapse()
    expectOk(await session.listDrafts())
    expect(types(events)).toEqual(["config-changed"])
    expect(await sources(fs)).toEqual(["application", "external", "application"])
  })

  it("looks at the configuration only when config.yaml is reported, of everything below .napkid/", async () => {
    const { fs, environment, session } = await board()
    await session.close()
    const watched = createFaultFileSystem(fs)
    const opened = expectOk(await openWorkspace(watched, environment))
    const looks = (): number =>
      watched.log.filter((event) => event.operation === "stat" && event.path === CONFIG).length
    const settled = async (): Promise<number> => {
      await environment.elapse()
      expectOk(await opened.listDrafts())
      return looks()
    }
    const before = await settled()

    // Other files below .napkid/, and files in the root that are no issues: none of them is looked into.
    await writeExternally(fs, ".napkid/unrelated.txt", "x")
    await writeExternally(fs, `${HISTORY}/notes.txt`, "x")
    await writeExternally(fs, ".napkid/state.json", await readText(fs, ".napkid/state.json"))
    await writeExternally(fs, "notes.txt", "x")
    expect(await settled()).toBe(before)

    await writeExternally(fs, CONFIG, edited)
    expect(await settled()).toBeGreaterThan(before)
    expect(opened.config().workspace.name).toBe("Edited outside")
  })

  it("adopts a change that says the same configuration in other words, without reading the issues again", async () => {
    const { fs, session } = await board()
    const commented = `# reviewed\n${await readText(fs, CONFIG)}`
    await writeExternally(fs, CONFIG, commented)
    const version = session.configVersion()
    const events = listen(session)

    expectOk(await session.refresh())

    expect(session.configVersion()).not.toBe(version)
    expect(types(events)).toEqual(["config-changed"])
    expect(await sources(fs)).toEqual(["application", "external"])
    // The next change in the app keeps the comment.
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Renamed"
      }),
    )
    expect(await readText(fs, CONFIG)).toBe(commented.replace('"Test"', '"Renamed"'))
  })

  it("INV-13: does not adopt an invalid change, says so in the Problems, and blocks editing until it is put right", async () => {
    const { fs, session } = await board()
    const valid = await readText(fs, CONFIG)
    const events = listen(session)

    await writeExternally(fs, CONFIG, valid.replace("default: backlog", "default: nowhere"))
    expectOk(await session.refresh())

    // The last valid configuration stays in effect.
    expect(session.config().statuses.default).toBe("backlog")
    expect(session.configIssues()).toEqual([
      { path: "statuses.default", message: 'The default status "nowhere" does not exist.' },
    ])
    expect(session.problems()).toEqual([
      {
        path: CONFIG,
        code: "config-invalid",
        message:
          "Another program changed the configuration into something napkid cannot use. The last valid configuration " +
          "stays in effect, and it cannot be changed in napkid until the file is put right. " +
          'statuses.default: The default status "nowhere" does not exist.',
      },
    ])
    expect(types(events)).toEqual(["problems-changed", "config-changed"])
    expect(await sources(fs)).toEqual(["application"])

    const blocked = expectError(
      await save(session, (config) => {
        config.workspace.name = "No"
      }),
      "CONFIG_INVALID",
    )
    expect(blocked.details).toEqual(session.configIssues())
    expectError(
      await session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [] }),
      "CONFIG_INVALID",
    )
    expect(await readText(fs, CONFIG)).toContain("default: nowhere")
    // Everything else works as before.
    expectOk(await session.applyChange(1, { type: "set-title", value: "Still editable", seen: "One" }))
    expectOk(await session.renameTag({ from: "b", to: "bee", unsaved: [] }))

    // Looking again at the same file says nothing new.
    events.length = 0
    expectOk(await session.refresh())
    expect(types(events)).toEqual([])

    // Put right by the other program: adopted, and the Problem is gone.
    await writeExternally(fs, CONFIG, valid.replace("default: backlog", "default: todo"))
    expectOk(await session.refresh())
    expect(session.configIssues()).toEqual([])
    expect(session.problems()).toEqual([])
    expect(session.config().statuses.default).toBe("todo")
    expect(types(events)).toEqual(["problems-changed", "config-changed"])
    expectOk(
      await save(session, (config) => {
        config.workspace.name = "Yes"
      }),
    )
  })

  it.each([
    ["is not YAML", "statuses: [unclosed\n", "Not valid YAML"],
    ["is written by a newer napkid", "schema_version: 9\n", "newer napkid"],
  ])("does not adopt a file that %s", async (_name, content, expected) => {
    const { fs, session } = await board()
    await writeExternally(fs, CONFIG, content)
    expectOk(await session.refresh())
    expect(session.config().workspace.name).toBe("Test")
    expect(session.problems()[0]?.message).toContain(expected)
    expectError(
      await save(session, (config) => {
        config.workspace.name = "No"
      }),
      "CONFIG_INVALID",
    )
    expect(await readText(fs, CONFIG)).toBe(content)
  })

  it("keeps the configuration in effect when the file is deleted, and takes it back when it returns", async () => {
    const { fs, session } = await board()
    const valid = await readText(fs, CONFIG)
    await fs.remove(CONFIG)
    expectOk(await session.refresh())
    expect(session.problems()[0]?.message).toContain("The file is missing or cannot be read.")
    expectError(
      await save(session, (config) => {
        config.workspace.name = "No"
      }),
      "CONFIG_INVALID",
    )
    expect(await fs.stat(CONFIG)).toBeNull()

    await writeExternally(fs, CONFIG, valid)
    expectOk(await session.refresh())
    expect(session.problems()).toEqual([])
    // The same content as before: nothing new for the history.
    expect(await sources(fs)).toEqual(["application"])
  })

  it("refuses a save that was made before the other program's change, and shows the new configuration", async () => {
    const { fs, session } = await board()
    const seen = session.configVersion()
    const config = changed(session, (next) => {
      next.workspace.name = "From the form"
    })
    await writeExternally(fs, CONFIG, renderDefaultConfig("From outside"))

    expectError(
      await session.updateConfig({ config, seen, statusReplacements: {}, priorityReplacements: {}, unsaved: [] }),
      "CONFIG_CONFLICT",
    )
    expect(session.config().workspace.name).toBe("From outside")
    expect(await readText(fs, CONFIG)).toBe(renderDefaultConfig("From outside"))
  })

  it("starts the history with the configuration as found, for a workspace that has none", async () => {
    const { fs, environment, session } = await board()
    await session.close()
    await fs.remove(HISTORY)
    const reopened = await reopen(fs, environment)
    expect(expectOk(await reopened.listConfigRevisions())).toEqual([
      { revision: 1, timestamp: "2026-11-12T09:00:00Z", source: "external", damaged: false, current: true },
    ])
  })

  it("scenario D: a status that only a trashed issue carries is deleted without touching the trash, and restore asks for another", async () => {
    const { fs, session } = await board()
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    expectOk(await session.trashIssue({ id: 2, from: "board" }))
    expectOk(await session.trashIssue({ id: 5, from: "archive" }))
    const trash = await under(fs, TRASH)

    // Nothing active or archived carries "todo" any more, so no replacement is asked for.
    expect(expectOk(await save(session, (config) => without(config, "statuses", "todo")))).toEqual({ rewritten: 0 })
    expect(await under(fs, TRASH)).toEqual(trash)

    const refused = expectError(await session.restoreFromTrash({ id: 6 }), "VALIDATION_ERROR")
    expect(refused.details).toEqual({ field: "status", value: "todo" })
    expect(await under(fs, TRASH)).toEqual(trash)
    const restored = expectOk(await session.restoreFromTrash({ id: 6, status: "backlog" }))
    expect(restored).toMatchObject({ id: 6, status: "backlog" })
    expect(column(session, "backlog")).toContain(6)
  })
})
