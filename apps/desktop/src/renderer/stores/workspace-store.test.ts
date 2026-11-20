import { describe, expect, it } from "vitest"
import { createFakeApi, issue } from "@/test/fake-api"
import { createWorkspaceStore } from "./workspace-store"

async function opened() {
  const fake = createFakeApi({
    workspace: { issues: [issue(1, { rank: "a" }), issue(2, { rank: "b" }), issue(3, { status: "todo" })] },
  })
  const store = createWorkspaceStore(fake.api)
  await store.getState().load()
  return { fake, store }
}

describe("workspace store", () => {
  it("loads the open workspace with its issues and problems", async () => {
    const { store } = await opened()
    expect(store.getState()).toMatchObject({ ready: true, error: null, pendingOrder: null })
    expect(store.getState().workspace?.config.workspace.name).toBe("started")
    expect(store.getState().issues.map((entry) => entry.id)).toEqual([1, 2, 3])
  })

  it("shows the dropped order until the move is on disk, then the stored one (spec 8.4)", async () => {
    const { fake, store } = await opened()
    const order = { backlog: [2, 1], todo: [3] }
    const target = { status: "backlog", previousId: 2, nextId: null, seen: { status: "backlog", rank: "a" } }
    const moving = store.getState().moveIssue(1, target, order)
    expect(store.getState().pendingOrder).toEqual(order)
    await moving
    expect(store.getState().pendingOrder).toBeNull()
    expect(store.getState().error).toBeNull()
    expect(fake.moveRequests).toEqual([{ id: 1, target }])
    expect(store.getState().issues.map((entry) => entry.id)).toEqual([2, 1, 3])
  })

  it("puts the card back and says why when a move fails", async () => {
    const { fake, store } = await opened()
    fake.failNext("move", {
      code: "ISSUE_CONFLICT",
      message: "The position of issue 1 was changed in the meantime. Nothing was saved.",
    })
    const target = { status: "todo", previousId: null, nextId: 3, seen: { status: "backlog", rank: "a" } }
    await store.getState().moveIssue(1, target, { backlog: [2], todo: [1, 3] })
    expect(store.getState().pendingOrder).toBeNull()
    expect(store.getState().issues.map((entry) => `${entry.id}:${entry.status}`)).toEqual([
      "1:backlog",
      "2:backlog",
      "3:todo",
    ])
    expect(store.getState().error?.code).toBe("ISSUE_CONFLICT")
    store.getState().dismissError()
    expect(store.getState().error).toBeNull()
  })

  it("INV-13 keeps a failure visible when the main process does not answer", async () => {
    const fake = createFakeApi()
    const silent = {
      ...fake.api,
      workspace: { ...fake.api.workspace, getState: () => Promise.reject(new Error("gone")) },
    }
    const store = createWorkspaceStore(silent)
    await store.getState().load()
    expect(store.getState()).toMatchObject({
      ready: true,
      workspace: null,
      error: { message: "The application did not answer." },
    })
  })

  it("forgets the issues of a workspace when another one is opened, and reports a failed reload", async () => {
    const { fake, store } = await opened()
    const result = await store.getState().openWorkspace({ token: "other" })
    expect(result.ok).toBe(true)
    expect(store.getState().issues).toEqual([])
    fake.failNext("listActive", { code: "INTERNAL_ERROR", message: "Something went wrong inside napkid." })
    await store.getState().reloadIssues()
    expect(store.getState().error?.message).toBe("Something went wrong inside napkid.")
    fake.failNext("getProblems", { code: "INTERNAL_ERROR", message: "No problems list." })
    await store.getState().reloadProblems()
    expect(store.getState().error?.message).toBe("No problems list.")
    fake.failNext("close", { code: "INTERNAL_ERROR", message: "Could not close." })
    await store.getState().closeWorkspace()
    expect(store.getState().error?.message).toBe("Could not close.")
    fake.failNext("forgetRecent", { code: "INTERNAL_ERROR", message: "Could not forget." })
    await store.getState().forgetRecent("key-other")
    expect(store.getState().error?.message).toBe("Could not forget.")
    fake.failNext("chooseFolder", { code: "PERMISSION_DENIED", message: "Not allowed." })
    expect(await store.getState().chooseFolder()).toBeNull()
    expect(store.getState().error?.message).toBe("Not allowed.")
  })
})
