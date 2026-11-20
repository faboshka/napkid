import { describe, expect, it } from "vitest"
import { bytes } from "../test-support/bytes"
import {
  FileSystemError,
  type FileSystemFailure,
  joinPath,
  listIfPresent,
  parentPath,
  removeIfPresent,
  toCoreError,
} from "./file-system"
import { contentHash } from "./hash"
import { createMemoryFileSystem } from "./memory-file-system"

describe("file system helpers", () => {
  it("joins and splits workspace paths", () => {
    expect(joinPath("", "a", "", "b.md")).toBe("a/b.md")
    expect(joinPath("", "")).toBe("")
    expect(parentPath("a/b/c.md")).toBe("a/b")
    expect(parentPath("c.md")).toBe("")
  })

  it("treats a missing entry as empty or done where that is the point, and nothing else", async () => {
    const fs = createMemoryFileSystem()
    await fs.createExclusive("file", bytes("x"))
    expect(await listIfPresent(fs, "missing")).toEqual([])
    await expect(listIfPresent(fs, "file")).rejects.toMatchObject({ reason: "not-a-directory" })
    await removeIfPresent(fs, "missing")
    await expect(removeIfPresent(fs, "")).rejects.toMatchObject({ reason: "invalid-path" })
    await removeIfPresent(fs, "file")
    expect(await fs.stat("file")).toBeNull()
  })

  it("maps each failure to a stable code and a message that names only the workspace path (spec 10.6)", () => {
    const code = (reason: FileSystemFailure) => toCoreError(new FileSystemError(reason, "a/b.md")).code
    expect(code("permission-denied")).toBe("PERMISSION_DENIED")
    expect(code("disk-full")).toBe("DISK_FULL")
    expect(code("busy")).toBe("FILE_BUSY")
    expect(code("invalid-path")).toBe("INVALID_PATH")
    expect(code("symlink")).toBe("INVALID_PATH")
    for (const reason of ["not-found", "already-exists", "not-a-directory", "is-a-directory", "io"] as const) {
      expect(code(reason)).toBe("INTERNAL_ERROR")
    }
    const error = toCoreError(new FileSystemError("busy", "a/b.md"))
    expect(error.message).toBe("In use by another program: a/b.md")
    expect(error.details).toEqual({ path: "a/b.md" })
    expect(new FileSystemError("not-found", "").message).toBe("Not found: the workspace folder")
  })

  it("hashes bytes and text the same way", () => {
    expect(contentHash("abc")).toBe("sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    expect(contentHash(bytes("abc"))).toBe(contentHash("abc"))
  })
})
