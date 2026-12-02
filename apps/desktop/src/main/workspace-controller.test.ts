import type { IssuesChangedEvent, WorkspaceState, WorkspaceStoppedEvent } from "@napkid/contracts"
import { CoreError, createNodeEnvironment, type FileSystem, FileSystemError } from "@napkid/core"
import {
  createFaultFileSystem,
  createMemoryFileSystem,
  type FaultPlan,
  type MemoryFileSystem,
} from "@napkid/core/testing"
import { createHash } from "node:crypto"
import { hostname } from "node:os"
import { describe, expect, it, vi } from "vitest"
import type { RecentEntry } from "./preferences-store"
import { createWorkspaceController } from "./workspace-controller"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function harness() {
  const folders = new Map<string, MemoryFileSystem>()
  let recent: RecentEntry[] = []
  let next: string | null = null
  const events: string[] = []
  const states: WorkspaceState[] = []
  const stopped: WorkspaceStoppedEvent[] = []
  const logs: string[] = []
  const revealed: string[] = []
  const opened: string[] = []
  let openTrouble = ""
  const copied: string[] = []
  /** Files outside the workspace that the user can attach, by absolute path. */
  const sources = new Map<string, { data: Uint8Array; size?: number }>()
  let picked: string[] = []
  let confirmLarge = false
  const confirmations: string[] = []
  const environment = createNodeEnvironment({
    appVersion: "0.0.0-test",
    log: (level, message) => logs.push(`${level}: ${message}`),
  })
  const folder = (path: string): MemoryFileSystem => {
    const existing = folders.get(path) ?? createMemoryFileSystem()
    folders.set(path, existing)
    return existing
  }
  /** What goes wrong in a folder, by its path: for example a file that another program holds. */
  const faults = new Map<string, FaultPlan>()
  /** The folders that are gone as a whole, as after a rename in the file manager. */
  const vanished = new Set<string>()
  const vanishable = (where: string, files: FileSystem): FileSystem =>
    new Proxy(files, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver) as unknown
        if (!vanished.has(where) || typeof value !== "function" || key === "watchDirectory") {
          return value
        }
        return key === "stat"
          ? async () => null
          : async (entry: string) => {
              throw new FileSystemError("not-found", entry)
            }
      },
    })
  const controller = createWorkspaceController({
    environment,
    preferences: {
      recent: () => recent,
      writeRecent: async (list) => {
        recent = [...list]
      },
    },
    openDirectory: async (path): Promise<FileSystem> => {
      if (path.includes("missing")) {
        throw new CoreError("WORKSPACE_NOT_FOUND", "The folder does not exist or cannot be reached.")
      }
      const plan = faults.get(path)
      return vanishable(path, plan === undefined ? folder(path) : createFaultFileSystem(folder(path), plan))
    },
    chooseFolder: async () => next,
    chooseFiles: async () => picked,
    sourceFile: async (file) => {
      const content = sources.get(file)
      if (content === undefined) {
        throw new Error("no such file")
      }
      return { size: content.size ?? content.data.byteLength, read: async () => content.data }
    },
    confirmLargeFile: async (name, bytes) => {
      confirmations.push(`${name}:${bytes}`)
      return confirmLarge
    },
    revealPath: (file) => revealed.push(file),
    openPath: async (file) => {
      opened.push(file)
      return openTrouble
    },
    copyText: (text) => copied.push(text),
    onStateChanged: (state) => states.push(state),
    onIssuesChanged: (event: IssuesChangedEvent) => events.push(`${event.type}:${event.id}`),
    onProblemsChanged: () => events.push("problems"),
    onAttachmentsChanged: (event) => events.push(`attachments:${event.id}`),
    onLifecycleChanged: (event) => events.push(`lifecycle:${event.location}`),
    onBulkProgress: (event) => events.push(`progress:${event.done}/${event.total}`),
    onStopped: (event) => stopped.push(event),
  })
  return {
    controller,
    folder,
    events,
    states,
    stopped,
    logs,
    revealed,
    opened,
    /** What the system says when it is asked to open a file: nothing when it worked. */
    systemAnswersOpenWith(trouble: string) {
      openTrouble = trouble
    },
    copied,
    sources,
    confirmations,
    pick(paths: string[]) {
      picked = paths
    },
    answerLargeFilesWith(answer: boolean) {
      confirmLarge = answer
    },
    recent: () => recent,
    /** Takes a folder away as a whole, also from under a workspace that is open. */
    vanish(where: string) {
      vanished.add(where)
    },
    /** Puts a folder back as it was when it went away, as a drive does that is plugged in again. */
    comeBack(where: string) {
      vanished.delete(where)
    },
    /** Makes the folder at a path fail the way the plan says, from the next time it is opened. */
    failIn(path: string, plan: FaultPlan) {
      faults.set(path, plan)
    },
    /** Picks a folder the way the dialog would, and returns the token for it. */
    async choose(path: string | null) {
      next = path
      const result = await controller.chooseFolder()
      if (!result.ok) {
        throw new Error(result.error.message)
      }
      return result.data
    },
  }
}

function data<T>(result: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`)
  }
  return result.data
}

const SEP = process.platform === "win32" ? "\\" : "/"
const path = (...parts: string[]) => (process.platform === "win32" ? `C:${SEP}` : SEP) + parts.join(SEP)

describe("workspace controller", () => {
  it("starts with no workspace and answers issue calls accordingly", async () => {
    const { controller } = harness()
    expect(controller.state()).toEqual({ workspace: null, recent: [] })
    expect(controller.listActive()).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    expect(controller.getProblems()).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    expect(await controller.createIssue({ title: "x" })).toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_NOT_FOUND" },
    })
    expect(await controller.refresh()).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    expect(data(await controller.close())).toEqual({ workspace: null, recent: [] })
  })

  it("describes a chosen folder without its path, and returns nothing when the dialog is cancelled", async () => {
    const h = harness()
    expect(await h.choose(null)).toBeNull()
    const files = h.folder(path("Users", "me", "Projects", "alpha"))
    await files.createExclusive("000001.md", encoder.encode("x"))
    await files.createExclusive("notes.txt", encoder.encode("x"))
    const choice = await h.choose(path("Users", "me", "Projects", "alpha"))
    expect(choice).toEqual({
      token: expect.any(String),
      folder: "alpha",
      workspace: false,
      empty: false,
      issueCandidates: 1,
    })
    expect(JSON.stringify(choice)).not.toContain("Users")
  })

  it("INV-12 creates a workspace, opens it, and remembers it without telling the renderer where it is", async () => {
    const h = harness()
    const where = path("Users", "me", "Projects", "alpha")
    const choice = await h.choose(where)
    const state = data(await h.controller.create({ token: choice?.token ?? "", name: "Project Alpha" }))
    expect(state.workspace?.config.workspace.name).toBe("Project Alpha")
    expect(state.recent).toEqual([
      {
        key: expect.stringMatching(/^[0-9a-f]{16}$/),
        name: "Project Alpha",
        folder: "alpha",
        parent: "Projects",
        lastOpenedAt: expect.any(String),
      },
    ])
    expect(JSON.stringify(state)).not.toContain("Users")
    expect(h.recent()[0]?.path).toBe(where)
    expect(h.states.at(-1)).toEqual(state)

    const issue = data(await h.controller.createIssue({ title: "First" }))
    expect(data(h.controller.listActive()).map((entry) => entry.title)).toEqual(["First"])
    expect(data(await h.controller.getIssue(issue.id)).title).toBe("First")
    data(
      await h.controller.applyChange({ id: issue.id, change: { type: "set-title", value: "Renamed", seen: "First" } }),
    )
    const second = data(await h.controller.createIssue({ title: "Second" }))
    data(
      await h.controller.moveIssue({
        id: issue.id,
        target: {
          status: "backlog",
          previousId: null,
          nextId: second.id,
          seen: { status: "backlog", rank: issue.rank },
        },
      }),
    )
    expect(data(h.controller.listActive()).map((entry) => entry.title)).toEqual(["Renamed", "Second"])
    expect(h.events).toEqual(["added:1", "changed:1", "added:2", "changed:1"])
    expect(data(h.controller.getProblems())).toEqual([])
  })

  it("opens a recent workspace by its key, closes the one that was open, and keeps the newest first", async () => {
    const h = harness()
    for (const name of ["alpha", "beta"]) {
      const choice = await h.choose(path("boards", name))
      data(await h.controller.create({ token: choice?.token ?? "", name }))
    }
    expect(h.controller.state().recent.map((entry) => entry.name)).toEqual(["beta", "alpha"])
    expect(await h.folder(path("boards", "alpha")).stat(".napkid/lock")).toBeNull()
    expect(await h.folder(path("boards", "beta")).stat(".napkid/lock")).not.toBeNull()

    const alpha = h.controller.state().recent[1]?.key ?? ""
    const state = data(await h.controller.open({ recentKey: alpha }))
    expect(state.workspace?.config.workspace.name).toBe("alpha")
    expect(state.recent.map((entry) => entry.name)).toEqual(["alpha", "beta"])
    expect(await h.folder(path("boards", "beta")).stat(".napkid/lock")).toBeNull()
    // Opening what is already open changes nothing.
    expect(data(await h.controller.open({ recentKey: alpha }))).toEqual(state)

    data(await h.controller.close())
    expect(h.controller.state().workspace).toBeNull()
    expect(await h.folder(path("boards", "alpha")).stat(".napkid/lock")).toBeNull()
    expect(data(await h.controller.forgetRecent(alpha)).recent.map((entry) => entry.name)).toEqual(["beta"])
  })

  it("keeps the open workspace when another one cannot be opened, and passes the reason on", async () => {
    const h = harness()
    const first = await h.choose(path("boards", "alpha"))
    data(await h.controller.create({ token: first?.token ?? "", name: "alpha" }))

    const empty = await h.choose(path("boards", "empty"))
    expect(await h.controller.open({ token: empty?.token ?? "" })).toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_NOT_FOUND" },
    })
    expect(await h.controller.open({ token: "made-up" })).toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_NOT_FOUND" },
    })
    expect(await h.controller.open({ recentKey: "made-up" })).toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_NOT_FOUND" },
    })
    expect(await h.controller.create({ token: first?.token ?? "", name: "" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    })
    expect(h.controller.state().workspace?.config.workspace.name).toBe("alpha")

    // A workspace that another instance holds: the details carry what the dialog needs (spec 10.8).
    const held = h.folder(path("boards", "held"))
    const other = harness()
    other.folder(path("boards", "held"))
    const heldChoice = await h.choose(path("boards", "held"))
    data(await h.controller.create({ token: heldChoice?.token ?? "", name: "held" }))
    data(
      await h.controller.open({
        recentKey: h.controller.state().recent.find((entry) => entry.name === "alpha")?.key ?? "",
      }),
    )
    const lock = JSON.parse(decoder.decode(await h.folder(path("boards", "alpha")).readFile(".napkid/lock")))
    await held.createExclusive(
      ".napkid/lock",
      encoder.encode(JSON.stringify({ ...lock, instance_id: "other", host: "elsewhere" })),
    )
    const locked = await h.controller.open({ token: heldChoice?.token ?? "" })
    expect(locked).toMatchObject({ ok: false, error: { code: "WORKSPACE_LOCKED", details: { sameHost: false } } })
    expect(h.controller.state().workspace?.config.workspace.name).toBe("alpha")
  })

  it("INV-14 takes one request for a workspace at a time: a second one waits, and is not refused by the lock that the first one holds", async () => {
    const h = harness()
    const where = path("boards", "interrupted")
    const choice = await h.choose(where)
    data(await h.controller.create({ token: choice?.token ?? "", name: "interrupted" }))
    data(await h.controller.close())
    // A change that was recorded and cannot be finished: its file is not what the change began with.
    const files = h.folder(where)
    const hashOf = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`
    const intended = "---\nid: 1\ntitle: Changed\nstatus: backlog\n---\n"
    await files.createExclusive("000001.md", encoder.encode("---\nid: 1\ntitle: As it is\nstatus: backlog\n---\n"))
    await files.makeDir(".napkid/recovery/transactions/interrupted-1")
    await files.createExclusive(".napkid/recovery/transactions/interrupted-1/0001", encoder.encode(intended))
    const record = {
      format: 1,
      id: "interrupted-1",
      created_at: "2026-11-20T10:00:00Z",
      operation: "Change issue 1",
      steps: [
        {
          op: "put",
          staged: ".napkid/recovery/transactions/interrupted-1/0001",
          target: "000001.md",
          before: hashOf("What the file held when the change began."),
          after: hashOf(intended),
        },
      ],
    }
    await files.createExclusive(
      ".napkid/recovery/transactions/interrupted-1.json",
      encoder.encode(`${JSON.stringify(record)}\n`),
    )
    const recentKey = h.controller.state().recent[0]?.key ?? ""

    // What a window sends that is told to try again and, before the answer is there, to set the change aside.
    const [again, aside] = await Promise.all([
      h.controller.open({ recentKey }),
      h.controller.open({ recentKey, setAside: "interrupted-1" }),
    ])
    expect(again).toMatchObject({ ok: false, error: { code: "WORKSPACE_RECOVERY_REQUIRED" } })
    expect(data(aside).workspace?.config.workspace.name).toBe("interrupted")
    // The file is as it was: the change was set aside, not applied.
    expect(data(h.controller.listActive()).map((issue) => issue.title)).toEqual(["As it is"])

    // Closing is a request like the others: one that follows an opening at once closes what that opened.
    data(await h.controller.close())
    const [opened, closed] = await Promise.all([h.controller.open({ recentKey }), h.controller.close()])
    expect(data(opened).workspace).not.toBeNull()
    expect(data(closed).workspace).toBeNull()
    expect(h.controller.state().workspace).toBeNull()
    expect(await files.stat(".napkid/lock")).toBeNull()

    // And so is creating: the workspace it makes is closed by the request behind it.
    const fresh = await h.choose(path("boards", "fresh"))
    const [made, shut] = await Promise.all([
      h.controller.create({ token: fresh?.token ?? "", name: "fresh" }),
      h.controller.close(),
    ])
    expect(data(made).workspace?.config.workspace.name).toBe("fresh")
    expect(data(shut).workspace).toBeNull()
    expect(h.controller.state().workspace).toBeNull()
    expect(await h.folder(path("boards", "fresh")).stat(".napkid/lock")).toBeNull()

    // The same workspace asked for twice, as by a click that came double: the second finds it open.
    const [once, twice] = await Promise.all([h.controller.open({ recentKey }), h.controller.open({ recentKey })])
    expect(data(twice)).toEqual(data(once))
    data(await h.controller.close())

    // A request that fails does not hold up the one behind it.
    const [missing, after] = await Promise.all([
      h.controller.open({ token: "made-up" }),
      h.controller.open({ recentKey }),
    ])
    expect(missing).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    expect(data(after).workspace?.config.workspace.name).toBe("interrupted")
  })

  it("reports a folder that is gone", async () => {
    const h = harness()
    await expect(h.choose(path("boards", "missing"))).rejects.toThrow("does not exist")
  })

  it("forwards changes made by other programs, and closes the workspace when its lock is taken", async () => {
    const h = harness()
    const choice = await h.choose(path("boards", "alpha"))
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    const files = h.folder(path("boards", "alpha"))
    await files.createExclusive("000007.md", encoder.encode("not an issue"))
    data(await h.controller.refresh())
    expect(h.events).toEqual(["problems"])
    expect(data(h.controller.getProblems())).toMatchObject([{ path: "000007.md", code: "frontmatter-missing" }])
    expect(await h.controller.chooseStatus({ id: 7, status: "todo" })).toMatchObject({
      ok: false,
      error: { code: "ISSUE_READ_ONLY" },
    })

    await files.remove(".napkid/lock")
    expect(await h.controller.createIssue({ title: "x" })).toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_LOCK_LOST" },
    })
    await new Promise((resolve) => setImmediate(resolve))
    expect(h.stopped).toEqual([
      {
        code: "WORKSPACE_LOCK_LOST",
        message: "Another napkid instance took over this workspace. It has been closed here.",
      },
    ])
    expect(h.controller.state().workspace).toBeNull()
    expect(h.states.at(-1)?.workspace).toBeNull()
  })

  it("INV-13 closes a workspace whose folder is gone and says that, and keeps it in the recent list", async () => {
    const h = harness()
    const root = path("boards", "alpha")
    const choice = await h.choose(root)
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    data(await h.controller.createIssue({ title: "First" }))

    h.vanish(root)
    // The window gets the focus and asks for a look.
    expect(await h.controller.refresh()).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    expect(h.stopped).toEqual([
      {
        code: "WORKSPACE_NOT_FOUND",
        message: "The folder of this workspace is gone or cannot be reached. The workspace has been closed here.",
      },
    ])
    await vi.waitFor(() => expect(h.states.at(-1)?.workspace).toBeNull())
    expect(h.controller.state().workspace).toBeNull()
    // It may come back, on a drive that is plugged in again: the entry stays for that.
    expect(h.controller.state().recent.map((entry) => entry.name)).toEqual(["alpha"])
  })

  it("INV-14 opens a workspace again whose folder came back with the lock this napkid left in it, and asks nothing", async () => {
    const h = harness()
    const root = path("boards", "alpha")
    const choice = await h.choose(root)
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    data(await h.controller.createIssue({ title: "First" }))
    h.vanish(root)
    await h.controller.refresh()
    await vi.waitFor(() => expect(h.states.at(-1)?.workspace).toBeNull())

    // The lock is still in the folder, a moment old, and names this process, which is running.
    h.comeBack(root)
    const key = h.controller.state().recent[0]?.key ?? ""
    const state = data(await h.controller.open({ recentKey: key }))
    expect(state.workspace?.config.workspace.name).toBe("alpha")
    expect(data(h.controller.listActive()).map((issue) => issue.title)).toEqual(["First"])
    expect(h.logs).toContain("warn: Took back the lock that this napkid had left on the workspace.")
    // And it is its lock again: a change goes through.
    data(await h.controller.createIssue({ title: "Second" }))
  })

  it("INV-14 is refused by a lock that this napkid did not leave, however alike it looks", async () => {
    const h = harness()
    const root = path("boards", "alpha")
    const choice = await h.choose(root)
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    const key = h.controller.state().recent[0]?.key ?? ""
    data(await h.controller.close())
    // A lock of this computer and this process, fresh, with an instance ID that was never this napkid's.
    await h.folder(root).createExclusive(
      ".napkid/lock",
      encoder.encode(
        JSON.stringify({
          format: 1,
          instance_id: "another-instance",
          host: hostname(),
          pid: process.pid,
          app_version: "t",
          acquired_at: "2026-11-12T09:00:00Z",
          refreshed_at: new Date().toISOString(),
        }),
      ),
    )
    expect(await h.controller.open({ recentKey: key })).toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_LOCKED", message: "This workspace is open in another napkid window." },
    })
  })

  it("reveals and copies the path of an issue file without handing it to the renderer (spec 14.4)", async () => {
    const h = harness()
    expect(h.controller.revealIssue(1)).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    const choice = await h.choose(path("boards", "alpha"))
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    data(await h.controller.createIssue({ title: "First" }))

    expect(h.controller.revealIssue(1)).toEqual({ ok: true, data: null })
    expect(h.controller.copyIssuePath(1)).toEqual({ ok: true, data: null })
    const file = path("boards", "alpha", "000001.md")
    expect(h.revealed).toEqual([file])
    expect(h.copied).toEqual([file])

    // Only an issue of the open workspace can be named: the caller never supplies a path.
    for (const result of [h.controller.revealIssue(2), h.controller.copyIssuePath(2)]) {
      expect(result).toMatchObject({ ok: false, error: { code: "ISSUE_NOT_FOUND" } })
    }
    expect(h.revealed).toHaveLength(1)
    expect(h.copied).toHaveLength(1)
  })

  it("opens and reveals the file of a Problem, and no other file, without handing a path to the renderer (spec 11.6)", async () => {
    const h = harness()
    for (const result of [await h.controller.openProblem("000007.md"), await h.controller.revealProblem("000007.md")]) {
      expect(result).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    }
    const root = path("boards", "alpha")
    const choice = await h.choose(root)
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    data(await h.controller.createIssue({ title: "Fine" }))
    await h.folder(root).createExclusive("000007.md", encoder.encode("not an issue"))
    data(await h.controller.refresh())
    expect(data(h.controller.getProblems()).map((problem) => problem.path)).toEqual(["000007.md"])

    expect(data(await h.controller.openProblem("000007.md"))).toEqual({ opened: true, message: "" })
    expect(data(await h.controller.revealProblem("000007.md"))).toBeNull()
    expect(h.opened).toEqual([path("boards", "alpha", "000007.md")])
    expect(h.revealed).toEqual([path("boards", "alpha", "000007.md")])

    // Only a path of the list is taken: not an issue that is fine, not the configuration while it
    // is fine, nothing that climbs out of the folder, and no path of this machine.
    for (const other of [
      "000001.md",
      ".napkid/config.yaml",
      "../alpha/000007.md",
      path("boards", "alpha", "000007.md"),
    ]) {
      for (const result of [await h.controller.openProblem(other), await h.controller.revealProblem(other)]) {
        expect(result).toMatchObject({ ok: false, error: { code: "INVALID_PATH" } })
      }
    }
    expect(h.opened).toHaveLength(1)
    expect(h.revealed).toHaveLength(1)

    // When the system has no program for the file, the answer says so and is no failure of the app.
    h.systemAnswersOpenWith("No application is associated with this file.")
    const refused = data(await h.controller.openProblem("000007.md"))
    expect(refused.opened).toBe(false)
    expect(refused.message).toContain("Reveal in file manager")
    expect(h.logs.filter((line) => line.startsWith("error"))).toEqual([])
  })

  it("INV-10 does not hand a symbolic link to another program, also when a file became one after it was listed", async () => {
    const h = harness()
    const root = path("boards", "alpha")
    const choice = await h.choose(root)
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    const files = h.folder(root)
    files.addSymlink("000008.md")
    await files.createExclusive("000009.md", encoder.encode("not an issue"))
    await files.createExclusive("000010.md", encoder.encode("not an issue"))
    data(await h.controller.refresh())
    expect(data(h.controller.getProblems()).map((problem) => `${problem.path} ${problem.code}`)).toEqual([
      "000008.md symlink",
      "000009.md frontmatter-missing",
      "000010.md frontmatter-missing",
    ])

    expect(await h.controller.openProblem("000008.md")).toMatchObject({ ok: false, error: { code: "INVALID_PATH" } })
    // The link itself can be shown where it is: showing follows nothing.
    expect(data(await h.controller.revealProblem("000008.md"))).toBeNull()

    // What is there now counts, not what was there when the list was made.
    await files.remove("000009.md")
    files.addSymlink("000009.md")
    await files.remove("000010.md")
    expect(await h.controller.openProblem("000009.md")).toMatchObject({ ok: false, error: { code: "INVALID_PATH" } })
    for (const result of [await h.controller.openProblem("000010.md"), await h.controller.revealProblem("000010.md")]) {
      expect(result).toMatchObject({
        ok: false,
        error: { code: "INVALID_PATH", message: expect.stringContaining("not there") },
      })
    }
    expect(h.opened).toEqual([])
    expect(h.revealed).toEqual([path("boards", "alpha", "000008.md")])
  })

  it("opens the configuration that another program broke, by its place below the workspace (spec 7.10)", async () => {
    const h = harness()
    const root = path("boards", "alpha")
    const choice = await h.choose(root)
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    const files = h.folder(root)
    await files.remove(".napkid/config.yaml")
    await files.createExclusive(".napkid/config.yaml", encoder.encode("statuses: [\n"))
    data(await h.controller.refresh())
    expect(data(h.controller.getProblems()).map((problem) => problem.path)).toEqual([".napkid/config.yaml"])

    expect(data(await h.controller.openProblem(".napkid/config.yaml"))).toEqual({ opened: true, message: "" })
    expect(h.opened).toEqual([path("boards", "alpha", ".napkid", "config.yaml")])
  })

  it("keeps, lists, and discards emergency drafts in the open workspace (spec 10.7)", async () => {
    const h = harness()
    const draft = { issueId: 1, type: "description", baseHash: "", text: "not saved yet" } as const
    expect(await h.controller.listDrafts()).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    expect(await h.controller.saveDraft(draft)).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    const choice = await h.choose(path("boards", "alpha"))
    data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    const issue = data(await h.controller.createIssue({ title: "First", description: "Saved." }))

    data(await h.controller.saveDraft({ ...draft, baseHash: issue.description.hash }))
    expect(data(await h.controller.listDrafts())).toMatchObject([{ issueId: 1, text: "not saved yet" }])
    const files = h.folder(path("boards", "alpha"))
    expect(decoder.decode(await files.readFile("000001.md"))).toContain("Saved.")

    data(await h.controller.discardDraft({ issueId: 1, type: "description" }))
    expect(data(await h.controller.listDrafts())).toEqual([])
  })

  async function withIssue() {
    const h = harness()
    const choice = await h.choose(path("boards", "alpha"))
    const state = data(await h.controller.create({ token: choice?.token ?? "", name: "alpha" }))
    const issue = data(await h.controller.createIssue({ title: "First", description: "Saved." }))
    h.events.length = 0
    return { ...h, issue, workspaceId: state.workspace?.id ?? "" }
  }

  it("attaches the files the user picks under their own names, and nothing when the dialog is cancelled", async () => {
    const h = await withIssue()
    expect(data(await h.controller.chooseAttachments(1))).toEqual([])

    h.sources.set(path("home", "shot.png"), { data: encoder.encode("PNG") })
    h.sources.set(path("home", "notes.txt"), { data: encoder.encode("notes") })
    h.pick([path("home", "shot.png"), path("home", "notes.txt")])
    const attached = data(await h.controller.chooseAttachments(1))

    expect(attached.map((attachment) => [attachment.name, attachment.size, attachment.image])).toEqual([
      ["shot.png", 3, true],
      ["notes.txt", 5, false],
    ])
    const files = h.folder(path("boards", "alpha"))
    expect(decoder.decode(await files.readFile("attachments/000001/shot.png"))).toBe("PNG")
    expect(data(await h.controller.listAttachments(1)).map((attachment) => attachment.name)).toEqual([
      "notes.txt",
      "shot.png",
    ])
    expect(h.events).toEqual(["attachments:1", "attachments:1"])
    // No answer of these calls holds a path (spec 14.4).
    expect(JSON.stringify(attached)).not.toContain("home")
  })

  it("asks before it attaches a file above 100 MB, and leaves it out on a no (spec 8.6)", async () => {
    const h = await withIssue()
    const large = 100 * 1024 * 1024 + 1
    h.sources.set(path("home", "video.mp4"), { data: encoder.encode("x"), size: large })
    h.sources.set(path("home", "exactly.bin"), { data: encoder.encode("x"), size: large - 1 })
    const request = { id: 1, paths: [path("home", "video.mp4"), path("home", "exactly.bin")], data: [] }

    expect(data(await h.controller.importAttachments(request)).map((attachment) => attachment.name)).toEqual([
      "exactly.bin",
    ])
    expect(h.confirmations).toEqual([`video.mp4:${large}`])

    h.answerLargeFilesWith(true)
    expect(
      data(await h.controller.importAttachments({ ...request, paths: [path("home", "video.mp4")] })),
    ).toMatchObject([{ name: "video.mp4" }])
  })

  it("names pasted image data by the time it was pasted, and keeps the name of other pasted data", async () => {
    const h = await withIssue()
    const attached = data(
      await h.controller.importAttachments({
        id: 1,
        paths: [],
        data: [
          { name: "image.png", type: "image/png", bytes: encoder.encode("png") },
          { name: "", type: "image/jpeg", bytes: encoder.encode("jpeg") },
          { name: "table.csv", type: "text/csv", bytes: encoder.encode("a,b") },
          { name: "", type: "application/octet-stream", bytes: encoder.encode("?") },
        ],
      }),
    )
    expect(attached.map((attachment) => attachment.name)).toEqual([
      expect.stringMatching(/^pasted-\d{8}-\d{6}\.png$/),
      expect.stringMatching(/^pasted-\d{8}-\d{6}\.jpg$/),
      "table.csv",
      "pasted",
    ])
  })

  it("attaches nothing from a source that is not a readable file, and says which", async () => {
    const h = await withIssue()
    const result = await h.controller.importAttachments({ id: 1, paths: [path("home", "a folder")], data: [] })
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } })
    expect(result.ok ? "" : result.error.message).toContain('"a folder" cannot be attached')
    expect(data(await h.controller.listAttachments(1))).toEqual([])
  })

  it("reveals and deletes an attachment by the name the list shows, never by a path (spec 14.4, INV-10)", async () => {
    const h = await withIssue()
    h.sources.set(path("home", "shot.png"), { data: encoder.encode("PNG") })
    data(await h.controller.importAttachments({ id: 1, paths: [path("home", "shot.png")], data: [] }))

    expect(await h.controller.revealAttachment({ id: 1, name: "shot.png" })).toEqual({ ok: true, data: null })
    expect(h.revealed).toEqual([path("boards", "alpha", "attachments", "000001", "shot.png")])
    for (const name of ["../../000001.md", "missing.png", "SHOT.PNG"]) {
      expect(await h.controller.revealAttachment({ id: 1, name })).toMatchObject({
        ok: false,
        error: { code: "VALIDATION_ERROR" },
      })
      expect(await h.controller.deleteAttachment({ id: 1, name })).toMatchObject({
        ok: false,
        error: { code: "VALIDATION_ERROR" },
      })
    }
    expect(h.revealed).toHaveLength(1)

    data(await h.controller.deleteAttachment({ id: 1, name: "shot.png" }))
    expect(data(await h.controller.listAttachments(1))).toEqual([])
  })

  it("hands the attachment protocol an image of the open workspace, and nothing else", async () => {
    const h = await withIssue()
    h.sources.set(path("home", "shot.png"), { data: encoder.encode("PNG") })
    h.sources.set(path("home", "page.html"), { data: encoder.encode("<script>") })
    data(
      await h.controller.importAttachments({
        id: 1,
        paths: [path("home", "shot.png"), path("home", "page.html")],
        data: [],
      }),
    )
    const target = { workspaceId: h.workspaceId, issueId: 1, name: "shot.png" }

    const image = await h.controller.readAttachment(target)
    expect(image?.contentType).toBe("image/png")
    expect(decoder.decode(image?.data)).toBe("PNG")
    expect(await h.controller.readAttachment({ ...target, name: "page.html" })).toBeNull()
    expect(await h.controller.readAttachment({ ...target, name: "../000001.md" })).toBeNull()
    expect(await h.controller.readAttachment({ ...target, issueId: 2 })).toBeNull()
    // An address made for another workspace is good for nothing here.
    expect(await h.controller.readAttachment({ ...target, workspaceId: "another" })).toBeNull()
    data(await h.controller.close())
    expect(await h.controller.readAttachment(target)).toBeNull()
  })

  it("lists, reads, and restores revisions of the open workspace (spec 9)", async () => {
    const h = await withIssue()
    const changed = data(
      await h.controller.applyChange({ id: 1, change: { type: "set-priority", value: "high", seen: null } }),
    )
    expect(data(await h.controller.listRevisions(1)).map((revision) => revision.events[0]?.type)).toEqual([
      "issue_created",
      "field_changed",
    ])
    expect(data(await h.controller.getRevision({ id: 1, revision: 1 }))).toMatchObject({
      revision: 1,
      damaged: false,
      issue: { title: "First", priority: null },
    })
    const restored = data(await h.controller.restoreRevision({ id: 1, revision: 1, seenVersion: changed.version }))
    expect(restored.priority).toBeNull()
    expect(data(await h.controller.listRevisions(1))).toHaveLength(3)
  })

  it("moves issues through archive and trash in the open workspace, and says which list changed (spec 8.7)", async () => {
    const { controller, choose, events, folder } = harness()
    data(await controller.create({ token: (await choose(path("w", "alpha")))?.token ?? "", name: "Alpha" }))
    data(await controller.createIssue({ title: "One", status: "done" }))
    data(await controller.createIssue({ title: "Two" }))
    events.length = 0

    expect(data(await controller.archiveIssue(1))).toBeNull()
    expect(events).toEqual(["removed:1", "lifecycle:archive"])
    expect(data(await controller.listStored("archive")).map((row) => [row.id, row.title])).toEqual([[1, "One"]])
    const archived = data(await controller.getStored({ id: 1, location: "archive" }))
    expect(archived).toMatchObject({ location: "archive", attachments: [], revisions: 2, issue: { title: "One" } })
    // What crosses to the page names no folder (spec 14.4).
    expect(JSON.stringify(archived)).not.toContain(path("w"))

    events.length = 0
    expect(data(await controller.unarchiveIssue({ id: 1 })).unarchivedAt).not.toBeNull()
    expect(events).toEqual(["added:1", "lifecycle:archive"])

    events.length = 0
    data(await controller.trashIssue({ id: 2, from: "board" }))
    expect(events).toEqual(["removed:2", "lifecycle:trash"])
    expect(data(await controller.getTrashUsage())).toMatchObject({ count: 1, attachmentBytes: 0 })
    expect(data(await controller.listStored("trash")).map((row) => row.id)).toEqual([2])
    expect(data(await controller.restoreFromTrash({ id: 2 })).restoredAt).not.toBeNull()
    data(await controller.trashIssue({ id: 2, from: "board" }))
    data(await controller.trashIssue({ id: 1, from: "board" }))
    events.length = 0
    expect(data(await controller.deletePermanently(2))).toBeNull()
    expect(data(await controller.emptyTrash())).toEqual({ deleted: 1 })
    expect(events).toEqual(["lifecycle:trash", "lifecycle:trash"])
    expect(await folder(path("w", "alpha")).stat(".napkid/history/000001")).toBeNull()
    expect(data(await controller.createIssue({ title: "Three" })).id).toBe(3)
  })

  it("archives completed issues only when asked, and only those that are due (spec 8.9)", async () => {
    const { controller, choose } = harness()
    data(await controller.create({ token: (await choose(path("w", "alpha")))?.token ?? "", name: "Alpha" }))
    data(await controller.createIssue({ title: "Just finished", status: "done" }))
    // Completed a moment ago: nothing is due, whatever the window says about unsaved text.
    expect(data(await controller.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })
    expect(controller.listActive()).toMatchObject({ ok: true, data: [{ id: 1 }] })
  })

  it("saves a configuration, and tells the window, the title, and the recent list what the workspace is now (spec 7.7)", async () => {
    const h = harness()
    const { controller } = h
    const created = data(
      await controller.create({ token: (await h.choose(path("w", "alpha")))?.token ?? "", name: "Alpha" }),
    )
    const version = created.workspace?.configVersion ?? ""
    expect(version).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(created.workspace?.configIssues).toEqual([])
    const config = structuredClone(created.workspace?.config)
    if (config === undefined) {
      throw new Error("No configuration")
    }
    config.workspace.name = "Renamed"
    h.states.length = 0

    const request = { config, seen: version, statusReplacements: {}, priorityReplacements: {}, unsaved: [] }
    expect(data(await controller.updateConfig(request))).toEqual({ rewritten: 0 })
    await vi.waitFor(() => expect(h.states).toHaveLength(1))

    expect(h.states[0]?.workspace).toMatchObject({ config: { workspace: { name: "Renamed" } }, configIssues: [] })
    expect(h.states[0]?.workspace?.configVersion).not.toBe(version)
    expect(h.states[0]?.recent.map((entry) => entry.name)).toEqual(["Renamed"])
    expect(h.recent().map((entry) => entry.name)).toEqual(["Renamed"])
    expect(JSON.stringify(h.states[0])).not.toContain(path("w"))
    // The same request again was made from a version that is gone.
    expect(await controller.updateConfig(request)).toMatchObject({ ok: false, error: { code: "CONFIG_CONFLICT" } })
    expect(data(await controller.listConfigRevisions()).map((entry) => [entry.revision, entry.current])).toEqual([
      [1, false],
      [2, true],
    ])
    expect(data(await controller.getConfigRevision({ revision: 1 })).config?.workspace.name).toBe("Alpha")
    const seen = controller.state().workspace?.configVersion ?? ""
    expect(data(await controller.restoreConfigRevision({ revision: 1, seen, unsaved: [] }))).toEqual({ rewritten: 0 })
    await vi.waitFor(() => expect(h.recent().map((entry) => entry.name)).toEqual(["Alpha"]))
  })

  it("rewrites issues for a deleted status and for a renamed tag, and says how far it is (spec 7.6, 7.7)", async () => {
    const { controller, choose, events, folder } = harness()
    const created = data(
      await controller.create({ token: (await choose(path("w", "alpha")))?.token ?? "", name: "Alpha" }),
    )
    data(await controller.createIssue({ title: "One", status: "todo", tags: ["a"] }))
    data(await controller.createIssue({ title: "Two", status: "todo", tags: ["a"] }))
    data(await controller.archiveIssue(2))
    expect(data(await controller.getConfigUsage()).statuses).toEqual({ todo: { active: 1, archived: 1 } })
    expect(data(await controller.listTags())).toEqual([{ tag: "a", active: 1, archived: 1 }])
    const config = structuredClone(created.workspace?.config)
    if (config === undefined) {
      throw new Error("No configuration")
    }
    config.statuses.options = config.statuses.options.filter((option) => option.id !== "todo")
    const request = {
      config,
      seen: created.workspace?.configVersion ?? "",
      statusReplacements: {},
      priorityReplacements: {},
      unsaved: [],
    }
    events.length = 0

    // What the change needs is asked for, and nothing has happened yet.
    expect(await controller.updateConfig(request)).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", details: { reason: "replacement-needed", statuses: ["todo"] } },
    })
    expect(events).toEqual([])
    expect(data(await controller.updateConfig({ ...request, statusReplacements: { todo: "backlog" } }))).toEqual({
      rewritten: 2,
    })
    const progress = events.filter((event) => event.startsWith("progress:"))
    expect(progress.length).toBeGreaterThan(1)
    expect(progress.at(-1)?.split(":")[1]?.split("/")[0]).toBe(progress.at(-1)?.split("/")[1])
    expect(events.filter((event) => !event.startsWith("progress:"))).toEqual(["changed:1", "lifecycle:archive"])
    expect(data(controller.listActive()).map((issue) => issue.status)).toEqual(["backlog"])

    events.length = 0
    expect(data(await controller.renameTag({ from: "a", to: "area", unsaved: [] }))).toEqual({ rewritten: 2 })
    expect(events.filter((event) => !event.startsWith("progress:"))).toEqual(["changed:1", "lifecycle:archive"])
    expect(data(await controller.mergeTags({ from: ["area"], into: "zone", unsaved: [] }))).toEqual({ rewritten: 2 })
    expect(data(await controller.listTags()).map((entry) => entry.tag)).toEqual(["zone"])
    const archived = decoder.decode(await folder(path("w", "alpha")).readFile(".napkid/archive/000002.md"))
    expect(archived).toContain("status: backlog")
    expect(archived).toContain("  - zone\n")
  })

  it("answers the configuration, history, and tag calls without a workspace like every other call", async () => {
    const { controller } = harness()
    const seen = `sha256:${"a".repeat(64)}`
    const answers = [
      await controller.getConfigUsage(),
      await controller.listConfigRevisions(),
      await controller.getConfigRevision({ revision: 1 }),
      await controller.restoreConfigRevision({ revision: 1, seen, unsaved: [] }),
      await controller.listTags(),
      await controller.renameTag({ from: "a", to: "b", unsaved: [] }),
      await controller.mergeTags({ from: ["a"], into: "b", unsaved: [] }),
    ]
    for (const answer of answers) {
      expect(answer).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    }
  })

  it("says in the state of the workspace that a change waits for a file, and finishes it on request (spec 10.4)", async () => {
    const h = harness()
    const where = path("w", "alpha")
    // Another program holds the file of the first issue for the first two tries to write it.
    h.failIn(where, { failures: [{ operation: "rename", path: "000001.md", reason: "busy", times: 2 }] })
    data(await h.controller.create({ token: (await h.choose(where))?.token ?? "", name: "Alpha" }))
    expect(h.controller.state().workspace?.pending).toBeNull()
    h.states.length = 0

    expect(await h.controller.createIssue({ title: "First" })).toMatchObject({
      ok: false,
      error: { code: "OPERATION_PENDING" },
    })
    // The window is told, with what waits, for which file, and why. No ID of a journal, and no path of the folder.
    expect(h.states).toHaveLength(1)
    expect(h.states[0]?.workspace?.pending).toEqual({
      operation: "Create issue 1",
      path: "000001.md",
      message: "In use by another program: 000001.md",
    })
    expect(JSON.stringify(h.states[0])).not.toContain(path("w"))
    expect(data(h.controller.listActive())).toEqual([])

    // Still held: the change keeps waiting, and nothing new is said about the workspace.
    expect(await h.controller.retryPending()).toMatchObject({ ok: false, error: { code: "OPERATION_PENDING" } })
    expect(h.states).toHaveLength(1)
    expect(h.controller.state().workspace?.pending).not.toBeNull()

    expect(data(await h.controller.retryPending())).toBeNull()
    expect(h.states.at(-1)?.workspace?.pending).toBeNull()
    expect(data(h.controller.listActive()).map((issue) => issue.title)).toEqual(["First"])
    expect(h.events).toEqual(["added:1"])
    // With nothing waiting, trying again is answered at once and changes nothing.
    expect(data(await h.controller.retryPending())).toBeNull()
    data(await h.controller.close())
    expect(await h.controller.retryPending()).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
  })

  it("answers the lifecycle calls without a workspace like every other call", async () => {
    const { controller } = harness()
    const answers = [
      await controller.archiveIssue(1),
      await controller.unarchiveIssue({ id: 1 }),
      await controller.trashIssue({ id: 1, from: "board" }),
      await controller.restoreFromTrash({ id: 1 }),
      await controller.deletePermanently(1),
      await controller.emptyTrash(),
      await controller.listStored("archive"),
      await controller.getStored({ id: 1, location: "trash" }),
      await controller.getTrashUsage(),
      await controller.archiveCompleted({ unsaved: [] }),
    ]
    for (const answer of answers) {
      expect(answer).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    }
  })

  it("answers the attachment and history calls without a workspace like every other call", async () => {
    const h = harness()
    for (const result of [
      await h.controller.listAttachments(1),
      await h.controller.chooseAttachments(1),
      await h.controller.importAttachments({ id: 1, paths: [], data: [] }),
      await h.controller.deleteAttachment({ id: 1, name: "a" }),
      await h.controller.revealAttachment({ id: 1, name: "a" }),
      await h.controller.listRevisions(1),
      await h.controller.getRevision({ id: 1, revision: 1 }),
      await h.controller.restoreRevision({ id: 1, revision: 1, seenVersion: "" }),
    ]) {
      expect(result).toMatchObject({ ok: false, error: { code: "WORKSPACE_NOT_FOUND" } })
    }
  })

  it("opens a workspace even when the recent list cannot be saved", async () => {
    const h = harness()
    const controller = createWorkspaceController({
      environment: createNodeEnvironment({ appVersion: "t", log: (_level, message) => h.logs.push(message) }),
      preferences: { recent: () => [], writeRecent: () => Promise.reject(new Error("disk full")) },
      openDirectory: async (where) => h.folder(where),
      chooseFolder: async () => path("boards", "alpha"),
      chooseFiles: async () => [],
      sourceFile: () => Promise.reject(new Error("unused")),
      confirmLargeFile: async () => false,
      revealPath: () => undefined,
      openPath: async () => "",
      copyText: () => undefined,
      onStateChanged: () => undefined,
      onIssuesChanged: () => undefined,
      onProblemsChanged: () => undefined,
      onAttachmentsChanged: () => undefined,
      onLifecycleChanged: () => undefined,
      onBulkProgress: () => undefined,
      onStopped: () => undefined,
    })
    const choice = data(await controller.chooseFolder())
    const state = data(await controller.create({ token: choice?.token ?? "", name: "alpha" }))
    expect(state.workspace).not.toBeNull()
    expect(h.logs.at(-1)).toContain("could not be saved")
    expect(await controller.forgetRecent("x")).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } })
    data(await controller.close())
  })
})
