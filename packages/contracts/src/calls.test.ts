import { describe, expect, it } from "vitest"
import {
  APP_COMMANDS,
  FolderChoiceSchema,
  IssuesChangedEventSchema,
  issueCalls,
  MoveIssueRequestSchema,
  OpenWorkspaceRequestSchema,
  RecentWorkspaceSchema,
  WorkspaceStateSchema,
  WorkspaceStoppedEventSchema,
  workspaceCalls,
} from "./calls"
import { MoveTargetSchema } from "./issues"
import { defaultWorkspaceConfig } from "./workspace"

const recent = {
  key: "k-alpha",
  name: "Alpha",
  folder: "alpha",
  parent: "Projects",
  lastOpenedAt: "2026-11-12T09:00:00Z",
}

describe("workspace and issue calls", () => {
  it("describes the open workspace and the recent list without any path (spec 14.4)", () => {
    const state = { workspace: { id: "w", config: defaultWorkspaceConfig("Alpha") }, recent: [recent] }
    expect(WorkspaceStateSchema.parse(state)).toEqual(state)
    expect(WorkspaceStateSchema.parse({ workspace: null, recent: [] })).toEqual({ workspace: null, recent: [] })
    expect(RecentWorkspaceSchema.safeParse({ ...recent, path: "/home/someone/alpha" }).success).toBe(false)
    expect(WorkspaceStateSchema.safeParse({ ...state, root: "/home/someone/alpha" }).success).toBe(false)
    expect(
      FolderChoiceSchema.safeParse({
        token: "t",
        folder: "alpha",
        workspace: false,
        empty: true,
        issueCandidates: 0,
        path: "/x",
      }).success,
    ).toBe(false)
  })

  it("names a folder to open by a token or a recent key, with the confirmations of spec 10.5 and 10.8", () => {
    for (const request of [
      { token: "t" },
      { recentKey: "k" },
      { recentKey: "k", confirmTakeover: "lock" },
      { token: "t", setAside: "tx" },
      {},
    ]) {
      expect(OpenWorkspaceRequestSchema.safeParse(request).success, JSON.stringify(request)).toBe(true)
    }
    for (const request of [{ path: "/home/someone" }, { token: 1 }, { token: undefined }, null]) {
      expect(OpenWorkspaceRequestSchema.safeParse(request).success, JSON.stringify(request)).toBe(false)
    }
  })

  it("validates a move: the column, both neighbors, and the place the user saw (spec 8.1)", () => {
    const target = { status: "todo", previousId: 3, nextId: null, seen: { status: "backlog", rank: null } }
    expect(MoveTargetSchema.parse(target)).toEqual(target)
    expect(MoveIssueRequestSchema.safeParse({ id: 1, target }).success).toBe(true)
    for (const broken of [
      { ...target, previousId: 0 },
      { ...target, seen: { status: "backlog" } },
      { status: "todo" },
      { ...target, extra: 1 },
    ]) {
      expect(MoveTargetSchema.safeParse(broken).success, JSON.stringify(broken)).toBe(false)
    }
    expect(MoveIssueRequestSchema.safeParse({ id: 1.5, target }).success).toBe(false)
  })

  it("validates the requests of the other calls", () => {
    expect(workspaceCalls.create.request.safeParse({ token: "t", name: "Alpha" }).success).toBe(true)
    expect(workspaceCalls.create.request.safeParse({ name: "Alpha" }).success).toBe(false)
    expect(workspaceCalls.chooseStatus.request.safeParse({ id: 7, status: "todo" }).success).toBe(true)
    expect(workspaceCalls.chooseStatus.request.safeParse({ id: "7", status: "todo" }).success).toBe(false)
    expect(workspaceCalls.forgetRecent.request.safeParse({ key: "k" }).success).toBe(true)
    expect(workspaceCalls.chooseFolder.response.safeParse(null).success).toBe(true)
    expect(workspaceCalls.refresh.response.safeParse(null).success).toBe(true)
    expect(issueCalls.get.request.safeParse({ id: 1 }).success).toBe(true)
    expect(issueCalls.get.request.safeParse({ id: 0 }).success).toBe(false)
    expect(
      issueCalls.applyChange.request.safeParse({ id: 1, change: { type: "set-title", value: "x", seen: "y" } }).success,
    ).toBe(true)
    expect(issueCalls.applyChange.request.safeParse({ id: 1, change: { type: "set-rank", value: "x" } }).success).toBe(
      false,
    )
    expect(issueCalls.listActive.request.safeParse(undefined).success).toBe(true)
    expect(issueCalls.create.request.safeParse({ title: "x" }).success).toBe(true)
  })

  it("keeps events small: what changed, not the data (spec 13.3)", () => {
    expect(IssuesChangedEventSchema.parse({ type: "removed", id: 4 })).toEqual({ type: "removed", id: 4 })
    expect(IssuesChangedEventSchema.safeParse({ type: "changed", id: 4, title: "x" }).success).toBe(false)
    expect(WorkspaceStoppedEventSchema.safeParse({ code: "WORKSPACE_LOCK_LOST", message: "m" }).success).toBe(true)
    expect(WorkspaceStoppedEventSchema.safeParse({ code: "DISK_FULL", message: "m" }).success).toBe(false)
    expect(APP_COMMANDS).toEqual(["new-workspace", "open-workspace", "close-workspace", "refresh", "new-issue", "find"])
  })
})
