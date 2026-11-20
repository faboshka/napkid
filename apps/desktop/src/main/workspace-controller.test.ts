import type { IssuesChangedEvent, WorkspaceState, WorkspaceStoppedEvent } from "@napkid/contracts"
import { CoreError, createNodeEnvironment, type FileSystem } from "@napkid/core"
import { createMemoryFileSystem, type MemoryFileSystem } from "@napkid/core/testing"
import { describe, expect, it } from "vitest"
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
  const copied: string[] = []
  const environment = createNodeEnvironment({
    appVersion: "0.0.0-test",
    log: (level, message) => logs.push(`${level}: ${message}`),
  })
  const folder = (path: string): MemoryFileSystem => {
    const existing = folders.get(path) ?? createMemoryFileSystem()
    folders.set(path, existing)
    return existing
  }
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
      return folder(path)
    },
    chooseFolder: async () => next,
    revealPath: (file) => revealed.push(file),
    copyText: (text) => copied.push(text),
    onStateChanged: (state) => states.push(state),
    onIssuesChanged: (event: IssuesChangedEvent) => events.push(`${event.type}:${event.id}`),
    onProblemsChanged: () => events.push("problems"),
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
    copied,
    recent: () => recent,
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

  it("opens a workspace even when the recent list cannot be saved", async () => {
    const h = harness()
    const controller = createWorkspaceController({
      environment: createNodeEnvironment({ appVersion: "t", log: (_level, message) => h.logs.push(message) }),
      preferences: { recent: () => [], writeRecent: () => Promise.reject(new Error("disk full")) },
      openDirectory: async (where) => h.folder(where),
      chooseFolder: async () => path("boards", "alpha"),
      revealPath: () => undefined,
      copyText: () => undefined,
      onStateChanged: () => undefined,
      onIssuesChanged: () => undefined,
      onProblemsChanged: () => undefined,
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
