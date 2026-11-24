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

  it("INV-13 shows one message when a look finds the workspace gone: why it was closed, and nothing beside it", async () => {
    const { fake, store } = await opened()
    fake.api.workspace.onStopped((event) => store.getState().stopped(event.message))
    // As the main process does it: the workspace stops while the call is on its way, and the call fails.
    const release = fake.holdNext("refresh")
    const looking = store.getState().refresh()
    fake.emitStopped({
      code: "WORKSPACE_NOT_FOUND",
      message: "The folder of this workspace is gone or cannot be reached. The workspace has been closed here.",
    })
    fake.failNext("refresh", { code: "WORKSPACE_NOT_FOUND", message: "This workspace has been closed." })
    release()
    await looking

    expect(store.getState()).toMatchObject({
      workspace: null,
      issues: [],
      problems: [],
      error: null,
      notice: "The folder of this workspace is gone or cannot be reached. The workspace has been closed here.",
    })
    expect(fake.calls.filter((call) => call === "listActive")).toHaveLength(1)
  })

  it("forgets an error that was showing when the workspace stops, so that the reason stands alone", async () => {
    const { fake, store } = await opened()
    fake.failNext("refresh", { code: "PERMISSION_DENIED", message: "Not allowed." })
    await store.getState().refresh()
    expect(store.getState().error?.message).toBe("Not allowed.")
    store.getState().stopped("Another napkid instance took over this workspace. It has been closed here.")
    expect(store.getState()).toMatchObject({ error: null, workspace: null, issues: [] })
    expect(store.getState().notice).toContain("took over")
  })

  it("tries again to finish a change that waits, says why a try failed, and shows what it wrote when it is through", async () => {
    const { fake, store } = await opened()
    // As the app does: what the main process says about the workspace goes to the store.
    fake.api.workspace.onChanged((state) => void store.getState().stateChanged(state))
    const waiting = { operation: "Change issue 1", path: "000001.md", message: "In use by another program: 000001.md" }
    fake.makeWait(waiting, () => fake.changeIssue(1, { fields: { title: "Saved in the end" } }))
    await expect.poll(() => store.getState().workspace?.pending).toEqual(waiting)

    // The file is still in the way: the change keeps waiting, and the reason is there to be shown.
    fake.keepBlocked("In use by another program: 000001.md")
    await store.getState().retryPending()
    expect(store.getState()).toMatchObject({
      retrying: false,
      retryFailure: "Still blocked: In use by another program: 000001.md.",
    })
    expect(store.getState().workspace?.pending).toEqual(waiting)

    // One try at a time.
    fake.keepBlocked(null)
    const release = fake.holdNext("retryPending")
    const first = store.getState().retryPending()
    expect(store.getState()).toMatchObject({ retrying: true, retryFailure: null })
    await store.getState().retryPending()
    release()
    await first
    expect(fake.calls.filter((call) => call === "retryPending")).toHaveLength(2)

    expect(store.getState()).toMatchObject({ retrying: false, retryFailure: null })
    await expect.poll(() => store.getState().workspace?.pending).toBeNull()
    expect(store.getState().issues.find((entry) => entry.id === 1)?.title).toBe("Saved in the end")
  })

  it("forgets what a try said once nothing waits any more", async () => {
    const { fake, store } = await opened()
    fake.api.workspace.onChanged((state) => void store.getState().stateChanged(state))
    fake.makeWait({ operation: "Archive issue 2", path: "attachments/000002", message: "In use by another program" })
    await expect.poll(() => store.getState().workspace?.pending).not.toBeNull()
    fake.keepBlocked("In use by another program: attachments/000002")
    await store.getState().retryPending()
    expect(store.getState().retryFailure).not.toBeNull()
    // Finished from somewhere else, for example by the workspace being opened again.
    fake.makeWait(null)
    await expect.poll(() => store.getState().retryFailure).toBeNull()
  })
})
