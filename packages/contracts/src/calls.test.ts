import { describe, expect, it } from "vitest"
import {
  APP_COMMANDS,
  FolderChoiceSchema,
  IssuesChangedEventSchema,
  issueCalls,
  MoveIssueRequestSchema,
  OpenRecentRequestedEventSchema,
  OpenWorkspaceRequestSchema,
  RecentWorkspaceSchema,
  recoveryCalls,
  WorkspaceStateSchema,
  WorkspaceStoppedEventSchema,
  workspaceCalls,
} from "./calls"
import { MoveTargetSchema } from "./issues"
import { EMPTY_REGION_HASH } from "./recovery"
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
    const workspace = {
      id: "w",
      config: defaultWorkspaceConfig("Alpha"),
      configVersion: `sha256:${"a".repeat(64)}`,
      configIssues: [{ path: "statuses.default", message: "It does not exist." }],
      pending: null,
    }
    const state = { workspace, recent: [recent] }
    expect(WorkspaceStateSchema.parse(state)).toEqual(state)
    // A change that waits for a file is named by what it is, the file, and the reason: no ID, no journal.
    const waiting = { operation: "Change issue 1", path: "000001.md", message: "In use by another program: 000001.md" }
    expect(
      WorkspaceStateSchema.parse({ ...state, workspace: { ...workspace, pending: waiting } }).workspace?.pending,
    ).toEqual(waiting)
    expect(
      WorkspaceStateSchema.safeParse({ ...state, workspace: { ...workspace, pending: { ...waiting, id: "tx-1" } } })
        .success,
    ).toBe(false)
    expect(WorkspaceStateSchema.safeParse({ ...state, workspace: { ...workspace, pending: undefined } }).success).toBe(
      false,
    )
    expect(workspaceCalls.retryPending.request.safeParse(undefined).success).toBe(true)
    expect(workspaceCalls.retryPending.channel).toBe("workspace:retryPending")
    // The file of a Problem is named by its path in the workspace, and nothing else goes with it.
    for (const call of [workspaceCalls.openProblem, workspaceCalls.revealProblem]) {
      expect(call.request.parse({ path: "000007.md" })).toEqual({ path: "000007.md" })
      expect(call.request.safeParse({ path: "" }).success).toBe(false)
      expect(call.request.safeParse({ path: "a".repeat(1025) }).success).toBe(false)
      expect(call.request.safeParse({ path: "000007.md", absolute: "/home/someone/000007.md" }).success).toBe(false)
      expect(call.request.safeParse(undefined).success).toBe(false)
    }
    // A workspace stops for one of three reasons, each with words of its own.
    for (const code of ["WORKSPACE_LOCK_LOST", "WORKSPACE_RECOVERY_REQUIRED", "WORKSPACE_NOT_FOUND"]) {
      expect(WorkspaceStoppedEventSchema.safeParse({ code, message: "Why." }).success, code).toBe(true)
    }
    expect(WorkspaceStoppedEventSchema.safeParse({ code: "INTERNAL_ERROR", message: "Why." }).success).toBe(false)
    expect(workspaceCalls.openProblem.channel).toBe("workspace:openProblem")
    expect(workspaceCalls.revealProblem.channel).toBe("workspace:revealProblem")
    expect(workspaceCalls.openProblem.response.parse({ opened: false, message: "No program." })).toEqual({
      opened: false,
      message: "No program.",
    })
    expect(workspaceCalls.openProblem.response.safeParse({ opened: true }).success).toBe(false)
    expect(workspaceCalls.revealProblem.response.safeParse({ path: "/home/someone/000007.md" }).success).toBe(false)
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
    for (const call of [issueCalls.reveal, issueCalls.copyPath]) {
      expect(call.request.safeParse({ id: 3 }).success).toBe(true)
      // The file is named by its issue, never by a path (spec 14.4).
      expect(call.request.safeParse({ id: 3, path: "000003.md" }).success).toBe(false)
      expect(call.response.safeParse(null).success).toBe(true)
    }
  })

  it("validates emergency drafts: the issue, the region, the base it started from, and the text (spec 10.7)", () => {
    const draft = { issueId: 4, type: "description", baseHash: `sha256:${"a".repeat(64)}`, text: "unsaved" }
    expect(recoveryCalls.saveDraft.request.safeParse(draft).success).toBe(true)
    expect(recoveryCalls.saveDraft.request.safeParse({ ...draft, text: "" }).success).toBe(true)
    expect(recoveryCalls.saveDraft.request.safeParse({ ...draft, type: "title" }).success).toBe(false)
    expect(recoveryCalls.saveDraft.request.safeParse({ ...draft, baseHash: "abc" }).success).toBe(false)
    // The time is the main process's to set.
    expect(recoveryCalls.saveDraft.request.safeParse({ ...draft, savedAt: "2026-11-12T09:00:00Z" }).success).toBe(false)
    expect(recoveryCalls.discardDraft.request.safeParse({ issueId: 4, type: "description" }).success).toBe(true)
    expect(recoveryCalls.discardDraft.request.safeParse({ issueId: 4 }).success).toBe(false)
    expect(recoveryCalls.listDrafts.request.safeParse(undefined).success).toBe(true)
    expect(recoveryCalls.listDrafts.response.safeParse([{ ...draft, savedAt: "2026-11-12T09:00:00Z" }]).success).toBe(
      true,
    )
    expect(recoveryCalls.listDrafts.response.safeParse([draft]).success).toBe(false)
  })

  it("keeps a draft per region: the description, an update, or the update that is being written (spec 10.7)", () => {
    const draft = { issueId: 4, type: "update", updateId: "u-1", baseHash: `sha256:${"a".repeat(64)}`, text: "unsaved" }
    expect(recoveryCalls.saveDraft.request.safeParse(draft).success).toBe(true)
    expect(recoveryCalls.saveDraft.request.safeParse({ ...draft, updateId: null }).success).toBe(true)
    // Which update it is has to be said: leaving it out is not the same as the new one.
    const { updateId: _updateId, ...unnamed } = draft
    expect(recoveryCalls.saveDraft.request.safeParse(unnamed).success).toBe(false)
    expect(recoveryCalls.saveDraft.request.safeParse({ ...draft, updateId: "" }).success).toBe(false)
    expect(recoveryCalls.saveDraft.request.safeParse({ ...draft, type: "description" }).success).toBe(false)
    expect(recoveryCalls.discardDraft.request.safeParse({ issueId: 4, type: "update", updateId: "u-1" }).success).toBe(
      true,
    )
    expect(recoveryCalls.discardDraft.request.safeParse({ issueId: 4, type: "update", updateId: null }).success).toBe(
      true,
    )
    expect(recoveryCalls.discardDraft.request.safeParse({ issueId: 4, type: "update" }).success).toBe(false)
    expect(
      recoveryCalls.listDrafts.response.safeParse([{ ...draft, updateId: null, savedAt: "2026-11-12T09:00:00Z" }])
        .success,
    ).toBe(true)
    expect(EMPTY_REGION_HASH).toMatch(/^sha256:[0-9a-f]{64}$/)
  })

  it("keeps events small: what changed, not the data (spec 13.3)", () => {
    expect(IssuesChangedEventSchema.parse({ type: "removed", id: 4 })).toEqual({ type: "removed", id: 4 })
    expect(IssuesChangedEventSchema.safeParse({ type: "changed", id: 4, title: "x" }).success).toBe(false)
    expect(
      IssuesChangedEventSchema.safeParse({ type: "changed", id: 4, version: `sha256:${"b".repeat(64)}` }).success,
    ).toBe(true)
    expect(WorkspaceStoppedEventSchema.safeParse({ code: "WORKSPACE_LOCK_LOST", message: "m" }).success).toBe(true)
    expect(WorkspaceStoppedEventSchema.safeParse({ code: "DISK_FULL", message: "m" }).success).toBe(false)
    expect(OpenRecentRequestedEventSchema.safeParse({ key: "k-alpha" }).success).toBe(true)
    expect(OpenRecentRequestedEventSchema.safeParse({ key: "k-alpha", path: "/somewhere" }).success).toBe(false)
    expect(APP_COMMANDS).toEqual(["new-workspace", "open-workspace", "close-workspace", "refresh", "new-issue", "find"])
  })
})
