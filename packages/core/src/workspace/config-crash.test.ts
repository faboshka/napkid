import type { UpdateConfigRequest, WorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { readHead } from "../history/revisions"
import { type CrashVariant, createFaultFileSystem } from "../persistence/fault-file-system"
import { createMemoryFileSystem, type MemoryFileSystem } from "../persistence/memory-file-system"
import { text } from "../test-support/bytes"
import { expectOk, readText, snapshot, testEnvironment, writeExternally } from "../test-support/workspace"
import { renderDefaultConfig } from "./config"
import type { WorkspaceSession } from "./session"
import { createWorkspace, openWorkspace } from "./workspace"

const VARIANTS: CrashVariant[] = ["before", "partial", "after"]
const DAY = 24 * 60 * 60 * 1000
const PLACES = ["", ".napkid/archive/", ".napkid/trash/"]
const CONFIG = ".napkid/config.yaml"

type Operation = (session: WorkspaceSession) => Promise<unknown>
type Outside = (fs: MemoryFileSystem) => Promise<void>

function save(
  session: WorkspaceSession,
  change: (config: WorkspaceConfig) => void,
  extra: Partial<UpdateConfigRequest> = {},
) {
  const config = structuredClone(session.config())
  change(config)
  return session.updateConfig({
    config,
    seen: session.configVersion(),
    statusReplacements: {},
    priorityReplacements: {},
    unsaved: [],
    ...extra,
  })
}

function status(config: WorkspaceConfig, id: string) {
  const found = config.statuses.options.find((option) => option.id === id)
  if (found === undefined) {
    throw new Error(`No status "${id}".`)
  }
  return found
}

/**
 * A workspace with an issue in every place: 1 and 2 are in "todo" on the board, 3 in "backlog", 4 in
 * "done", 5 is archived and 6 is in the trash, both with the status "todo". Issue 2 was edited outside
 * the app since its last revision. `prepare` adds what a test needs before the operation it
 * interrupts, and `outside` what another program did after the app was closed.
 */
async function baseWorkspace(prepare?: Operation, outside?: Outside): Promise<MemoryFileSystem> {
  const environment = testEnvironment()
  const fs = createMemoryFileSystem({ now: () => environment.now() })
  expectOk(await createWorkspace(fs, environment, { name: "Crash" }))
  const session = expectOk(await openWorkspace(fs, environment))
  expectOk(await session.createIssue({ title: "One", status: "todo", priority: "high", tags: ["a", "b"] }))
  expectOk(await session.createIssue({ title: "Two", status: "todo", priority: "low" }))
  expectOk(await session.createIssue({ title: "Three" }))
  expectOk(await session.createIssue({ title: "Four", status: "done" }))
  expectOk(await session.createIssue({ title: "Five", status: "todo", priority: "high", tags: ["a"] }))
  expectOk(await session.createIssue({ title: "Six", status: "todo", priority: "high", tags: ["a"] }))
  expectOk(await session.archiveIssue(5))
  expectOk(await session.trashIssue({ id: 6, from: "board" }))
  await prepare?.(session)
  await session.close()
  await writeExternally(fs, "000002.md", (await readText(fs, "000002.md")).replace("Two", "Two, edited outside"))
  await outside?.(fs)
  return fs
}

interface SweepOptions {
  /** The issues the operation rewrites: for each, the newest revision must be the file. */
  readonly issues: readonly number[]
  readonly prepare?: Operation
  readonly outside?: Outside
}

interface Sweep {
  readonly points: number
  readonly outcomes: Set<"old" | "new">
  readonly oldState: Record<string, string>
  readonly newState: Record<string, string>
}

const below = (state: Record<string, string>, prefix: string): Record<string, string> =>
  Object.fromEntries(Object.entries(state).filter(([path]) => path.startsWith(prefix)))

/**
 * Crash-point enumeration (spec 18.3) for changes to the configuration: runs the operation once to
 * count the mutating filesystem calls, then again for every call and every way a crash can cut it
 * short. After each crash the workspace is opened by a new process, and everything in it must be the
 * complete old state or the complete new one: the configuration, its history, every issue file, and
 * every revision. The trash is the same in both.
 */
async function sweep(operation: Operation, options: SweepOptions): Promise<Sweep> {
  const base = await baseWorkspace(options.prepare, options.outside)
  const oldState = await snapshot(base)
  const time = Date.UTC(2026, 10, 13)
  const nextId = 7
  // The same seed for every run, so the new state of a crashed run can be compared byte for byte.
  const run = async (fs: ReturnType<typeof createFaultFileSystem>) => {
    const opened = await openWorkspace(fs, testEnvironment({ idSeed: 100, time }))
    if (opened.ok) {
      await operation(opened.data)
    }
  }
  const complete = base.clone()
  const counting = createFaultFileSystem(complete)
  await run(counting)
  const newState = await snapshot(complete)
  expect(newState).not.toEqual(oldState)
  // Spec 7.7: trash is never touched.
  expect(below(newState, ".napkid/trash/")).toEqual(below(oldState, ".napkid/trash/"))

  const outcomes = new Set<"old" | "new">()
  for (let mutation = 0; mutation < counting.mutations; mutation += 1) {
    for (const variant of VARIANTS) {
      const event = counting.log.find((entry) => entry.mutation === mutation)
      const label = `crash ${variant} mutating call ${mutation} (${event?.operation} ${event?.path})`
      const inner = base.clone()
      const fs = createFaultFileSystem(inner, { crash: { mutation, variant } })
      await run(fs)
      expect(fs.crashed, label).toBe(true)

      const next = () => testEnvironment({ processId: 200, idSeed: 5000 + mutation, time: time + DAY })
      let reopened = await openWorkspace(inner, next())
      if (!reopened.ok && reopened.error.code === "WORKSPACE_LOCKED") {
        // Only a crash while the lock file itself was being written (spec 10.8).
        expect(mutation, label).toBe(0)
        reopened = await openWorkspace(inner, next(), { confirmTakeover: "unreadable" })
      }
      expect(reopened.ok, `${label}: ${reopened.ok ? "" : reopened.error.message}`).toBe(true)
      if (!reopened.ok) {
        continue
      }
      const state = await snapshot(inner)
      const isOld = JSON.stringify(state) === JSON.stringify(oldState)
      expect(isOld || JSON.stringify(state) === JSON.stringify(newState), label).toBe(true)
      outcomes.add(isOld ? "old" : "new")

      // No debris: nothing staged and no journal (INV-5).
      expect(Object.keys(below(state, ".napkid/recovery/")), label).toEqual([])
      for (let id = 1; id < nextId; id += 1) {
        const name = `${String(id).padStart(6, "0")}.md`
        const found = PLACES.filter((place) => state[place + name] !== undefined)
        expect(found, `${label}: issue ${id}`).toHaveLength(1)
        // INV-6: where the app committed a change, the newest revision is the issue file.
        if (!isOld && options.issues.includes(id) && found[0] !== undefined) {
          const head = await readHead(inner, id)
          expect(head !== null && text(head.bytes), `${label}: issue ${id}`).toBe(state[found[0] + name])
        }
      }
      // What the session holds is what the files say, whichever state this is.
      expect(text(await inner.readFile(CONFIG)), label).toBe(state[CONFIG])
      const known = new Set(reopened.data.config().statuses.options.map((option) => option.id))
      expect(
        reopened.data.listActive().every((issue) => known.has(issue.status)),
        label,
      ).toBe(true)
      expect(reopened.data.problems(), label).toEqual([])
      // INV-8: the next issue never takes an ID that was in use.
      expect(expectOk(await reopened.data.createIssue({ title: "After the crash" })).id, label).toBe(nextId)
      await reopened.data.close()
    }
  }
  return { points: counting.mutations, outcomes, oldState, newState }
}

// A change to the configuration rewrites every issue it concerns, so one of these runs its operation
// a hundred times and more, and opens the workspace again after each. That takes a second or two on
// the development machine and more than the five seconds a test has by default on a busy runner.
// How long a sweep takes is not what it checks, so it has room.
describe("crash-point enumeration for changes to the configuration (spec 18.3, 7.7)", { timeout: 30_000 }, () => {
  it("INV-5 INV-6: deleting a status and a priority in use is all or nothing, across the board and the archive", async () => {
    const result = await sweep(
      (session) =>
        save(
          session,
          (config) => {
            config.statuses.options = config.statuses.options.filter((option) => option.id !== "todo")
            config.priorities.options = config.priorities.options.filter((option) => option.id !== "high")
          },
          { statusReplacements: { todo: "backlog" }, priorityReplacements: { high: null } },
        ),
      { issues: [1, 2, 5] },
    )
    expect(result.points).toBeGreaterThanOrEqual(30)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    // The two states the sweep allows: everything as it was, or every issue moved and the status gone.
    expect(result.oldState[CONFIG]).toContain("id: todo")
    expect(result.newState[CONFIG]).not.toContain("id: todo")
    for (const path of ["000001.md", "000002.md", ".napkid/archive/000005.md"]) {
      expect(result.oldState[path]).toMatch(/^status: todo$/m)
      expect(result.newState[path]).toMatch(/^status: backlog$/m)
    }
    expect(result.newState["000001.md"]).not.toMatch(/^priority/m)
    // The edit another program made is in the history before the change of the app (spec 9.3).
    expect(result.newState[".napkid/history/000002/000002.md"]).toContain("Two, edited outside")
    expect(result.newState[".napkid/history/000002/000002.md"]).toMatch(/^status: todo$/m)
    expect(result.newState[".napkid/history/000002/000003.md"]).toBe(result.newState["000002.md"])
    expect(result.newState[".napkid/trash/000006.md"]).toMatch(/^status: todo$/m)
    expect(result.newState[".napkid/config-history/000002.yaml"]).toBe(result.newState[CONFIG])
  })

  it("INV-5 INV-6: changing the category of a status is all or nothing", async () => {
    const result = await sweep(
      (session) =>
        save(session, (config) => {
          status(config, "todo").category = "completed"
        }),
      { issues: [1, 2, 5] },
    )
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    for (const path of ["000001.md", "000002.md", ".napkid/archive/000005.md"]) {
      expect(result.oldState[path]).not.toMatch(/^completed_at/m)
      expect(result.newState[path]).toMatch(/^completed_at: /m)
    }
    expect(result.newState[".napkid/trash/000006.md"]).not.toMatch(/^completed_at/m)
  })

  it("INV-5: a change that writes no issue file, and the snapshot that goes with it, are all or nothing", async () => {
    const result = await sweep(
      (session) =>
        save(session, (config) => {
          config.workspace.name = "Renamed"
        }),
      {
        issues: [],
        // With a limit of one, every new snapshot removes the one before it.
        prepare: (session) =>
          save(session, (config) => {
            config.configuration_history.max_revisions = 1
          }),
      },
    )
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    const snapshots = (state: Record<string, string>): string[] => Object.keys(below(state, ".napkid/config-history/"))
    expect(snapshots(result.oldState)).toEqual([
      ".napkid/config-history/000002.json",
      ".napkid/config-history/000002.yaml",
    ])
    expect(snapshots(result.newState)).toEqual([
      ".napkid/config-history/000003.json",
      ".napkid/config-history/000003.yaml",
    ])
    expect(result.newState[".napkid/config-history/000003.yaml"]).toBe(result.newState[CONFIG])
  })

  it("INV-5 INV-6: restoring a version that gives a status another category is all or nothing", async () => {
    const result = await sweep(
      (session) => session.restoreConfigRevision({ revision: 1, seen: session.configVersion(), unsaved: [] }),
      {
        issues: [1, 2, 5],
        prepare: (session) =>
          save(session, (config) => {
            status(config, "todo").category = "completed"
          }),
      },
    )
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(result.oldState["000001.md"]).toMatch(/^completed_at: /m)
    expect(result.newState["000001.md"]).not.toMatch(/^completed_at/m)
    expect(result.newState[CONFIG]).toBe(renderDefaultConfig("Crash"))
  })

  it("INV-5 INV-6: renaming a tag is all or nothing, across the board and the archive", async () => {
    const result = await sweep((session) => session.renameTag({ from: "a", to: "area", unsaved: [] }), {
      issues: [1, 5],
    })
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(result.newState["000001.md"]).toContain("  - area\n  - b\n")
    expect(result.newState[".napkid/archive/000005.md"]).toContain("  - area\n")
    expect(result.newState[".napkid/trash/000006.md"]).toContain("  - a\n")
    // No configuration change, so no snapshot (spec 7.7).
    expect(below(result.newState, ".napkid/config")).toEqual(below(result.oldState, ".napkid/config"))
  })

  it("INV-5: recording what another program made of config.yaml is finished by whichever process opens next", async () => {
    const result = await sweep(() => Promise.resolve(), {
      issues: [],
      outside: (fs) => writeExternally(fs, CONFIG, renderDefaultConfig("Edited outside")),
    })
    // Whoever opens the workspace records the configuration it finds: the old state does not survive an opening.
    expect([...result.outcomes]).toEqual(["new"])
    expect(result.newState[".napkid/config-history/000002.yaml"]).toBe(renderDefaultConfig("Edited outside"))
    expect(result.newState[CONFIG]).toBe(renderDefaultConfig("Edited outside"))
  })
})
