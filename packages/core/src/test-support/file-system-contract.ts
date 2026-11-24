import { describe, expect, it } from "vitest"
import type { FileSystem, FileSystemFailure } from "../persistence/file-system"
import { bytes, text } from "./bytes"

export interface ContractSubject {
  readonly fs: FileSystem
  /** Places a link at `path`. `false` when the platform does not let this process create one. */
  addSymlink(path: string, kind: "file" | "directory"): Promise<boolean>
}

async function failure(action: Promise<unknown>): Promise<FileSystemFailure | "none" | "other"> {
  try {
    await action
    return "none"
  } catch (error) {
    if (typeof error === "object" && error !== null && "reason" in error) {
      return error.reason as FileSystemFailure
    }
    return "other"
  }
}

/** The behavior every adapter must share. Run against each of them. */
export function describeFileSystemContract(name: string, create: () => Promise<ContractSubject>): void {
  describe(`${name}: file system contract`, () => {
    it("creates, reads, lists, and describes files and folders", async () => {
      const { fs } = await create()
      await fs.makeDir("a/b")
      await fs.createExclusive("a/b/one.md", bytes("one"))
      await fs.createExclusive("top.md", bytes(""))

      expect(text(await fs.readFile("a/b/one.md"))).toBe("one")
      expect((await fs.list("")).map((entry) => `${entry.kind}:${entry.name}`).sort()).toEqual([
        "directory:a",
        "file:top.md",
      ])
      expect(await fs.list("a/b")).toEqual([{ name: "one.md", kind: "file" }])
      expect(await fs.stat("a/b/one.md")).toMatchObject({ kind: "file", size: 3 })
      expect(await fs.stat("a")).toMatchObject({ kind: "directory" })
      expect(await fs.stat("")).toMatchObject({ kind: "directory" })
      expect(await fs.stat("missing")).toBeNull()
      expect(await fs.stat("missing/deeper")).toBeNull()
      expect(await fs.stat("top.md/below")).toBeNull()
    })

    it("accepts an existing folder in makeDir and refuses a file in the way", async () => {
      const { fs } = await create()
      await fs.makeDir("a")
      await fs.makeDir("a")
      await fs.makeDir("")
      await fs.createExclusive("a/file", bytes("x"))
      expect(await failure(fs.makeDir("a/file"))).toBe("not-a-directory")
      expect(await failure(fs.makeDir("a/file/below"))).toBe("not-a-directory")
    })

    it("INV-1 never replaces an existing entry in createExclusive", async () => {
      const { fs } = await create()
      await fs.makeDir("dir")
      await fs.createExclusive("file", bytes("first"))
      expect(await failure(fs.createExclusive("file", bytes("second")))).toBe("already-exists")
      expect(await failure(fs.createExclusive("dir", bytes("second")))).toBe("already-exists")
      expect(text(await fs.readFile("file"))).toBe("first")
      expect(await failure(fs.createExclusive("missing/file", bytes("x")))).toBe("not-found")
      expect(await failure(fs.createExclusive("file/below", bytes("x")))).toBe("not-a-directory")
    })

    it("reports missing and mistyped entries on reads", async () => {
      const { fs } = await create()
      await fs.makeDir("dir")
      await fs.createExclusive("file", bytes("x"))
      expect(await failure(fs.readFile("missing"))).toBe("not-found")
      expect(await failure(fs.readFile("dir"))).toBe("is-a-directory")
      expect(await failure(fs.list("missing"))).toBe("not-found")
      expect(await failure(fs.list("file"))).toBe("not-a-directory")
    })

    it("reports a file that sits where a folder belongs, the same way in every call and on every system", async () => {
      const { fs } = await create()
      await fs.makeDir("dir")
      await fs.createExclusive("file", bytes("x"))
      await fs.createExclusive("other", bytes("y"))

      expect(await fs.stat("file/below")).toBeNull()
      expect(await fs.stat("file/below/deeper")).toBeNull()
      expect(await failure(fs.readFile("file/below"))).toBe("not-a-directory")
      expect(await failure(fs.list("file/below"))).toBe("not-a-directory")
      expect(await failure(fs.makeDir("file/below"))).toBe("not-a-directory")
      expect(await failure(fs.createExclusive("file/below", bytes("x")))).toBe("not-a-directory")
      expect(await failure(fs.createExclusive("file/below/deeper", bytes("x")))).toBe("not-a-directory")
      expect(await failure(fs.rename("other", "file/below"))).toBe("not-a-directory")
      expect(await failure(fs.rename("file/below", "elsewhere"))).toBe("not-a-directory")
      expect(await failure(fs.remove("file/below"))).toBe("not-a-directory")
      // A folder cannot take the place of a file.
      expect(await failure(fs.rename("dir", "file"))).toBe("not-a-directory")

      expect(text(await fs.readFile("file"))).toBe("x")
      expect(text(await fs.readFile("other"))).toBe("y")
      expect((await fs.list("")).map((entry) => entry.name).sort()).toEqual(["dir", "file", "other"])
    })

    it("renames a file over another file in one step and moves folders with their content", async () => {
      const { fs } = await create()
      await fs.makeDir("from/inner")
      await fs.makeDir("target")
      await fs.createExclusive("from/inner/x", bytes("x"))
      await fs.createExclusive("old", bytes("old"))
      await fs.createExclusive("new", bytes("new"))

      await fs.rename("new", "old")
      expect(text(await fs.readFile("old"))).toBe("new")
      expect(await fs.stat("new")).toBeNull()

      await fs.rename("from", "target/moved")
      expect(text(await fs.readFile("target/moved/inner/x"))).toBe("x")
      expect(await fs.stat("from")).toBeNull()

      expect(await failure(fs.rename("missing", "anywhere"))).toBe("not-found")
      expect(await failure(fs.rename("old", "target"))).toBe("already-exists")
      expect(await failure(fs.rename("old", "missing/old"))).toBe("not-found")
      expect(await failure(fs.rename("old", ""))).toBe("invalid-path")
      expect(text(await fs.readFile("old"))).toBe("new")
    })

    it("removes files and whole folders, and reports a missing entry", async () => {
      const { fs } = await create()
      await fs.makeDir("dir/inner")
      await fs.createExclusive("dir/inner/x", bytes("x"))
      await fs.createExclusive("file", bytes("x"))
      await fs.remove("file")
      await fs.remove("dir")
      expect(await fs.list("")).toEqual([])
      expect(await failure(fs.remove("file"))).toBe("not-found")
      expect(await failure(fs.remove("missing/file"))).toBe("not-found")
      expect(await failure(fs.remove(""))).toBe("invalid-path")
    })

    it.each([
      "/absolute",
      "../outside",
      "a/../../outside",
      "a/./b",
      "a//b",
      "a/",
      "a\\b",
      "C:/windows",
      "file:stream",
      "nul",
      "COM1.txt",
      "trailing.",
      "trailing ",
      "zero\0byte",
    ])("INV-10 refuses the path %j in every call", async (path) => {
      const { fs } = await create()
      expect(await failure(fs.readFile(path))).toBe("invalid-path")
      expect(await failure(fs.stat(path))).toBe("invalid-path")
      expect(await failure(fs.list(path))).toBe("invalid-path")
      expect(await failure(fs.makeDir(path))).toBe("invalid-path")
      expect(await failure(fs.createExclusive(path, bytes("x")))).toBe("invalid-path")
      expect(await failure(fs.rename(path, "target"))).toBe("invalid-path")
      expect(await failure(fs.rename("source", path))).toBe("invalid-path")
      expect(await failure(fs.remove(path))).toBe("invalid-path")
      expect(await fs.list("")).toEqual([])
    })

    it("cannot watch a folder that is not there, and says that it is not there", async () => {
      const { fs } = await create()
      const watchDirectory = fs.watchDirectory?.bind(fs)
      if (watchDirectory === undefined) {
        return
      }
      let ended = 0
      const attempt = async () =>
        watchDirectory(
          "missing",
          () => undefined,
          () => {
            ended += 1
          },
        )
      expect(await failure(attempt())).toBe("not-found")
      // A watcher that never started has nothing to end.
      expect(ended).toBe(0)

      await fs.makeDir("present")
      const stop = watchDirectory(
        "present",
        () => undefined,
        () => {
          ended += 1
        },
      )
      stop()
      // Stopping twice is harmless, and stopping is not the watcher ending by itself.
      stop()
      expect(ended).toBe(0)
    })

    it("INV-10 reports a symbolic link without following it, and refuses to work through one", async () => {
      const { fs, addSymlink } = await create()
      await fs.makeDir("real")
      await fs.createExclusive("real/file", bytes("x"))
      if (!(await addSymlink("linked-dir", "directory"))) {
        return
      }

      expect(await fs.stat("linked-dir")).toMatchObject({ kind: "symlink" })
      expect((await fs.list("")).find((entry) => entry.name === "linked-dir")).toEqual({
        name: "linked-dir",
        kind: "symlink",
      })
      expect(await failure(fs.list("linked-dir"))).toBe("symlink")
      expect(await failure(fs.readFile("linked-dir/file"))).toBe("symlink")
      expect(await failure(fs.stat("linked-dir/file"))).toBe("symlink")
      expect(await failure(fs.makeDir("linked-dir/new"))).toBe("symlink")
      expect(await failure(fs.createExclusive("linked-dir/new", bytes("x")))).toBe("symlink")
      expect(await failure(fs.rename("real/file", "linked-dir/file"))).toBe("symlink")
      expect(await failure(fs.rename("linked-dir/file", "real/other"))).toBe("symlink")
      expect(await failure(fs.remove("linked-dir/file"))).toBe("symlink")
      expect(await failure(fs.createExclusive("linked-dir", bytes("x")))).toBe("symlink")
      expect(await failure(fs.rename("real/file", "linked-dir"))).toBe("symlink")

      await fs.remove("linked-dir")
      expect(await fs.stat("linked-dir")).toBeNull()
    })

    it("INV-10 refuses to read or replace a symbolic link to a file", async () => {
      const { fs, addSymlink } = await create()
      await fs.createExclusive("real", bytes("x"))
      if (!(await addSymlink("linked-file", "file"))) {
        return
      }
      expect(await fs.stat("linked-file")).toMatchObject({ kind: "symlink" })
      expect(await failure(fs.readFile("linked-file"))).toBe("symlink")
      expect(await failure(fs.rename("real", "linked-file"))).toBe("symlink")
      expect(await failure(fs.rename("linked-file", "elsewhere"))).toBe("symlink")
      expect(await failure(fs.createExclusive("linked-file", bytes("y")))).toBe("symlink")
    })
  })
}
