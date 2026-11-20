import { describe, expect, it } from "vitest"
import { readHead } from "../history/revisions"
import { type CrashVariant, createFaultFileSystem } from "../persistence/fault-file-system"
import { contentHash } from "../persistence/hash"
import { createMemoryFileSystem, type MemoryFileSystem } from "../persistence/memory-file-system"
import { bytes, text } from "../test-support/bytes"
import { expectOk, issueText, readText, snapshot, testEnvironment, writeExternally } from "../test-support/workspace"
import type { WorkspaceSession } from "./session"
import { createWorkspace, openWorkspace } from "./workspace"

const VARIANTS: CrashVariant[] = ["before", "partial", "after"]
const HAND_WRITTEN = "---\nid: 3\ntitle: By hand\nstatus: todo\nextra: kept\n---\n\nNotes.\n"

type Operation = (session: WorkspaceSession) => Promise<unknown>

/**
 * A workspace with two issues, one of them edited outside the app since its last revision, and a
 * hand-written one. `prepare` adds what a test needs to be there before the operation it interrupts.
 */
async function baseWorkspace(prepare?: Operation): Promise<MemoryFileSystem> {
  const environment = testEnvironment()
  const fs = createMemoryFileSystem({ now: () => environment.now() })
  expectOk(await createWorkspace(fs, environment, { name: "Crash" }))
  const session = expectOk(await openWorkspace(fs, environment))
  expectOk(await session.createIssue({ title: "One", description: "First text." }))
  expectOk(await session.createIssue({ title: "Two", priority: "low" }))
  await prepare?.(session)
  await session.close()
  await writeExternally(fs, "000002.md", (await readText(fs, "000002.md")).replace("Two", "Two, edited outside"))
  await writeExternally(fs, "000003.md", HAND_WRITTEN)
  return fs
}

interface Sweep {
  readonly points: number
  readonly outcomes: Set<"old" | "new">
}

/**
 * Crash-point enumeration (spec 18.3): runs the operation once to count the mutating filesystem calls,
 * then again for every call and every way a crash can cut it short. After each crash the workspace is
 * opened by a new process, and the result must be the complete old state or the complete new one.
 */
async function sweep(operation: Operation, issueId: number, prepare?: Operation): Promise<Sweep> {
  const base = await baseWorkspace(prepare)
  const oldState = await snapshot(base)
  // The same seed for every run: the IDs of transactions and locks are then the same, so the new state
  // of a crashed run can be compared with the new state of the complete one, byte for byte.
  const run = async (fs: ReturnType<typeof createFaultFileSystem>) => {
    const opened = await openWorkspace(fs, testEnvironment({ idSeed: 100, time: Date.UTC(2026, 10, 13) }))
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
      const label = `crash ${variant} mutating call ${mutation} (${counting.log.find((event) => event.mutation === mutation)?.operation})`
      const inner = base.clone()
      const fs = createFaultFileSystem(inner, { crash: { mutation, variant } })
      await run(fs)
      expect(fs.crashed, label).toBe(true)

      // A new process on the same computer: the lock of the dead one is stale (scenario O).
      const next = () => testEnvironment({ processId: 200, idSeed: 5000 + mutation, time: Date.UTC(2026, 10, 14) })
      let reopened = await openWorkspace(inner, next())
      if (!reopened.ok && reopened.error.code === "WORKSPACE_LOCKED") {
        // Only a crash while the lock file itself was being written: what is left of it names nobody,
        // so it is taken over only after the user confirmed (spec 10.8).
        expect(mutation, label).toBe(0)
        expect(reopened.error.details, label).toEqual({ holder: null, sameHost: false, takeoverToken: "unreadable" })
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

      // No debris: nothing staged, no journal, nothing half-written anywhere (INV-5).
      expect(Object.keys(await snapshot(inner, ".napkid/recovery")), label).toEqual([])
      // INV-6: where the app committed a change, the newest revision is the issue file.
      if (!isOld) {
        const head = await readHead(inner, issueId)
        expect(head !== null && text(head.bytes), label).toBe(state[`${String(issueId).padStart(6, "0")}.md`])
      }
      // INV-8: the next issue never takes an ID that is in use.
      const created = expectOk(await reopened.data.createIssue({ title: "After the crash" }))
      expect(created.id, label).toBe(isOld && issueId === 4 ? 4 : issueId === 4 ? 5 : 4)
      expect(reopened.data.problems(), label).toEqual([])
      await reopened.data.close()
    }
  }
  return { points: counting.mutations, outcomes }
}

describe("crash-point enumeration (spec 18.3, P9)", () => {
  it("INV-5 INV-6 INV-8 creating an issue is all or nothing", async () => {
    const result = await sweep((session) => session.createIssue({ title: "New", tags: ["a"], description: "Text." }), 4)
    expect(result.points).toBeGreaterThanOrEqual(14)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-6 changing a field is all or nothing", async () => {
    const result = await sweep(
      (session) => session.applyChange(1, { type: "set-title", value: "Renamed", seen: "One" }),
      1,
    )
    expect(result.points).toBeGreaterThanOrEqual(12)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("scenario M: a crash at every step of a description save leaves the old or the new state, never a mixture", async () => {
    const result = await sweep(
      (session) =>
        session.applyChange(1, {
          type: "set-description",
          text: "Second text.\n\n```\ncode\n```",
          baseHash: contentHash("First text."),
        }),
      1,
    )
    expect(result.points).toBeGreaterThanOrEqual(12)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-6 a change that first records an external edit is all or nothing", async () => {
    const result = await sweep(
      (session) => session.applyChange(2, { type: "set-priority", value: "high", seen: "low" }),
      2,
    )
    expect(result.points).toBeGreaterThanOrEqual(16)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-6 the first change of a hand-written file is all or nothing", async () => {
    const result = await sweep(
      (session) => session.applyChange(3, { type: "set-status", value: "done", seen: "todo" }),
      3,
    )
    expect(result.points).toBeGreaterThanOrEqual(16)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-6 a move that rebalances a column is all or nothing for every file it rewrites", async () => {
    // Issue 3 is hand-written and has no rank, so putting issue 1 in front of it gives both a rank.
    const result = await sweep(
      (session) =>
        session.moveIssue(1, { status: "todo", previousId: null, nextId: 3, seen: { status: "backlog", rank: "V" } }),
      1,
    )
    expect(result.points).toBeGreaterThanOrEqual(22)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-6 adding an update is all or nothing", async () => {
    const result = await sweep((session) => session.applyChange(1, { type: "add-update", text: "An update." }), 1)
    expect(result.points).toBeGreaterThanOrEqual(12)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-6 editing, deleting, and restoring an update are each all or nothing", async () => {
    const withUpdate: Operation = async (session) => {
      expectOk(await session.applyChange(1, { type: "add-update", text: "An update." }))
    }
    const seen = async (session: WorkspaceSession) => {
      const update = expectOk(await session.getIssue(1)).updates[0]
      if (update === undefined) {
        throw new Error("The issue has no update.")
      }
      return { updateId: update.id, seenHash: update.hash }
    }

    const edited = await sweep(
      async (session) => session.applyChange(1, { type: "edit-update", text: "Reworded.", ...(await seen(session)) }),
      1,
      withUpdate,
    )
    expect(edited.points).toBeGreaterThanOrEqual(12)
    expect([...edited.outcomes].sort()).toEqual(["new", "old"])

    const deleted = await sweep(
      async (session) => session.applyChange(1, { type: "delete-update", ...(await seen(session)) }),
      1,
      withUpdate,
    )
    expect(deleted.points).toBeGreaterThanOrEqual(12)
    expect([...deleted.outcomes].sort()).toEqual(["new", "old"])

    // The text of a deleted update is in the history alone: a crash while it is put back must not cost it.
    const restored = await sweep(
      async (session) => session.applyChange(1, { type: "restore-update", ...(await seen(session)) }),
      1,
      async (session) => {
        await withUpdate(session)
        expectOk(await session.applyChange(1, { type: "delete-update", ...(await seen(session)) }))
      },
    )
    expect(restored.points).toBeGreaterThanOrEqual(12)
    expect([...restored.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-6 restoring a revision is all or nothing, and no earlier revision is touched", async () => {
    const result = await sweep(
      async (session) => {
        const current = expectOk(await session.getIssue(1))
        await session.restoreRevision({ id: 1, revision: 1, seenVersion: current.version })
      },
      1,
      async (session) => {
        expectOk(await session.applyChange(1, { type: "set-title", value: "Renamed", seen: "One" }))
        expectOk(await session.applyChange(1, { type: "add-update", text: "An update." }))
        expectOk(
          await session.applyChange(1, {
            type: "set-description",
            text: "Second text.",
            baseHash: contentHash("First text."),
          }),
        )
      },
    )
    expect(result.points).toBeGreaterThanOrEqual(12)
    expect([...result.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 INV-9 an attachment is there whole or not at all, and the issue is untouched either way", async () => {
    const added = await sweep(
      (session) => session.importAttachment(1, { name: "shot.png", data: bytes("an image") }),
      1,
    )
    expect(added.points).toBeGreaterThanOrEqual(3)
    expect([...added.outcomes].sort()).toEqual(["new", "old"])

    // A second file under a name that is taken: the first one is never the price of a crash.
    const second = await sweep(
      (session) => session.importAttachment(1, { name: "shot.png", data: bytes("another") }),
      1,
      async (session) => {
        expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("an image") }))
      },
    )
    expect([...second.outcomes].sort()).toEqual(["new", "old"])

    const removed = await sweep(
      (session) => session.deleteAttachment(1, "shot.png"),
      1,
      async (session) => {
        expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("an image") }))
      },
    )
    expect([...removed.outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 opening a workspace can be interrupted at any point and repeated", async () => {
    const base = await baseWorkspace()
    await base.remove(".napkid/state.json")
    await base.makeDir(".napkid/recovery/transactions/never-committed")
    await base.makeDir(".napkid/recovery/staging")
    await writeExternally(base, ".napkid/recovery/staging/x.tmp", "left behind")
    const counting = createFaultFileSystem(base.clone())
    expectOk(await openWorkspace(counting, testEnvironment({ idSeed: 100 })))
    expect(counting.mutations).toBeGreaterThanOrEqual(6)
    for (let mutation = 0; mutation < counting.mutations; mutation += 1) {
      for (const variant of VARIANTS) {
        const inner = base.clone()
        await openWorkspace(
          createFaultFileSystem(inner, { crash: { mutation, variant } }),
          testEnvironment({ idSeed: 100 }),
        )
        const reopened = await openWorkspace(inner, testEnvironment({ processId: 200, idSeed: 5000 }))
        if (!reopened.ok) {
          // A lock file cut short by the crash cannot be read; that needs a confirmed takeover.
          expect(reopened.error.code).toBe("WORKSPACE_LOCKED")
          expect(reopened.error.details).toMatchObject({ holder: null, takeoverToken: "unreadable" })
          expectOk(
            await openWorkspace(inner, testEnvironment({ processId: 200, idSeed: 6000 }), {
              confirmTakeover: "unreadable",
            }),
          )
        }
        const files = await snapshot(inner)
        expect(Object.keys(files).filter((path) => path.startsWith(".napkid/recovery/"))).toEqual([])
        expect(JSON.parse(files[".napkid/state.json"] ?? "{}").next_id).toBe(4)
        expect(files["000003.md"]).toBe(HAND_WRITTEN)
      }
    }
  })
})

describe("issue files after a crashed run", () => {
  it("fixtures used here are what they claim to be", async () => {
    const base = await baseWorkspace()
    const session = expectOk(await openWorkspace(base, testEnvironment({ idSeed: 100 })))
    expect(session.listActive().map((issue) => [issue.id, issue.title])).toEqual([
      [2, "Two, edited outside"],
      [1, "One"],
      [3, "By hand"],
    ])
    expect(issueText(9)).toContain("id: 9")
  })
})
