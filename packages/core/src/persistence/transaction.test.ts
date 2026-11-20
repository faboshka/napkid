import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import { snapshot } from "../test-support/workspace"
import { type CrashVariant, createFaultFileSystem, SimulatedCrash } from "./fault-file-system"
import type { FileSystem } from "./file-system"
import { contentHash } from "./hash"
import { createMemoryFileSystem, type MemoryFileSystem } from "./memory-file-system"
import {
  recoverTransactions,
  runTransaction,
  SET_ASIDE_DIRECTORY,
  setTransactionAside,
  TRANSACTIONS_DIRECTORY,
  TransactionConflict,
  type TransactionPlan,
} from "./transaction"

async function base(): Promise<MemoryFileSystem> {
  const fs = createMemoryFileSystem()
  await fs.makeDir("attachments/1")
  await fs.makeDir(".napkid/archive")
  await fs.createExclusive("a.md", bytes("old a"))
  await fs.createExclusive("b.md", bytes("b"))
  await fs.createExclusive("gone.md", bytes("gone"))
  await fs.createExclusive("attachments/1/x.png", bytes("x"))
  await fs.createExclusive("attachments/1/y.png", bytes("y"))
  return fs
}

/** One of each kind of step, on files and on a directory. */
const PLAN: TransactionPlan = {
  operation: "Test operation",
  steps: [
    { op: "put", target: "a.md", data: bytes("new a"), before: contentHash("old a") },
    { op: "put", target: ".napkid/history/1/000001.md", data: bytes("snapshot"), before: null },
    { op: "move", from: "b.md", to: ".napkid/archive/b.md", entry: { kind: "file", hash: contentHash("b") } },
    { op: "move", from: "attachments/1", to: ".napkid/archive/attachments/1", entry: { kind: "directory" } },
    { op: "remove", path: "gone.md", entry: { kind: "file", hash: contentHash("gone") } },
  ],
}

const NEW_STATE = {
  ".napkid/archive/attachments/1/x.png": "x",
  ".napkid/archive/attachments/1/y.png": "y",
  ".napkid/archive/b.md": "b",
  ".napkid/history/1/000001.md": "snapshot",
  "a.md": "new a",
}

/** The first mutating call after the commit point: the journal exists and no step has run yet. */
const AFTER_COMMIT = { mutation: 6, variant: "before" } as const

function run(fs: FileSystem, plan: TransactionPlan = PLAN, id = "tx-1") {
  return runTransaction({ fs, id, now: 0 }, plan)
}

async function leftovers(fs: FileSystem): Promise<string[]> {
  return Object.keys(await snapshot(fs)).filter((path) => path.startsWith(".napkid/recovery/"))
}

describe("transactions", () => {
  it("applies put, move, and remove steps and leaves nothing behind", async () => {
    const fs = await base()
    const outcome = await run(fs)
    expect(outcome.status).toBe("applied")
    expect(await snapshot(fs)).toEqual(NEW_STATE)
    expect(await fs.list(TRANSACTIONS_DIRECTORY)).toEqual([])
    expect(outcome.journal.steps.map((step) => step.op)).toEqual(["put", "put", "move", "move", "remove"])
  })

  it.each([
    [
      "a changed target",
      async (fs: MemoryFileSystem) => {
        await fs.remove("a.md")
        await fs.createExclusive("a.md", bytes("edited"))
      },
      "a.md",
    ],
    ["a missing target", (fs: MemoryFileSystem) => fs.remove("a.md"), "a.md"],
    [
      "a file that must not exist yet",
      async (fs: MemoryFileSystem) => {
        await fs.makeDir(".napkid/history/1")
        await fs.createExclusive(".napkid/history/1/000001.md", bytes("x"))
      },
      ".napkid/history/1/000001.md",
    ],
    [
      "a changed file to move",
      async (fs: MemoryFileSystem) => {
        await fs.remove("b.md")
        await fs.createExclusive("b.md", bytes("edited"))
      },
      "b.md",
    ],
    [
      "an occupied destination",
      (fs: MemoryFileSystem) => fs.createExclusive(".napkid/archive/b.md", bytes("x")),
      ".napkid/archive/b.md",
    ],
    [
      "a changed file to remove",
      async (fs: MemoryFileSystem) => {
        await fs.remove("gone.md")
        await fs.createExclusive("gone.md", bytes("kept"))
      },
      "gone.md",
    ],
    ["a missing directory", (fs: MemoryFileSystem) => fs.remove("attachments/1"), "attachments/1"],
  ])("INV-1 aborts on %s before anything is changed", async (_name, interfere, path) => {
    const fs = await base()
    await interfere(fs)
    const before = await snapshot(fs)
    const error = await run(fs).catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(TransactionConflict)
    expect((error as TransactionConflict).path).toBe(path)
    expect(await snapshot(fs)).toEqual(before)
  })

  it("aborts with nothing changed when the check before the commit point fails", async () => {
    const fs = await base()
    const before = await snapshot(fs)
    const attempt = runTransaction(
      { fs, id: "tx-1", now: 0, beforeCommit: () => Promise.reject(new Error("lock lost")) },
      PLAN,
    )
    await expect(attempt).rejects.toThrow("lock lost")
    expect(await snapshot(fs)).toEqual(before)
  })

  it.each(["disk-full", "permission-denied"] as const)(
    "INV-4 leaves the workspace unchanged when staging or the journal fails as %s",
    async (reason) => {
      for (const path of [/transactions\/tx-1\/0001$/, /tx-1\.json$/]) {
        const inner = await base()
        const before = await snapshot(inner)
        const fs = createFaultFileSystem(inner, { failures: [{ path, reason }] })
        await expect(run(fs)).rejects.toMatchObject({ reason })
        expect(await snapshot(inner)).toEqual(before)
      }
    },
  )

  it("INV-5 P9: after a crash at any point, recovery leaves the old state or the new one, and no debris", async () => {
    const initial = await base()
    const oldState = await snapshot(initial)
    const counting = createFaultFileSystem(initial.clone())
    await run(counting)
    const outcomes = new Set<string>()
    for (let mutation = 0; mutation < counting.mutations; mutation += 1) {
      for (const variant of ["before", "partial", "after"] satisfies CrashVariant[]) {
        const inner = initial.clone()
        const fs = createFaultFileSystem(inner, { crash: { mutation, variant } })
        await expect(run(fs)).rejects.toBeInstanceOf(SimulatedCrash)
        const recovery = await recoverTransactions(inner)
        expect(recovery.ok, `crash ${variant} mutation ${mutation}`).toBe(true)
        const state = await snapshot(inner)
        expect([oldState, NEW_STATE], `crash ${variant} mutation ${mutation}`).toContainEqual(state)
        outcomes.add(JSON.stringify(state) === JSON.stringify(oldState) ? "old" : "new")
        // Recovery itself can be interrupted and run again.
        expect(await recoverTransactions(inner)).toEqual({ ok: true, completed: [], discarded: [] })
      }
    }
    expect(counting.mutations).toBeGreaterThan(10)
    expect([...outcomes].sort()).toEqual(["new", "old"])
  })

  it("INV-5 survives a crash during recovery itself", async () => {
    const initial = await base()
    const crashed = initial.clone()
    await expect(
      run(createFaultFileSystem(crashed, { crash: { mutation: 9, variant: "before" } })),
    ).rejects.toBeInstanceOf(SimulatedCrash)
    expect((await leftovers(crashed)).some((path) => path.endsWith("tx-1.json"))).toBe(true)
    const counting = createFaultFileSystem(crashed.clone())
    await recoverTransactions(counting)
    for (let mutation = 0; mutation < counting.mutations; mutation += 1) {
      for (const variant of ["before", "partial", "after"] satisfies CrashVariant[]) {
        const inner = crashed.clone()
        await recoverTransactions(createFaultFileSystem(inner, { crash: { mutation, variant } })).catch(() => undefined)
        expect(await recoverTransactions(inner)).toMatchObject({ ok: true })
        expect(await snapshot(inner)).toEqual(NEW_STATE)
      }
    }
  })

  it("discards staging that never got a journal, and reports what it did", async () => {
    const fs = await base()
    await fs.makeDir(`${TRANSACTIONS_DIRECTORY}/tx-0`)
    await fs.createExclusive(`${TRANSACTIONS_DIRECTORY}/tx-0/0000`, bytes("never committed"))
    await fs.createExclusive(`${TRANSACTIONS_DIRECTORY}/stray.tmp`, bytes(""))
    expect(await recoverTransactions(fs)).toEqual({ ok: true, completed: [], discarded: ["stray.tmp", "tx-0"] })
    expect(await leftovers(fs)).toEqual([])
    expect(await recoverTransactions(createMemoryFileSystem())).toEqual({ ok: true, completed: [], discarded: [] })
  })

  it("INV-1 stops as needing attention when a target changed after the commit point", async () => {
    const inner = await base()
    const fs = createFaultFileSystem(inner, {
      intercept: async (event) => {
        if (event.operation === "rename" && event.to?.endsWith("tx-1.json")) {
          await inner.remove("a.md")
          await inner.createExclusive("a.md", bytes("edited by another program"))
        }
      },
    })
    // The check passed, the journal is written, and then the file changes under the transaction.
    const outcome = await run(fs)
    expect(outcome).toMatchObject({ status: "needs-attention", path: "a.md" })
    const recovery = await recoverTransactions(inner)
    expect(recovery).toMatchObject({
      ok: false,
      pending: {
        id: "tx-1",
        operation: "Test operation",
        reason: "unexpected-state",
        path: "a.md",
        preservedIn: `${TRANSACTIONS_DIRECTORY}/tx-1`,
      },
    })
    expect(text(await inner.readFile("a.md"))).toBe("edited by another program")
    expect(!recovery.ok && recovery.pending.paths).toContain(".napkid/archive/b.md")
  })

  it("sets a stuck transaction aside, keeping the files as they are and the staged content for manual use", async () => {
    const inner = await base()
    const crashing = createFaultFileSystem(inner, { crash: AFTER_COMMIT })
    await run(crashing).catch(() => undefined)
    await inner.remove("a.md")
    await inner.createExclusive("a.md", bytes("edited while the app was down"))
    expect((await recoverTransactions(inner)).ok).toBe(false)

    const directory = await setTransactionAside(inner, "tx-1")
    expect(directory).toBe(`${SET_ASIDE_DIRECTORY}/tx-1`)
    expect(await recoverTransactions(inner)).toEqual({ ok: true, completed: [], discarded: [] })
    const files = await snapshot(inner)
    expect(files["a.md"]).toBe("edited while the app was down")
    expect(files[`${directory}/staged/0000`]).toBe("new a")
    expect(JSON.parse(files[`${directory}/journal.json`] ?? "{}")).toMatchObject({
      id: "tx-1",
      operation: "Test operation",
    })
    expect(await setTransactionAside(inner, "tx-1")).toBe(directory)
    await expect(setTransactionAside(inner, "../outside")).rejects.toMatchObject({ reason: "invalid-path" })
  })

  it("survives an interruption while a transaction is being set aside", async () => {
    const stuck = await base()
    await run(createFaultFileSystem(stuck, { crash: AFTER_COMMIT })).catch(() => undefined)
    await stuck.remove("a.md")
    const counting = createFaultFileSystem(stuck.clone())
    await setTransactionAside(counting, "tx-1")
    for (let mutation = 0; mutation < counting.mutations; mutation += 1) {
      const inner = stuck.clone()
      await setTransactionAside(createFaultFileSystem(inner, { crash: { mutation, variant: "before" } }), "tx-1").catch(
        () => undefined,
      )
      // Still reported, or already aside: the staged content is never discarded as uncommitted.
      const recovery = await recoverTransactions(inner)
      if (!recovery.ok) {
        await setTransactionAside(inner, "tx-1")
      }
      expect((await snapshot(inner))[`${SET_ASIDE_DIRECTORY}/tx-1/staged/0000`]).toBe("new a")
      expect(await recoverTransactions(inner)).toMatchObject({ ok: true })
    }
  })

  it("reports a journal it cannot read or cannot trust, and touches nothing", async () => {
    for (const content of [
      "{ not json",
      '{"format": 2}',
      JSON.stringify({ format: 1, id: "other", created_at: "", operation: "x", steps: [] }),
    ]) {
      const fs = await base()
      await fs.makeDir(TRANSACTIONS_DIRECTORY)
      await fs.createExclusive(`${TRANSACTIONS_DIRECTORY}/tx-9.json`, bytes(content))
      const before = await snapshot(fs)
      expect(await recoverTransactions(fs)).toMatchObject({
        ok: false,
        pending: { id: "tx-9", operation: "unknown", reason: "unreadable-journal" },
      })
      expect(await snapshot(fs)).toEqual(before)
    }
  })

  it("INV-10 does not follow a journal that names staged content outside its own directory", async () => {
    const fs = await base()
    await fs.makeDir(TRANSACTIONS_DIRECTORY)
    const journal = {
      format: 1,
      id: "tx-9",
      created_at: "",
      operation: "tampered",
      steps: [{ op: "put", staged: "b.md", target: "a.md", before: contentHash("old a"), after: contentHash("b") }],
    }
    await fs.createExclusive(`${TRANSACTIONS_DIRECTORY}/tx-9.json`, bytes(JSON.stringify(journal)))
    expect(await recoverTransactions(fs)).toMatchObject({ ok: false, pending: { reason: "unreadable-journal" } })
    expect(text(await fs.readFile("a.md"))).toBe("old a")
    expect(text(await fs.readFile("b.md"))).toBe("b")
  })

  it("stays pending while a file is blocked, and completes when it is free again (spec 10.4)", async () => {
    const inner = await base()
    const fs = createFaultFileSystem(inner, {
      failures: [{ operation: "rename", path: "a.md", reason: "busy", times: 2 }],
    })
    const outcome = await run(fs)
    expect(outcome).toMatchObject({ status: "blocked", path: "a.md", error: { reason: "busy" } })
    expect(text(await inner.readFile("a.md"))).toBe("old a")
    expect(await recoverTransactions(fs)).toMatchObject({ ok: false, pending: { reason: "blocked", path: "a.md" } })
    expect(await recoverTransactions(fs)).toEqual({ ok: true, completed: ["tx-1"], discarded: [] })
    expect(await snapshot(inner)).toEqual(NEW_STATE)
  })

  it("stops when the content it prepared has disappeared", async () => {
    const inner = await base()
    await run(createFaultFileSystem(inner, { crash: AFTER_COMMIT })).catch(() => undefined)
    await inner.remove(`${TRANSACTIONS_DIRECTORY}/tx-1/0000`)
    expect(await recoverTransactions(inner)).toMatchObject({
      ok: false,
      pending: { reason: "unexpected-state", path: "a.md", message: "The prepared content for it is missing." },
    })
  })

  it("treats a step whose result is already in place as done", async () => {
    const fs = await base()
    await fs.remove("gone.md")
    await fs.remove("a.md")
    await fs.createExclusive("a.md", bytes("new a"))
    const plan: TransactionPlan = {
      operation: "Idempotent",
      steps: [
        { op: "put", target: "a.md", data: bytes("new a"), before: contentHash("new a") },
        { op: "move", from: "b.md", to: "c.md", entry: { kind: "file", hash: contentHash("b") } },
      ],
    }
    expect((await run(fs, plan)).status).toBe("applied")
    expect(await leftovers(fs)).toEqual([])
    expect(text(await fs.readFile("c.md"))).toBe("b")
  })
})
