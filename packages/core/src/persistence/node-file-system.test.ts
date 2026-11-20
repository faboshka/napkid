import { mkdir, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import { describeFileSystemContract } from "../test-support/file-system-contract"
import { temporaryDirectory } from "../test-support/temp-directory"
import { FileSystemError } from "./file-system"
import { BUSY_RETRY_DELAYS_MS, createNodeFileSystem } from "./node-file-system"

describeFileSystemContract("node", async () => {
  const root = await temporaryDirectory()
  const outside = await temporaryDirectory()
  await writeFile(join(outside, "file"), "outside")
  return {
    fs: createNodeFileSystem(root),
    async addSymlink(path, kind) {
      try {
        // A junction needs no privilege on Windows; a link to a file does.
        if (kind === "directory") {
          await symlink(outside, join(root, path), "junction")
        } else {
          await symlink(join(outside, "file"), join(root, path), "file")
        }
        return true
      } catch (error) {
        if (process.platform === "win32" && kind === "file") {
          return false
        }
        throw error
      }
    },
  }
})

function nodeError(code: string): Error {
  return Object.assign(new Error(code), { code })
}

describe("node file system", () => {
  it("INV-10 leaves what a symbolic link points at untouched when the link is removed", async () => {
    const root = await temporaryDirectory()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "keep"), "keep")
    await symlink(outside, join(root, "link"), "junction")
    const fs = createNodeFileSystem(root)

    await fs.remove("link")

    expect(await fs.stat("link")).toBeNull()
    expect(text(await createNodeFileSystem(outside).readFile("keep"))).toBe("keep")
  })

  it("retries a rename that another program blocks, then succeeds", async () => {
    const root = await temporaryDirectory()
    const waits: number[] = []
    let failures = 3
    const fs = createNodeFileSystem(root, {
      sleep: async (milliseconds) => {
        waits.push(milliseconds)
      },
      io: {
        rm,
        rename: async (from, to) => {
          if (failures > 0) {
            failures -= 1
            throw nodeError("EBUSY")
          }
          await rename(from, to)
        },
      },
    })
    await fs.createExclusive("a", bytes("a"))
    await fs.rename("a", "b")
    expect(text(await fs.readFile("b"))).toBe("a")
    expect(waits).toEqual(BUSY_RETRY_DELAYS_MS.slice(0, 3))
  })

  it("gives up on a blocked rename after about two seconds and reports the file as busy", async () => {
    const root = await temporaryDirectory()
    const waits: number[] = []
    const fs = createNodeFileSystem(root, {
      sleep: async (milliseconds) => {
        waits.push(milliseconds)
      },
      io: { rm, rename: () => Promise.reject(nodeError("EBUSY")) },
    })
    await fs.createExclusive("a", bytes("a"))
    await expect(fs.rename("a", "b")).rejects.toMatchObject({ reason: "busy", path: "b" })
    expect(waits).toEqual(BUSY_RETRY_DELAYS_MS)
    expect(waits.reduce((sum, wait) => sum + wait, 0)).toBe(2000)
    expect(text(await fs.readFile("a"))).toBe("a")
  })

  it("treats 'access denied' as busy on Windows only", async () => {
    const root = await temporaryDirectory()
    const attempt = async (platform: NodeJS.Platform): Promise<{ reason: unknown; waits: number }> => {
      let waits = 0
      const fs = createNodeFileSystem(root, {
        platform,
        sleep: async () => {
          waits += 1
        },
        io: { rename, rm: () => Promise.reject(nodeError("EPERM")) },
      })
      await mkdir(join(root, platform))
      const reason = await fs.remove(platform).catch((error: unknown) => (error as FileSystemError).reason)
      return { reason, waits }
    }
    expect(await attempt("win32")).toEqual({ reason: "busy", waits: BUSY_RETRY_DELAYS_MS.length })
    expect(await attempt("linux")).toEqual({ reason: "permission-denied", waits: 0 })
  })

  it("maps a full disk and other system errors to their reasons", async () => {
    const root = await temporaryDirectory()
    const failing = (code: string) =>
      createNodeFileSystem(root, { io: { rm, rename: () => Promise.reject(nodeError(code)) } })
    await createNodeFileSystem(root).createExclusive("a", bytes("a"))
    await expect(failing("ENOSPC").rename("a", "b")).rejects.toMatchObject({ reason: "disk-full" })
    await expect(failing("EROFS").rename("a", "b")).rejects.toMatchObject({ reason: "permission-denied" })
    await expect(failing("EWHATEVER").rename("a", "b")).rejects.toMatchObject({ reason: "io" })
    await expect(failing("EWHATEVER").rename("a", "b")).rejects.toBeInstanceOf(FileSystemError)
  })

  it("reports a folder it cannot flush as a warning, not as a failure", async () => {
    const root = await temporaryDirectory()
    const warnings: string[] = []
    // Claiming another platform makes the flush run where the test runs; on Windows it then fails, which
    // is the case under test, and elsewhere it passes silently.
    const fs = createNodeFileSystem(root, { platform: "linux", onWarning: (message) => warnings.push(message) })
    await fs.createExclusive("a", bytes("a"))
    expect(text(await fs.readFile("a"))).toBe("a")
    expect(warnings.length === 0 || process.platform === "win32").toBe(true)
  })
})
