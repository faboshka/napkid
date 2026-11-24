import { describe, expect, it } from "vitest"
import { CoreError } from "../errors/core-error"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import { FileSystemError } from "../persistence/file-system"
import { createMemoryFileSystem } from "../persistence/memory-file-system"
import { readText, testEnvironment, writeExternally } from "../test-support/workspace"
import { acquireLock, judgeLock, LOCK_FRESH_MS, type LockRecord, type WorkspaceLockedDetails } from "./lock"

const LOCK = ".napkid/lock"

async function workspace() {
  const fs = createMemoryFileSystem()
  await fs.makeDir(".napkid")
  return fs
}

async function locked(action: Promise<unknown>): Promise<WorkspaceLockedDetails> {
  const error = await action.then(
    () => null,
    (thrown: unknown) => thrown,
  )
  expect(error).toBeInstanceOf(CoreError)
  expect((error as CoreError).code).toBe("WORKSPACE_LOCKED")
  return (error as CoreError).details as WorkspaceLockedDetails
}

describe("workspace lock (spec 10.8, P5)", () => {
  it("INV-14 writes a lock that names its holder", async () => {
    const fs = await workspace()
    const environment = testEnvironment()
    const lock = await acquireLock(fs, environment)
    expect(JSON.parse(await readText(fs, LOCK))).toEqual({
      format: 1,
      instance_id: lock.instanceId,
      host: "test-host",
      pid: 100,
      app_version: "0.0.0-test",
      acquired_at: "2026-11-12T09:00:00Z",
      refreshed_at: "2026-11-12T09:00:00Z",
    })
  })

  it("judges an existing lock by the table of spec 10.8", () => {
    const environment = testEnvironment()
    const record = (host: string, pid: number, ageMs: number): LockRecord => ({
      format: 1,
      instance_id: "x",
      host,
      pid,
      app_version: "1",
      acquired_at: "",
      refreshed_at: new Date(environment.now() - ageMs).toISOString(),
    })
    environment.alive.add(200)
    expect(judgeLock(record("test-host", 300, 0), environment)).toEqual({ kind: "stale" })
    expect(judgeLock(record("test-host", 300, LOCK_FRESH_MS * 10), environment)).toEqual({ kind: "stale" })
    expect(judgeLock(record("test-host", 200, 5_000), environment)).toEqual({ kind: "held" })
    expect(judgeLock(record("other-host", 300, LOCK_FRESH_MS - 1), environment)).toEqual({ kind: "held" })
    expect(judgeLock(record("other-host", 300, LOCK_FRESH_MS), environment)).toEqual({ kind: "unknown" })
    // Not in the table: a process with that ID runs, but nothing refreshed the lock for a minute.
    expect(judgeLock(record("test-host", 200, LOCK_FRESH_MS), environment)).toEqual({ kind: "unknown" })
    expect(judgeLock({ ...record("other-host", 1, 0), refreshed_at: "garbage" }, environment)).toEqual({
      kind: "unknown",
    })
    expect(judgeLock(null, environment)).toEqual({ kind: "unknown" })
  })

  it("INV-14 refuses a workspace that a running instance on this computer holds", async () => {
    const fs = await workspace()
    await acquireLock(fs, testEnvironment({ processId: 100 }))
    const second = testEnvironment({ processId: 200, idSeed: 50 })
    second.alive.add(100)
    const details = await locked(acquireLock(fs, second))
    expect(details).toEqual({
      holder: {
        host: "test-host",
        processId: 100,
        appVersion: "0.0.0-test",
        acquiredAt: "2026-11-12T09:00:00Z",
        refreshedAt: "2026-11-12T09:00:00Z",
      },
      sameHost: true,
    })
    expect(JSON.parse(await readText(fs, LOCK)).pid).toBe(100)
  })

  it("scenario O: takes over the lock of a process that is gone, and says so in the log", async () => {
    const fs = await workspace()
    await acquireLock(fs, testEnvironment({ processId: 100 }))
    const second = testEnvironment({ processId: 200, idSeed: 50 })
    const lock = await acquireLock(fs, second)
    expect(JSON.parse(await readText(fs, LOCK))).toMatchObject({ pid: 200, instance_id: lock.instanceId })
    expect(second.logs).toEqual(["warn: Took over the lock of process 100, which is no longer running."])
    await lock.verify()
  })

  it("refuses a lock that another computer refreshed recently, and offers a takeover once it is old", async () => {
    const fs = await workspace()
    await acquireLock(fs, testEnvironment({ hostName: "laptop" }))
    const here = testEnvironment({ idSeed: 50 })
    expect(await locked(acquireLock(fs, here))).toMatchObject({ sameHost: false, holder: { host: "laptop" } })
    expect("takeoverToken" in (await locked(acquireLock(fs, here)))).toBe(false)

    here.advance(LOCK_FRESH_MS)
    const details = await locked(acquireLock(fs, here))
    expect(details.takeoverToken).toBe("00000000-0000-4000-8000-000000000001")
    await locked(acquireLock(fs, here, { confirmTakeover: "some other lock" }))
    const lock = await acquireLock(fs, here, { confirmTakeover: details.takeoverToken as string })
    expect(JSON.parse(await readText(fs, LOCK))).toMatchObject({ host: "test-host", instance_id: lock.instanceId })
    expect(here.logs.at(-1)).toBe("warn: Took over the workspace lock after confirmation by the user.")
  })

  it("asks before taking over a lock it cannot read", async () => {
    const fs = await workspace()
    await writeExternally(fs, LOCK, "{ half a lo")
    const environment = testEnvironment()
    const details = await locked(acquireLock(fs, environment))
    expect(details).toEqual({ holder: null, sameHost: false, takeoverToken: "unreadable" })
    await acquireLock(fs, environment, { confirmTakeover: "unreadable" })
    expect(JSON.parse(await readText(fs, LOCK)).pid).toBe(100)
  })

  it("refreshes the lock, and notices when it has been taken over or removed", async () => {
    const fs = await workspace()
    const first = testEnvironment({ processId: 100 })
    const lock = await acquireLock(fs, first)
    first.advance(10_000)
    await lock.refresh()
    expect(JSON.parse(await readText(fs, LOCK))).toMatchObject({
      acquired_at: "2026-11-12T09:00:00Z",
      refreshed_at: "2026-11-12T09:00:10Z",
    })

    const taker = await acquireLock(fs, testEnvironment({ processId: 200, idSeed: 50 }))
    await expect(lock.verify()).rejects.toMatchObject({ code: "WORKSPACE_LOCK_LOST" })
    await expect(lock.refresh()).rejects.toMatchObject({ code: "WORKSPACE_LOCK_LOST" })
    await lock.release()
    expect(JSON.parse(await readText(fs, LOCK)).instance_id).toBe(taker.instanceId)

    await fs.remove(LOCK)
    await expect(taker.verify()).rejects.toMatchObject({ code: "WORKSPACE_LOCK_LOST" })
    await taker.release()
  })

  it("releases the lock so the next instance simply takes it", async () => {
    const fs = await workspace()
    const lock = await acquireLock(fs, testEnvironment())
    await lock.release()
    expect(await fs.stat(LOCK)).toBeNull()
    const environment = testEnvironment({ idSeed: 50 })
    await acquireLock(fs, environment)
    expect(environment.logs).toEqual([])
  })

  it("loses to an instance that takes the lock over at the same moment", async () => {
    const inner = await workspace()
    await acquireLock(inner, testEnvironment({ processId: 100 }))
    const rival = testEnvironment({ processId: 300, idSeed: 90 })
    let interfered = false
    const fs = createFaultFileSystem(inner, {
      intercept: async (event) => {
        // Right after this instance has put its record in place, the rival replaces it.
        if (event.operation === "readFile" && inner !== undefined && !interfered && fs.mutations >= 4) {
          interfered = true
          await acquireLock(inner, rival)
        }
      },
    })
    const details = await locked(acquireLock(fs, testEnvironment({ processId: 200, idSeed: 50 })))
    expect(details).toEqual({ holder: null, sameHost: true })
    expect(JSON.parse(await readText(inner, LOCK)).pid).toBe(300)
  })

  it("tries again when the lock disappears between two looks, and gives up if it keeps changing", async () => {
    const inner = await workspace()
    await writeExternally(inner, LOCK, "x")
    let removed = false
    const fs = createFaultFileSystem(inner, {
      intercept: async (event) => {
        if (event.operation === "readFile" && !removed) {
          removed = true
          await inner.remove(LOCK)
        }
      },
    })
    await acquireLock(fs, testEnvironment())
    expect(JSON.parse(await readText(inner, LOCK)).pid).toBe(100)

    const flapping = createFaultFileSystem(await workspace(), {
      failures: [
        { operation: "createExclusive", path: LOCK, reason: "already-exists" },
        { operation: "readFile", path: LOCK, reason: "not-found" },
      ],
    })
    expect(await locked(acquireLock(flapping, testEnvironment()))).toEqual({ holder: null, sameHost: true })
  })

  it("reports other failures as they are", async () => {
    const denied = createFaultFileSystem(await workspace(), { failures: [{ path: LOCK, reason: "permission-denied" }] })
    await expect(acquireLock(denied, testEnvironment())).rejects.toMatchObject({ reason: "permission-denied" })
    const inner = await workspace()
    await writeExternally(inner, LOCK, "x")
    const unreadable = createFaultFileSystem(inner, {
      failures: [{ operation: "readFile", reason: "permission-denied" }],
    })
    await expect(acquireLock(unreadable, testEnvironment())).rejects.toMatchObject({ reason: "permission-denied" })
  })
})

describe("a lock of this napkid's own (spec 10.8)", () => {
  const record = (instance: string, host: string, pid: number, ageMs: number, now: number): LockRecord => ({
    format: 1,
    instance_id: instance,
    host,
    pid,
    app_version: "1",
    acquired_at: "",
    refreshed_at: new Date(now - ageMs).toISOString(),
  })

  it("judges a lock that this process held and let go of as its own, whatever its age", () => {
    const environment = testEnvironment()
    const now = environment.now()
    const former = new Set(["mine"])
    expect(judgeLock(record("mine", "test-host", 100, 0, now), environment, former)).toEqual({ kind: "own" })
    expect(judgeLock(record("mine", "test-host", 100, LOCK_FRESH_MS * 10, now), environment, former)).toEqual({
      kind: "own",
    })
    // Another instance of this very process may still be at work: the ordinary rules.
    expect(judgeLock(record("other", "test-host", 100, 0, now), environment, former)).toEqual({ kind: "held" })
    // The ID alone is not enough: the lock has to name this process on this computer.
    environment.alive.add(200)
    expect(judgeLock(record("mine", "test-host", 200, 0, now), environment, former)).toEqual({ kind: "held" })
    expect(judgeLock(record("mine", "other-host", 100, 0, now), environment, former)).toEqual({ kind: "held" })
    // A process that remembers nothing has no lock of its own.
    expect(judgeLock(record("mine", "test-host", 100, 0, now), environment)).toEqual({ kind: "held" })
    expect(judgeLock(record("mine", "test-host", 100, 0, now), environment, new Set())).toEqual({ kind: "held" })
  })

  it("INV-14 takes back the lock it left in a folder that went away, without asking, and says so in the log", async () => {
    const fs = await workspace()
    const environment = testEnvironment()
    const formerLocks = new Set<string>()
    const first = await acquireLock(fs, environment, { formerLocks })
    const left = await readText(fs, LOCK)
    // The folder went away under the instance, so it could not remove its lock. Then the folder is back.
    await fs.remove(LOCK)
    await first.release()
    await writeExternally(fs, LOCK, left)

    const second = await acquireLock(fs, environment, { formerLocks })
    expect(second.instanceId).not.toBe(first.instanceId)
    expect(JSON.parse(await readText(fs, LOCK))).toMatchObject({ pid: 100, instance_id: second.instanceId })
    expect(environment.logs).toEqual(["warn: Took back the lock that this napkid had left on the workspace."])
    await second.verify()
  })

  it("takes back the lock in a copy of a folder that was made while it was open", async () => {
    const original = await workspace()
    const environment = testEnvironment()
    const formerLocks = new Set<string>()
    const first = await acquireLock(original, environment, { formerLocks })
    const copy = await workspace()
    await writeExternally(copy, LOCK, await readText(original, LOCK))
    await first.release()

    const second = await acquireLock(copy, environment, { formerLocks })
    expect(JSON.parse(await readText(copy, LOCK)).instance_id).toBe(second.instanceId)
    expect(await original.stat(LOCK)).toBeNull()
  })

  it("INV-14 does not take a lock for its own while the instance that holds it is still at work", async () => {
    const fs = await workspace()
    const environment = testEnvironment()
    const formerLocks = new Set<string>()
    const first = await acquireLock(fs, environment, { formerLocks })
    expect([...formerLocks]).toEqual([])

    const details = await locked(acquireLock(fs, environment, { formerLocks }))
    expect(details.sameHost).toBe(true)
    expect(details.takeoverToken).toBeUndefined()
    expect(JSON.parse(await readText(fs, LOCK)).instance_id).toBe(first.instanceId)
    await first.verify()
  })

  it("is refused like anyone else where the lock is not remembered", async () => {
    const fs = await workspace()
    const environment = testEnvironment()
    const first = await acquireLock(fs, environment, { formerLocks: new Set<string>() })
    const left = await readText(fs, LOCK)
    await first.release()
    await writeExternally(fs, LOCK, left)

    // Another memory, as another napkid would have, and none at all.
    await locked(acquireLock(fs, environment, { formerLocks: new Set<string>() }))
    await locked(acquireLock(fs, environment))
    expect(await readText(fs, LOCK)).toBe(left)
  })

  it("remembers a lock it let go of also when the file could not be read", async () => {
    const inner = await workspace()
    const formerLocks = new Set<string>()
    let failing = false
    const fs = createFaultFileSystem(inner, {
      intercept: (event) => {
        if (failing && event.operation === "readFile") {
          throw new FileSystemError("permission-denied", event.path)
        }
      },
    })
    const lock = await acquireLock(fs, testEnvironment(), { formerLocks })
    failing = true
    await expect(lock.release()).rejects.toMatchObject({ reason: "permission-denied" })
    // Whatever became of the file, this instance uses the lock no more.
    expect([...formerLocks]).toEqual([lock.instanceId])
  })
})
