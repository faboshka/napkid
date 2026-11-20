import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import { STAGING_DIRECTORY, writeFileDurable } from "./durable-write"
import { type CrashVariant, createFaultFileSystem, SimulatedCrash } from "./fault-file-system"
import { listIfPresent } from "./file-system"
import { createMemoryFileSystem } from "./memory-file-system"

describe("durable single-file write", () => {
  it("creates a file and replaces an existing one, leaving nothing staged", async () => {
    const fs = createMemoryFileSystem()
    await writeFileDurable(fs, "state.json", bytes("one"), { token: "t1" })
    await writeFileDurable(fs, "state.json", bytes("two"), { token: "t2" })
    expect(text(await fs.readFile("state.json"))).toBe("two")
    expect(await fs.list(STAGING_DIRECTORY)).toEqual([])
  })

  it("stages in the directory it is given", async () => {
    const inner = createMemoryFileSystem()
    const fs = createFaultFileSystem(inner)
    await writeFileDurable(fs, "preferences.json", bytes("{}"), { token: "t", stagingDirectory: "" })
    expect(fs.log.map((event) => `${event.operation} ${event.path}`)).toEqual([
      "makeDir ",
      "createExclusive t.tmp",
      "rename t.tmp",
    ])
    expect((await inner.list("")).map((entry) => entry.name)).toEqual(["preferences.json"])
  })

  it("INV-5 leaves the old or the new content after a crash at any step, never a mixture", async () => {
    const variants: CrashVariant[] = ["before", "partial", "after"]
    const outcomes = new Set<string>()
    for (let mutation = 0; mutation < 3; mutation += 1) {
      for (const variant of variants) {
        const inner = createMemoryFileSystem()
        await inner.createExclusive("target", bytes("old content"))
        const fs = createFaultFileSystem(inner, { crash: { mutation, variant } })
        await expect(writeFileDurable(fs, "target", bytes("new content"), { token: "t" })).rejects.toBeInstanceOf(
          SimulatedCrash,
        )
        const content = text(await inner.readFile("target"))
        expect(["old content", "new content"]).toContain(content)
        outcomes.add(content)
      }
    }
    expect([...outcomes].sort()).toEqual(["new content", "old content"])
  })

  it.each(["busy", "disk-full", "permission-denied"] as const)(
    "keeps the old content and removes the staged file when the rename fails as %s",
    async (reason) => {
      const inner = createMemoryFileSystem()
      await inner.createExclusive("target", bytes("old"))
      const fs = createFaultFileSystem(inner, { failures: [{ operation: "rename", reason }] })
      await expect(writeFileDurable(fs, "target", bytes("new"), { token: "t" })).rejects.toMatchObject({ reason })
      expect(text(await inner.readFile("target"))).toBe("old")
      expect(await listIfPresent(inner, STAGING_DIRECTORY)).toEqual([])
    },
  )

  it("reports the original failure even when the staged file cannot be removed", async () => {
    const inner = createMemoryFileSystem()
    const fs = createFaultFileSystem(inner, {
      failures: [
        { operation: "rename", reason: "busy" },
        { operation: "remove", reason: "permission-denied" },
      ],
    })
    await expect(writeFileDurable(fs, "target", bytes("new"), { token: "t" })).rejects.toMatchObject({ reason: "busy" })
  })
})
