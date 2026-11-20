import { spawn, spawnSync } from "node:child_process"
import { cp, mkdir, readdir, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import { createNodeFileSystem } from "../persistence/node-file-system"
import { loadCorpus } from "../test-support/corpus"
import { temporaryDirectory } from "../test-support/temp-directory"
import { expectError, expectOk, issueText, snapshot, testEnvironment } from "../test-support/workspace"
import { createNodeEnvironment } from "../workspace/environment"
import { workspaceDirectory } from "../workspace/node-workspace"
import { createWorkspace, openWorkspace } from "../workspace/workspace"

// The core against real directories (spec 18.2). These tests run on Windows, macOS, and Linux in CI;
// what they check is the behavior that an in-memory filesystem cannot vouch for.

const environment = () => createNodeEnvironment({ appVersion: "0.0.0-test" })

async function realWorkspace() {
  const root = await temporaryDirectory()
  const fs = await workspaceDirectory(root, environment())
  expectOk(await createWorkspace(fs, environment(), { name: "On disk" }))
  return { root, fs }
}

/** The ID of a process that has ended. */
function deadProcessId(): number {
  const child = spawnSync(process.execPath, ["-e", ""])
  return child.pid
}

describe("a workspace on disk", () => {
  it("is created, used, closed, and opened again with everything in place", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    const created = expectOk(await session.createIssue({ title: "On disk", tags: ["a"], description: "First." }))
    const changed = expectOk(
      await session.applyChange(created.id, {
        type: "set-description",
        text: "Second.",
        baseHash: created.description.hash,
      }),
    )
    expectOk(await session.applyChange(created.id, { type: "set-status", value: "done", seen: "backlog" }))
    await session.close()

    const reopened = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))
    expect(reopened.workspaceId).toBe(session.workspaceId)
    expect(reopened.problems()).toEqual([])
    const [issue] = reopened.listActive()
    expect(issue).toMatchObject({ id: 1, title: "On disk", status: "done", tags: ["a"] })
    expect(expectOk(await reopened.getIssue(1)).description).toEqual({
      text: "Second.",
      hash: changed.description.hash,
    })
    expect(expectOk(await reopened.createIssue({ title: "Next" })).id).toBe(2)
    await reopened.close()

    const files = await snapshot(fs)
    expect(Object.keys(files).sort()).toEqual([
      ".napkid/.gitignore",
      ".napkid/config.yaml",
      ".napkid/history/000001/000001.json",
      ".napkid/history/000001/000001.md",
      ".napkid/history/000001/000002.json",
      ".napkid/history/000001/000002.md",
      ".napkid/history/000001/000003.json",
      ".napkid/history/000001/000003.md",
      ".napkid/history/000002/000001.json",
      ".napkid/history/000002/000001.md",
      ".napkid/state.json",
      "000001.md",
      "000002.md",
    ])
    // INV-6: the newest revision is the issue file, byte for byte.
    expect(files[".napkid/history/000001/000003.md"]).toBe(files["000001.md"])
    expect(
      (await readFile(join(root, "000001.md"))).equals(await readFile(join(root, ".napkid/history/000001/000003.md"))),
    ).toBe(true)
  })

  it("INV-12 scenario L: stores nothing that ties the workspace to this computer or this folder", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    expectOk(await session.createIssue({ title: "Portable" }))
    await session.close()
    const files = await snapshot(fs)
    for (const [path, content] of Object.entries(files)) {
      expect(content.includes(root), path).toBe(false)
      expect(content.includes(root.replaceAll("\\", "/")), path).toBe(false)
      expect(content.toLowerCase().includes(hostname().toLowerCase()), path).toBe(false)
      expect(content.includes("\r"), path).toBe(false)
    }

    // Copied to another place, as to another computer, it opens with nothing to repair.
    const copy = await temporaryDirectory()
    await cp(root, copy, { recursive: true })
    const moved = expectOk(await openWorkspace(await workspaceDirectory(copy, environment()), environment()))
    expect(moved.workspaceId).toBe(session.workspaceId)
    expect(moved.listActive().map((issue) => issue.title)).toEqual(["Portable"])
    expect(moved.problems()).toEqual([])
    await moved.close()
    expect(await snapshot(createNodeFileSystem(copy))).toEqual(files)
  })

  it("keeps the bytes of a CRLF file with a byte-order mark through a change", async () => {
    const { root, fs } = await realWorkspace()
    const fixture = loadCorpus().find((entry) => entry.name === "valid--bom-crlf")
    await writeFile(join(root, "000042.md"), fixture?.bytes ?? "")
    const session = expectOk(await openWorkspace(fs, environment()))
    expectOk(await session.applyChange(42, { type: "set-priority", value: "urgent", seen: "high" }))
    await session.close()
    const written = await readFile(join(root, "000042.md"))
    expect([...written.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = written.toString("utf8")
    expect(text).toContain("priority: urgent\r\n")
    expect(text.replaceAll("\r\n", "").includes("\n")).toBe(false)
  })

  it("checks the folder it is given (spec 5.8)", async () => {
    const root = await temporaryDirectory()
    await writeFile(join(root, "file"), "x")
    await mkdir(join(root, "real"))
    await symlink(join(root, "real"), join(root, "link"), "junction")
    await expect(workspaceDirectory(join(root, "missing"), environment())).rejects.toMatchObject({
      code: "WORKSPACE_NOT_FOUND",
    })
    await expect(workspaceDirectory(join(root, "file"), environment())).rejects.toMatchObject({
      code: "WORKSPACE_NOT_FOUND",
    })
    await expect(workspaceDirectory(join(root, "link"), environment())).rejects.toMatchObject({ code: "INVALID_PATH" })
    expectError(
      await openWorkspace(await workspaceDirectory(join(root, "real"), environment()), environment()),
      "WORKSPACE_NOT_FOUND",
    )
  })
})

describe("watching a real directory (spec 11.2, P4)", () => {
  it("notices files that another program creates, saves by rename, and deletes while the workspace is open", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    const shows = (expected: string[]) =>
      vi.waitFor(() => expect(session.listActive().map((issue) => issue.title)).toEqual(expected), {
        timeout: 15_000,
        interval: 50,
      })

    await writeFile(join(root, "000007.md"), issueText(7))
    await shows(["Issue 7"])

    // Many editors save by writing a second file and renaming it over the first.
    await writeFile(join(root, "000007.md.tmp"), issueText(7).replace("Issue 7", "Saved by rename"))
    await rename(join(root, "000007.md.tmp"), join(root, "000007.md"))
    await shows(["Saved by rename"])

    await writeFile(join(root, "notes.txt"), "not an issue")
    await rm(join(root, "000007.md"))
    await shows([])
    await session.close()
  }, 60_000)
})

describe("scenario I: symbolic links inside a workspace (INV-10)", () => {
  it("refuses to work through a link that points outside, and touches nothing there", async () => {
    const { root, fs } = await realWorkspace()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "precious.txt"), "do not touch")
    const session = expectOk(await openWorkspace(fs, environment()))
    // The history folder does not exist yet; another program puts a link in its place.
    await symlink(outside, join(root, ".napkid", "history"), "junction")

    const error = expectError(await session.createIssue({ title: "Through the link" }), "INVALID_PATH")
    expect(error.message).toContain("symbolic link")
    await session.close()
    expect(await snapshot(createNodeFileSystem(outside))).toEqual({ "precious.txt": "do not touch" })
    expect(await stat(join(root, "000001.md")).catch(() => null)).toBeNull()

    // A workspace with a link where its own folders belong does not open at all.
    const reopened = expectError(await openWorkspace(fs, environment()), "INVALID_PATH")
    expect(reopened.message).toBe("A symbolic link is in the way: .napkid/history")
    expect(await stat(join(root, ".napkid", "lock")).catch(() => null)).toBeNull()
    expect(await snapshot(createNodeFileSystem(outside))).toEqual({ "precious.txt": "do not touch" })
  })

  it("lists a linked issue file as a Problem and never reads or replaces what it points at", async (context) => {
    const { root, fs } = await realWorkspace()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "secret.md"), issueText(2))
    try {
      await symlink(join(outside, "secret.md"), join(root, "000002.md"), "file")
    } catch (error) {
      // Windows lets only privileged processes link to a file; a junction, tested above, needs none.
      if (process.platform === "win32") {
        context.skip()
      }
      throw error
    }
    const session = expectOk(await openWorkspace(fs, environment()))
    expect(session.listActive()).toEqual([])
    expect(session.problems()).toEqual([
      { path: "000002.md", code: "symlink", id: 2, message: "This is a symbolic link. napkid does not follow links." },
    ])
    expectError(await session.applyChange(2, { type: "set-title", value: "x", seen: "Issue 2" }), "ISSUE_READ_ONLY")
    expect(expectOk(await session.createIssue({ title: "Next to the link" })).id).toBe(3)
    await session.close()
    expect(await readFile(join(outside, "secret.md"), "utf8")).toBe(issueText(2))
  })
})

describe("scenario O: the lock and real processes (INV-14)", () => {
  it("takes over the lock of a process that has ended, and respects one that is running", async () => {
    const { root, fs } = await realWorkspace()
    const first = expectOk(await openWorkspace(fs, environment()))
    expectOk(await first.createIssue({ title: "Before" }))

    // This very process holds the lock and is alive.
    expectError(await openWorkspace(fs, environment()), "WORKSPACE_LOCKED")

    // The same lock, as a killed process would have left it.
    const lockPath = join(root, ".napkid", "lock")
    const lock = JSON.parse(await readFile(lockPath, "utf8"))
    await writeFile(lockPath, JSON.stringify({ ...lock, pid: deadProcessId() }))
    const logs: string[] = []
    const second = expectOk(
      await openWorkspace(
        fs,
        createNodeEnvironment({ appVersion: "0.0.0-test", log: (_level, message) => logs.push(message) }),
      ),
    )
    expect(logs.some((line) => line.includes("no longer running"))).toBe(true)
    expect(second.listActive().map((issue) => issue.title)).toEqual(["Before"])

    // The first instance finds out at its next write and stops.
    expectError(await first.createIssue({ title: "Too late" }), "WORKSPACE_LOCK_LOST")
    expect(expectOk(await second.createIssue({ title: "After" })).id).toBe(2)
    await first.close()
    await second.close()
    expect(await stat(lockPath).catch(() => null)).toBeNull()
  })
})

describe("emergency drafts on a real directory (spec 10.7)", () => {
  it("scenario G: a draft is replaced in place and found by the process that comes after a kill", async () => {
    const { root, fs } = await realWorkspace()
    const first = expectOk(await openWorkspace(fs, environment()))
    const issue = expectOk(await first.createIssue({ title: "On disk", description: "First." }))
    const draft = { issueId: issue.id, type: "description", baseHash: issue.description.hash } as const
    expectOk(await first.saveDraft({ ...draft, text: "one" }))
    // The second write renames over a file that exists, which is where systems differ.
    expectOk(await first.saveDraft({ ...draft, text: "two" }))
    const saved = await readFile(join(root, "000001.md"), "utf8")

    // Killed: the session is never closed, and the lock names a process that has ended.
    const lockPath = join(root, ".napkid", "lock")
    const lock = JSON.parse(await readFile(lockPath, "utf8"))
    await writeFile(lockPath, JSON.stringify({ ...lock, pid: deadProcessId() }))
    const second = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))

    expect(expectOk(await second.listDrafts()).map((entry) => entry.text)).toEqual(["two"])
    expect(await readFile(join(root, "000001.md"), "utf8")).toBe(saved)
    expectOk(await second.discardDraft({ issueId: issue.id, type: "description" }))
    expect(await readdir(join(root, ".napkid", "recovery", "drafts"))).toEqual([])
    await first.close()
    await second.close()
  })
})

describe("crashes on a real directory (INV-5)", () => {
  it("creating an issue is all or nothing at every crash point", async () => {
    const base = await temporaryDirectory()
    const prepare = createNodeFileSystem(base)
    expectOk(await createWorkspace(prepare, testEnvironment(), { name: "Crash" }))
    const setup = expectOk(await openWorkspace(prepare, testEnvironment()))
    expectOk(await setup.createIssue({ title: "Existing" }))
    await setup.close()
    const oldState = await snapshot(prepare)

    const attempt = async (
      directory: string,
      crash?: { mutation: number; variant: "before" | "partial" | "after" },
    ) => {
      const fs = createFaultFileSystem(createNodeFileSystem(directory), crash === undefined ? {} : { crash })
      const opened = await openWorkspace(fs, testEnvironment({ idSeed: 100 }))
      if (opened.ok) {
        await opened.data.createIssue({ title: "New", description: "Text." })
      }
      return fs
    }
    const complete = await temporaryDirectory()
    await cp(base, complete, { recursive: true })
    const counting = await attempt(complete)
    const newState = await snapshot(createNodeFileSystem(complete))
    expect(counting.mutations).toBeGreaterThanOrEqual(14)

    const outcomes = new Set<string>()
    // One state per call is enough here: the state before call n+1 is the state after call n, and the
    // in-memory sweep covers the calls that a crash can cut in half. The first call writes the lock.
    const points = [
      ...Array.from({ length: counting.mutations - 1 }, (_, index) => ({
        mutation: index + 1,
        variant: "before" as const,
      })),
      { mutation: counting.mutations - 1, variant: "after" as const },
    ]
    for (const crash of points) {
      const directory = await temporaryDirectory()
      await cp(base, directory, { recursive: true })
      const crashed = await attempt(directory, crash)
      expect(crashed.crashed).toBe(true)
      const real = createNodeFileSystem(directory)
      const reopened = expectOk(
        await openWorkspace(real, testEnvironment({ processId: 200, idSeed: 5000 + crash.mutation })),
      )
      const state = await snapshot(real)
      const isOld = JSON.stringify(state) === JSON.stringify(oldState)
      expect(
        isOld || JSON.stringify(state) === JSON.stringify(newState),
        `crash ${crash.variant} ${crash.mutation}`,
      ).toBe(true)
      outcomes.add(isOld ? "old" : "new")
      expect(Object.keys(state).filter((path) => path.startsWith(".napkid/recovery/"))).toEqual([])
      await reopened.close()
    }
    expect([...outcomes].sort()).toEqual(["new", "old"])
  }, 120_000)
})

describe("busy files on Windows (spec 10.1, P3)", () => {
  /** Holds a file open in another process, with no sharing, for the given time. */
  async function holdOpen(path: string, marker: string, milliseconds: number) {
    const script = `$f = [System.IO.File]::Open('${path}', 'Open', 'Read', 'None'); New-Item -ItemType File -Path '${marker}' | Out-Null; Start-Sleep -Milliseconds ${milliseconds}; $f.Close()`
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: "ignore" })
    for (let waited = 0; waited < 30_000; waited += 50) {
      if ((await stat(marker).catch(() => null)) !== null) {
        return child
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    child.kill()
    throw new Error("The helper process never opened the file")
  }

  it.runIf(process.platform === "win32")(
    "replaces a file that another program lets go of within the retry time",
    async () => {
      const root = await temporaryDirectory()
      const fs = createNodeFileSystem(root)
      await writeFile(join(root, "target.md"), "old")
      await writeFile(join(root, "staged.tmp"), "new")
      const child = await holdOpen(join(root, "target.md"), join(root, "ready"), 700)
      await fs.rename("staged.tmp", "target.md")
      expect(await readFile(join(root, "target.md"), "utf8")).toBe("new")
      child.kill()
    },
    60_000,
  )

  it.runIf(process.platform === "win32")(
    "gives up on a file that stays in use, reports it as busy, and leaves both files as they were",
    async () => {
      const root = await temporaryDirectory()
      const fs = createNodeFileSystem(root)
      await writeFile(join(root, "target.md"), "old")
      await writeFile(join(root, "staged.tmp"), "new")
      const child = await holdOpen(join(root, "target.md"), join(root, "ready"), 15_000)
      const started = Date.now()
      await expect(fs.rename("staged.tmp", "target.md")).rejects.toMatchObject({ reason: "busy", path: "target.md" })
      expect(Date.now() - started).toBeGreaterThanOrEqual(1900)
      child.kill()
      await new Promise((resolve) => child.once("exit", resolve))
      expect(await readFile(join(root, "target.md"), "utf8")).toBe("old")
      expect(await readFile(join(root, "staged.tmp"), "utf8")).toBe("new")
    },
    60_000,
  )
})
