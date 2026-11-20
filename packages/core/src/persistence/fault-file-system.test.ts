import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import { createFaultFileSystem, SimulatedCrash } from "./fault-file-system"
import { createMemoryFileSystem } from "./memory-file-system"

describe("fault-plan file system", () => {
  it("passes calls through and counts the mutating ones", async () => {
    const fs = createFaultFileSystem(createMemoryFileSystem())
    await fs.makeDir("dir")
    await fs.createExclusive("dir/a", bytes("a"))
    await fs.readFile("dir/a")
    await fs.stat("dir/a")
    await fs.list("dir")
    await fs.rename("dir/a", "dir/b")
    await fs.remove("dir/b")
    expect(fs.mutations).toBe(4)
    expect(fs.crashed).toBe(false)
    expect(fs.log.map((event) => `${event.operation}:${event.mutation ?? "-"}`)).toEqual([
      "makeDir:0",
      "createExclusive:1",
      "readFile:-",
      "stat:-",
      "list:-",
      "rename:2",
      "remove:3",
    ])
    expect(fs.log[5]).toEqual({ operation: "rename", path: "dir/a", to: "dir/b", mutation: 2 })
  })

  it("crashes before, in the middle of, or after the chosen call, and stays crashed", async () => {
    const run = async (variant: "before" | "partial" | "after") => {
      const inner = createMemoryFileSystem()
      const fs = createFaultFileSystem(inner, { crash: { mutation: 1, variant } })
      await fs.createExclusive("first", bytes("first"))
      await expect(fs.createExclusive("second", bytes("second"))).rejects.toBeInstanceOf(SimulatedCrash)
      await expect(fs.readFile("first")).rejects.toBeInstanceOf(SimulatedCrash)
      await expect(fs.stat("first")).rejects.toBeInstanceOf(SimulatedCrash)
      expect(fs.crashed).toBe(true)
      const stat = await inner.stat("second")
      return stat === null ? null : text(await inner.readFile("second"))
    }
    expect(await run("before")).toBeNull()
    expect(await run("partial")).toBe("sec")
    expect(await run("after")).toBe("second")
  })

  it("removes only part of a folder in a partial crash, and nothing of a file", async () => {
    const inner = createMemoryFileSystem()
    await inner.makeDir("dir")
    await inner.createExclusive("dir/a", bytes("a"))
    await inner.createExclusive("dir/b", bytes("b"))
    await inner.createExclusive("file", bytes("x"))

    const first = createFaultFileSystem(inner, { crash: { mutation: 0, variant: "partial" } })
    await expect(first.remove("dir")).rejects.toBeInstanceOf(SimulatedCrash)
    expect((await inner.list("dir")).map((entry) => entry.name)).toEqual(["b"])

    const second = createFaultFileSystem(inner, { crash: { mutation: 0, variant: "partial" } })
    await expect(second.remove("file")).rejects.toBeInstanceOf(SimulatedCrash)
    expect(await inner.stat("file")).not.toBeNull()

    const third = createFaultFileSystem(inner, { crash: { mutation: 0, variant: "partial" } })
    await expect(third.rename("file", "moved")).rejects.toBeInstanceOf(SimulatedCrash)
    expect(await inner.stat("moved")).toBeNull()
  })

  it("fails matching calls with the planned reason, as often as planned", async () => {
    const fs = createFaultFileSystem(createMemoryFileSystem(), {
      failures: [
        { operation: "rename", path: "target", reason: "busy", times: 2 },
        { path: /\.locked$/, reason: "permission-denied" },
        { operation: "readFile", reason: "not-found", times: 1 },
      ],
    })
    await fs.createExclusive("a", bytes("a"))
    await expect(fs.rename("a", "target")).rejects.toMatchObject({ reason: "busy" })
    await expect(fs.rename("a", "target")).rejects.toMatchObject({ reason: "busy" })
    await fs.rename("a", "target")
    await expect(fs.createExclusive("x.locked", bytes(""))).rejects.toMatchObject({ reason: "permission-denied" })
    await expect(fs.createExclusive("x.locked", bytes(""))).rejects.toMatchObject({ reason: "permission-denied" })
    await expect(fs.readFile("target")).rejects.toMatchObject({ reason: "not-found" })
    expect(text(await fs.readFile("target"))).toBe("a")
    expect(fs.crashed).toBe(false)
  })

  it("runs the intercept before each call", async () => {
    const inner = createMemoryFileSystem()
    await inner.createExclusive("file", bytes("original"))
    const fs = createFaultFileSystem(inner, {
      intercept: async (event) => {
        if (event.operation === "readFile") {
          await inner.remove("file")
          await inner.createExclusive("file", bytes("changed by another program"))
        }
      },
    })
    expect(text(await fs.readFile("file"))).toBe("changed by another program")
  })
})
