import { describe, expect, it } from "vitest"
import { readHead } from "../history/revisions"
import { type CrashVariant, createFaultFileSystem } from "../persistence/fault-file-system"
import { createMemoryFileSystem, type MemoryFileSystem } from "../persistence/memory-file-system"
import { bytes, text } from "../test-support/bytes"
import { expectError, expectOk, readText, snapshot, testEnvironment, writeExternally } from "../test-support/workspace"
import type { WorkspaceSession } from "./session"
import { createWorkspace, openWorkspace } from "./workspace"

const VARIANTS: CrashVariant[] = ["before", "partial", "after"]
const DAY = 24 * 60 * 60 * 1000
const HASH = `sha256:${"a".repeat(64)}`
const HAND_WRITTEN = (id: number): string =>
  `---\nid: ${id}\ntitle: By hand ${id}\nstatus: todo\nextra: kept\n---\n\nNotes.\n`
const PLACES = ["", ".napkid/archive/", ".napkid/trash/"]

type Operation = (session: WorkspaceSession) => Promise<unknown>
type Outside = (fs: MemoryFileSystem) => Promise<void>

/**
 * A workspace with three issues: one with two attachments and a description that refers to one of
 * them, one that was edited outside the app since its last revision, and a completed one. `prepare`
 * adds what a test needs to be there before the operation it interrupts, and `outside` what another
 * program did after the app was closed.
 */
async function baseWorkspace(prepare?: Operation, outside?: Outside): Promise<MemoryFileSystem> {
  const environment = testEnvironment()
  const fs = createMemoryFileSystem({ now: () => environment.now() })
  expectOk(await createWorkspace(fs, environment, { name: "Crash" }))
  const session = expectOk(await openWorkspace(fs, environment))
  expectOk(await session.createIssue({ title: "One", description: "See ![shot](attachments/000001/shot.png)." }))
  expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("PNG bytes") }))
  expectOk(await session.importAttachment(1, { name: "notes.txt", data: bytes("Some notes") }))
  expectOk(await session.createIssue({ title: "Two", priority: "low" }))
  expectOk(await session.createIssue({ title: "Three", status: "done" }))
  await prepare?.(session)
  await session.close()
  if ((await fs.stat("000002.md")) !== null) {
    await writeExternally(fs, "000002.md", (await readText(fs, "000002.md")).replace("Two", "Two, edited outside"))
  }
  await outside?.(fs)
  return fs
}

interface SweepOptions {
  /** The issues the operation commits a change to: for each, the newest revision must be the file. */
  readonly issues: readonly number[]
  readonly prepare?: Operation
  readonly outside?: Outside
  /** How far the clock of the interrupted process is ahead of the workspace's last change. */
  readonly later?: number
  /** The ID the first issue after the crash must get. 4 unless the test adds issues. */
  readonly nextId?: number
}

interface Sweep {
  readonly points: number
  readonly outcomes: Set<"old" | "new">
  readonly oldState: Record<string, string>
  readonly newState: Record<string, string>
}

/**
 * Crash-point enumeration (spec 18.3) for the lifecycle: runs the operation once to count the mutating
 * filesystem calls, then again for every call and every way a crash can cut it short. After each
 * crash the workspace is opened by a new process, and everything in it, the attachments, the history,
 * the archive, and the trash included, must be the complete old state or the complete new one.
 */
async function sweep(operation: Operation, options: SweepOptions): Promise<Sweep> {
  const base = await baseWorkspace(options.prepare, options.outside)
  const oldState = await snapshot(base)
  const time = Date.UTC(2026, 10, 13) + (options.later ?? 0)
  const nextId = options.nextId ?? 4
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

      // No debris: nothing staged and no journal (INV-5). Drafts live below the same folder and stay.
      const recovery = Object.keys(await snapshot(inner, ".napkid/recovery"))
      expect(
        recovery.filter((path) => !path.startsWith(".napkid/recovery/drafts/")),
        label,
      ).toEqual([])
      // Every issue is in one place only, whichever state this is.
      for (let id = 1; id < nextId; id += 1) {
        const name = `${String(id).padStart(6, "0")}.md`
        const found = PLACES.filter((place) => state[place + name] !== undefined)
        expect(found.length, `${label}: issue ${id}`).toBeLessThanOrEqual(1)
        // INV-6: where the app committed a change, the newest revision is the issue file.
        if (!isOld && options.issues.includes(id) && found[0] !== undefined) {
          const head = await readHead(inner, id)
          expect(head !== null && text(head.bytes), `${label}: issue ${id}`).toBe(state[found[0] + name])
        }
      }
      // INV-8: the next issue never takes an ID that was in use, not even a deleted one.
      const created = expectOk(await reopened.data.createIssue({ title: "After the crash" }))
      expect(created.id, label).toBe(nextId)
      expect(reopened.data.problems(), label).toEqual([])
      await reopened.data.close()
    }
  }
  return { points: counting.mutations, outcomes, oldState, newState }
}

const paths = (state: Record<string, string>, prefix: string): string[] =>
  Object.keys(state).filter((path) => path.startsWith(prefix))

describe("crash-point enumeration for the lifecycle (spec 18.3, 8.7 to 8.11)", () => {
  it("scenario F, INV-5 INV-6: archiving an issue with attachments is all or nothing, attachments included", async () => {
    const result = await sweep((session) => session.archiveIssue(1), { issues: [1] })
    expect(result.points).toBeGreaterThanOrEqual(14)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    // The two states the sweep allows: everything on the board, or everything in the archive.
    expect(paths(result.oldState, "attachments/000001/")).toHaveLength(2)
    expect(paths(result.oldState, ".napkid/archive/")).toEqual([])
    expect(paths(result.newState, "attachments/000001/")).toEqual([])
    expect(paths(result.newState, ".napkid/archive/").sort()).toEqual([
      ".napkid/archive/000001.md",
      ".napkid/archive/attachments/000001/notes.txt",
      ".napkid/archive/attachments/000001/shot.png",
    ])
  })

  it("INV-5 INV-6 archiving a file that was edited outside first records the edit, all or nothing", async () => {
    const result = await sweep((session) => session.archiveIssue(2), { issues: [2] })
    expect(result.points).toBeGreaterThanOrEqual(16)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(result.newState[".napkid/archive/000002.md"]).toContain("Two, edited outside")
    expect(paths(result.newState, ".napkid/history/000002/")).toHaveLength(6)
  })

  it("INV-5 INV-6 unarchiving is all or nothing", async () => {
    const result = await sweep((session) => session.unarchiveIssue({ id: 1 }), {
      issues: [1],
      prepare: async (session) => {
        expectOk(await session.archiveIssue(1))
      },
    })
    expect(result.points).toBeGreaterThanOrEqual(14)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(paths(result.newState, "attachments/000001/")).toHaveLength(2)
    expect(paths(result.newState, ".napkid/archive/")).toEqual([])
  })

  it("INV-5 INV-6 an issue that comes back to a column that must be re-ranked takes its neighbors along or not at all", async () => {
    // Issue 5 took the rank that issue 4 has in the archive, and issue 6 is hand-written and has none.
    // So issue 4 goes to the top of a column that has to be given new ranks.
    const result = await sweep((session) => session.unarchiveIssue({ id: 4 }), {
      issues: [4, 5, 6],
      prepare: async (session) => {
        expectOk(await session.createIssue({ title: "Four", status: "todo" }))
        expectOk(await session.archiveIssue(4))
        expectOk(await session.createIssue({ title: "Five", status: "todo" }))
      },
      outside: (fs) => writeExternally(fs, "000006.md", HAND_WRITTEN(6)),
      nextId: 7,
    })
    expect(result.points).toBeGreaterThanOrEqual(18)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(result.oldState["000006.md"]).toBe(HAND_WRITTEN(6))
    expect(result.newState["000006.md"]).toMatch(/^rank: /m)
    expect(result.newState["000004.md"]).toMatch(/^unarchived_at: /m)
  })

  it("INV-5 INV-6 moving to the trash is all or nothing, from the board and from the archive", async () => {
    const fromBoard = await sweep((session) => session.trashIssue({ id: 1, from: "board" }), { issues: [1] })
    expect(fromBoard.points).toBeGreaterThanOrEqual(14)
    expect([...fromBoard.outcomes].sort()).toEqual(["new", "old"])
    expect(paths(fromBoard.newState, ".napkid/trash/")).toHaveLength(3)

    const fromArchive = await sweep((session) => session.trashIssue({ id: 1, from: "archive" }), {
      issues: [1],
      prepare: async (session) => {
        expectOk(await session.archiveIssue(1))
      },
    })
    expect([...fromArchive.outcomes].sort()).toEqual(["new", "old"])
    expect(paths(fromArchive.newState, ".napkid/archive/")).toEqual([])
    expect(paths(fromArchive.newState, ".napkid/trash/")).toHaveLength(3)
  })

  it("INV-5 INV-6 restoring from the trash is all or nothing", async () => {
    const result = await sweep((session) => session.restoreFromTrash({ id: 1 }), {
      issues: [1],
      prepare: async (session) => {
        expectOk(await session.archiveIssue(1))
        expectOk(await session.trashIssue({ id: 1, from: "archive" }))
      },
    })
    expect(result.points).toBeGreaterThanOrEqual(14)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(result.newState["000001.md"]).toContain("restored_at")
    expect(paths(result.newState, ".napkid/trash/")).toEqual([])
  })

  it("INV-5 INV-9 a permanent deletion is completed after a crash, never half done (spec 8.11)", async () => {
    const result = await sweep((session) => session.deletePermanently(1), {
      issues: [],
      prepare: async (session) => {
        expectOk(await session.saveDraft({ issueId: 1, type: "description", baseHash: HASH, text: "A draft" }))
        expectOk(await session.saveDraft({ issueId: 2, type: "description", baseHash: HASH, text: "Of another" }))
        expectOk(await session.trashIssue({ id: 1, from: "board" }))
      },
    })
    expect(result.points).toBeGreaterThanOrEqual(8)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    const ofIssue = (state: Record<string, string>): string[] =>
      Object.keys(state).filter(
        (path) =>
          path.startsWith(".napkid/trash/") ||
          path.startsWith(".napkid/history/000001/") ||
          path.startsWith(".napkid/recovery/drafts/000001-"),
      )
    expect(ofIssue(result.oldState)).toHaveLength(8)
    expect(ofIssue(result.newState)).toEqual([])
    // What is not of that issue is the same in both states: the draft of the other issue among it.
    expect(result.newState[".napkid/recovery/drafts/000002-description.json"]).toBeDefined()
  })

  it("INV-5 emptying the trash is all or nothing for everything in it", async () => {
    const result = await sweep((session) => session.emptyTrash(), {
      issues: [],
      prepare: async (session) => {
        expectOk(await session.trashIssue({ id: 1, from: "board" }))
        expectOk(await session.trashIssue({ id: 3, from: "board" }))
      },
    })
    expect(result.points).toBeGreaterThanOrEqual(8)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(paths(result.oldState, ".napkid/trash/")).toHaveLength(4)
    expect(paths(result.newState, ".napkid/trash/")).toEqual([])
    expect(paths(result.newState, ".napkid/history/").every((path) => path.includes("/000002/"))).toBe(true)
  })

  it("INV-5 INV-6 an automatic archive is an archive like any other: all or nothing", async () => {
    const result = await sweep((session) => session.archiveCompleted({ unsaved: [] }), {
      issues: [3],
      later: 31 * DAY,
    })
    expect(result.points).toBeGreaterThanOrEqual(10)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
    expect(result.newState[".napkid/archive/000003.md"]).toContain("archived_at")
    expect(JSON.parse(result.newState[".napkid/history/000003/000002.json"] ?? "{}").source).toBe("automatic")
  })
})

describe("scenario F: a crash while archiving an issue with attachments (spec 10.5)", () => {
  /** Stops the process right after the commit point of archiving issue 1: the journal exists, no step has run. */
  async function crashedAfterCommit(): Promise<MemoryFileSystem> {
    const base = await baseWorkspace()
    const counting = createFaultFileSystem(base.clone())
    const first = expectOk(await openWorkspace(counting, testEnvironment({ idSeed: 100 })))
    expectOk(await first.archiveIssue(1))
    const journal = counting.log.find(
      (event) => event.operation === "rename" && /transactions\/[^/]+\.json$/.test(event.to ?? ""),
    )
    if (journal?.mutation === undefined) {
      throw new Error("The journal was never written.")
    }
    const fs = createFaultFileSystem(base, { crash: { mutation: journal.mutation, variant: "after" } })
    const opened = expectOk(await openWorkspace(fs, testEnvironment({ idSeed: 100 })))
    await opened.archiveIssue(1)
    expect(fs.crashed).toBe(true)
    return base
  }

  it("detects the unfinished work when the workspace is opened, and finishes it before anything can be edited", async () => {
    const fs = await crashedAfterCommit()
    // The crash left the issue on the board and a journal that says where it was going.
    const left = await snapshot(fs)
    expect(left["000001.md"]).toBeDefined()
    expect(Object.keys(left).some((path) => /recovery\/transactions\/[^/]+\.json$/.test(path))).toBe(true)

    const environment = testEnvironment({ processId: 200, idSeed: 5000 })
    const session = expectOk(await openWorkspace(fs, environment))
    expect(environment.logs.some((line) => line.includes("Completed the interrupted operation"))).toBe(true)
    const files = await snapshot(fs)
    expect(files["000001.md"]).toBeUndefined()
    expect(files[".napkid/archive/000001.md"]).toContain("archived_at")
    expect(files[".napkid/archive/attachments/000001/shot.png"]).toBe("PNG bytes")
    expect(files[".napkid/archive/attachments/000001/notes.txt"]).toBe("Some notes")
    expect(session.listActive().map((issue) => issue.id)).not.toContain(1)
    expect(expectOk(await session.listStored("archive")).map((row) => row.id)).toEqual([1])
  })

  it("stays closed for editing when the work cannot be finished, and loses neither the issue nor its attachments", async () => {
    const fs = await crashedAfterCommit()
    // Another program changes the issue file before the app comes back: the step that would remove it
    // no longer finds what it expects.
    await writeExternally(fs, "000001.md", (await readText(fs, "000001.md")).replace("One", "One, edited meanwhile"))

    const refused = expectError(
      await openWorkspace(fs, testEnvironment({ processId: 200, idSeed: 5000 })),
      "WORKSPACE_RECOVERY_REQUIRED",
    )
    expect(refused.details).toMatchObject({ operation: "Archive issue 1", reason: "unexpected-state" })
    const files = await snapshot(fs)
    expect(files["000001.md"]).toContain("One, edited meanwhile")
    expect(files[".napkid/archive/000001.md"]).toContain('title: "One"')
    expect(files["attachments/000001/shot.png"]).toBe("PNG bytes")
    expect(files["attachments/000001/notes.txt"]).toBe("Some notes")

    // Giving up on the operation keeps the current files and puts the rest aside (spec 10.5). The
    // issue is then there twice, which the workspace says instead of choosing one.
    // The details of this error are the transaction that waits (spec 10.5); the envelope types them as unknown.
    const details = refused.details as { id: string }
    const session = expectOk(
      await openWorkspace(fs, testEnvironment({ processId: 200, idSeed: 6000 }), { setAside: details.id }),
    )
    expect(session.problems().map((problem) => [problem.path, problem.code])).toEqual([["000001.md", "duplicate-id"]])
    const after = await snapshot(fs)
    expect(after["000001.md"]).toContain("One, edited meanwhile")
    expect(after[".napkid/archive/000001.md"]).toContain('title: "One"')
    expect(after["attachments/000001/shot.png"]).toBe("PNG bytes")
  })
})

describe("the fixture of these sweeps", () => {
  it("is what it claims to be", async () => {
    const base = await baseWorkspace(
      async (session) => {
        expectOk(await session.createIssue({ title: "Four", status: "todo" }))
      },
      (fs) => writeExternally(fs, "000005.md", HAND_WRITTEN(5)),
    )
    const session = expectOk(await openWorkspace(base, testEnvironment({ idSeed: 100 })))
    expect(session.listActive().map((issue) => [issue.id, issue.title, issue.rank !== null])).toEqual([
      [2, "Two, edited outside", true],
      [1, "One", true],
      [5, "By hand 5", false],
      [4, "Four", true],
      [3, "Three", true],
    ])
  })
})
