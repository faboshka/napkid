import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import { describeFileSystemContract } from "../test-support/file-system-contract"
import { createMemoryFileSystem } from "./memory-file-system"

describeFileSystemContract("memory", async () => {
  const fs = createMemoryFileSystem()
  return {
    fs,
    async addSymlink(path) {
      fs.addSymlink(path)
      return true
    },
  }
})

describe("memory file system", () => {
  it("hands out copies, so callers cannot change stored content", async () => {
    const fs = createMemoryFileSystem()
    const data = bytes("abc")
    await fs.createExclusive("file", data)
    data[0] = 0
    const read = await fs.readFile("file")
    read[1] = 0
    expect(text(await fs.readFile("file"))).toBe("abc")
  })

  it("clones into an independent copy", async () => {
    const fs = createMemoryFileSystem()
    await fs.createExclusive("file", bytes("abc"))
    const copy = fs.clone()
    await copy.remove("file")
    expect(text(await fs.readFile("file"))).toBe("abc")
    expect(await copy.stat("file")).toBeNull()
  })

  it("takes modification times from the given clock", async () => {
    const fs = createMemoryFileSystem({ now: () => 42_000 })
    await fs.createExclusive("file", bytes("abc"))
    expect((await fs.stat("file"))?.mtimeMs).toBe(42_000)
  })
})
