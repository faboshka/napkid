import { describe, expect, it } from "vitest"
import { createFakeApi, type FakeWorkspace, issue } from "@/test/fake-api"
import { createLifecycleStore, missingValueOf } from "./lifecycle-store"

const WORKSPACE: FakeWorkspace = {
  issues: [issue(1, { title: "Active" }), issue(2, { title: "Also active", status: "done" })],
  archived: [issue(5, { title: "Archived", status: "done" }), issue(6, { title: "Old status", status: "retired" })],
  trashed: [issue(8, { title: "Trashed", priority: "blocker" }), issue(9, { title: "Also trashed" })],
  attachments: { 8: ["shot.png", "notes.txt"] },
  descriptions: { 5: "What was done." },
}

function setup(workspace: FakeWorkspace = WORKSPACE) {
  const fake = createFakeApi({ workspace })
  const store = createLifecycleStore(fake.api)
  fake.api.lifecycle.onChanged((event) => store.getState().changed(event))
  return { fake, store, actions: store.getState() }
}

const ids = (rows: readonly { id: number }[] | null) => rows?.map((row) => row.id) ?? null

describe("the lists (spec 8.8, 8.10, 12.8)", () => {
  it("loads nothing until a view asks, then the list that was asked for", async () => {
    const { fake, store, actions } = setup()
    expect(store.getState().lists).toEqual({ archive: null, trash: null })
    expect(fake.calls).toEqual([])

    await actions.loadList("archive")
    expect(ids(store.getState().lists.archive)).toEqual([5, 6])
    expect(store.getState().lists.trash).toBeNull()
    expect(fake.calls).toEqual(["listArchived"])

    await actions.loadList("trash")
    await actions.loadUsage()
    expect(ids(store.getState().lists.trash)).toEqual([8, 9])
    expect(store.getState().usage).toMatchObject({ count: 2, attachmentBytes: 4096 })
  })

  it("asks again for what is on screen when the main process says a list changed, and for nothing else", async () => {
    const { fake, store, actions } = setup()
    await actions.loadList("trash")
    fake.calls.length = 0

    // The archive is not on screen: its change is not followed.
    expect((await actions.archive(1)).ok).toBe(true)
    expect(fake.calls).toEqual(["archive"])

    expect((await actions.trash(5, "archive")).ok).toBe(true)
    await expect.poll(() => ids(store.getState().lists.trash)).toEqual([5, 8, 9])
    expect(store.getState().lists.archive).toBeNull()
  })

  it("keeps the newest answer when a list is asked for twice", async () => {
    const { fake, store, actions } = setup()
    const release = fake.holdNext("listArchived")
    const first = actions.loadList("archive")
    await actions.archive(1)
    const second = actions.loadList("archive")
    await second
    expect(ids(store.getState().lists.archive)).toEqual([1, 5, 6])
    release()
    await first
    expect(ids(store.getState().lists.archive)).toEqual([1, 5, 6])
  })

  it("shows a failure and keeps what it had", async () => {
    const { fake, store, actions } = setup()
    await actions.loadList("archive")
    fake.failNext("listArchived", { code: "PERMISSION_DENIED", message: "Permission denied: .napkid/archive" })
    await actions.loadList("archive")
    expect(store.getState().error).toBe("Permission denied: .napkid/archive")
    expect(ids(store.getState().lists.archive)).toEqual([5, 6])
    actions.dismissError()
    expect(store.getState().error).toBeNull()

    fake.failNext("getTrashUsage", { code: "INTERNAL_ERROR", message: "No answer." })
    await actions.loadUsage()
    expect(store.getState()).toMatchObject({ error: "No answer.", usage: null })
  })
})

describe("an issue in full (spec 12.5)", () => {
  it("finds an issue in the archive or in the trash and reads it; one that is in neither is known as such", async () => {
    const { store, actions } = setup()
    expect(await actions.locate(5)).toMatchObject({ location: "archive", issue: { title: "Archived" } })
    expect(await actions.locate(8)).toMatchObject({ location: "trash", attachments: ["notes.txt", "shot.png"] })
    expect(await actions.locate(1)).toBeNull()
    expect(store.getState().details[5]?.issue.description.text).toBe("What was done.")
    expect(store.getState().details[8]?.location).toBe("trash")
    expect(store.getState().details[1]).toBeNull()
    expect(store.getState().details[2]).toBeUndefined()
  })

  it("reads the issue of the selected row, and follows it when it moves or leaves", async () => {
    const { store, actions } = setup()
    await actions.loadList("archive")
    actions.select("archive", 5)
    expect(store.getState().selected).toEqual({ archive: 5, trash: null })
    await expect.poll(() => store.getState().details[5]?.location).toBe("archive")

    await actions.trash(5, "archive")
    await expect.poll(() => store.getState().details[5]?.location).toBe("trash")

    await actions.bringBack(5, "trash")
    await expect.poll(() => store.getState().details[5]).toBeNull()
    actions.select("archive", null)
    expect(store.getState().selected.archive).toBeNull()
  })
})

describe("moving issues (spec 8.7)", () => {
  it("archives and trashes through the main process, and shows why when it refuses", async () => {
    const { fake, store, actions } = setup()
    expect((await actions.archive(1)).ok).toBe(true)
    expect((await actions.trash(2, "board")).ok).toBe(true)
    expect(fake.lifecycleRequests).toEqual([
      { call: "archive", request: { id: 1 } },
      { call: "trash", request: { id: 2, from: "board" } },
    ])
    expect(fake.stored("archive")).toEqual([1, 5, 6])
    expect(fake.stored("trash")).toEqual([2, 8, 9])

    const refused = await actions.archive(77)
    expect(refused.ok).toBe(false)
    expect(store.getState().error).toContain("Issue 77")
    // The next success clears it.
    await actions.trash(1, "archive")
    expect(store.getState().error).toBeNull()
  })

  it("brings an issue back in one go when nothing is missing", async () => {
    const { fake, store, actions } = setup()
    const back = await actions.bringBack(5, "archive")
    expect(back).toMatchObject({ ok: true, data: { id: 5, archivedAt: null } })
    expect(fake.issues().map((entry) => entry.id)).toContain(5)
    expect(fake.lifecycleRequests).toEqual([{ call: "unarchive", request: { id: 5 } }])
    expect(store.getState().error).toBeNull()
  })

  it("passes a missing status or priority on as a question, not as a failure, and sends the replacement", async () => {
    const { fake, store, actions } = setup()
    const first = await actions.bringBack(6, "archive")
    expect(first.ok).toBe(false)
    expect(first.ok ? null : missingValueOf(first.error)).toEqual({ field: "status", value: "retired" })
    expect(store.getState().error).toBeNull()
    expect(fake.stored("archive")).toEqual([5, 6])

    expect((await actions.bringBack(6, "archive", { status: "todo" })).ok).toBe(true)
    expect(fake.issues().find((entry) => entry.id === 6)?.status).toBe("todo")

    const second = await actions.bringBack(8, "trash")
    expect(second.ok ? null : missingValueOf(second.error)).toEqual({ field: "priority", value: "blocker" })
    expect(await actions.bringBack(8, "trash", { priority: null })).toMatchObject({
      ok: true,
      data: { priority: null },
    })
    expect(fake.lifecycleRequests.at(-1)).toEqual({ call: "restoreFromTrash", request: { id: 8, priority: null } })
  })

  it("shows a failure that is not a question", async () => {
    const { fake, store, actions } = setup()
    fake.failNext("unarchive", { code: "INVALID_PATH", message: '"attachments/000005" is in the way.' })
    const result = await actions.bringBack(5, "archive")
    expect(result.ok).toBe(false)
    expect(store.getState().error).toBe('"attachments/000005" is in the way.')
  })

  it("tells a missing value from every other refusal", () => {
    const error = (details: unknown, code: "VALIDATION_ERROR" | "ISSUE_CONFLICT" = "VALIDATION_ERROR") => ({
      code,
      message: "m",
      details,
    })
    expect(missingValueOf(error({ field: "status", value: "retired" }))).toEqual({ field: "status", value: "retired" })
    expect(missingValueOf(error({ field: "priority", value: "blocker" }))).toEqual({
      field: "priority",
      value: "blocker",
    })
    expect(missingValueOf(error({ field: "title", value: "x" }))).toBeNull()
    expect(missingValueOf(error({ field: "status" }))).toBeNull()
    expect(missingValueOf(error({ field: "status", value: 3 }))).toBeNull()
    expect(missingValueOf(error(undefined))).toBeNull()
    expect(missingValueOf(error(null))).toBeNull()
    expect(missingValueOf(error("status"))).toBeNull()
    expect(missingValueOf(error({ field: "status", value: "retired" }, "ISSUE_CONFLICT"))).toBeNull()
  })
})

describe("deleting for good (spec 8.11)", () => {
  it("deletes one issue or all of the trash, and reports whether it happened", async () => {
    const { fake, store, actions } = setup()
    await actions.loadList("trash")
    await actions.loadUsage()

    expect(await actions.deletePermanently(8)).toBe(true)
    await expect.poll(() => ids(store.getState().lists.trash)).toEqual([9])
    await expect.poll(() => store.getState().usage?.count).toBe(1)

    fake.failNext("emptyTrash", { code: "INVALID_PATH", message: "A symbolic link is in the way." })
    expect(await actions.emptyTrash()).toBe(false)
    expect(store.getState().error).toBe("A symbolic link is in the way.")
    expect(fake.stored("trash")).toEqual([9])

    expect(await actions.emptyTrash()).toBe(true)
    await expect.poll(() => ids(store.getState().lists.trash)).toEqual([])
    expect(store.getState().error).toBeNull()
    expect(await actions.deletePermanently(1)).toBe(false)
  })
})

describe("automatic archiving (spec 8.9)", () => {
  it("names the issues with unsaved text, and remembers what was archived until it is acknowledged", async () => {
    const { fake, store, actions } = setup()
    fake.makeDue([1, 2])

    await actions.archiveCompleted([2])
    expect(fake.lifecycleRequests).toEqual([{ call: "archiveCompleted", request: { unsaved: [2] } }])
    expect(store.getState().autoArchived).toEqual([1])
    expect(fake.issues().map((entry) => entry.id)).toEqual([2])

    // The next run adds to what the user has not seen yet.
    fake.makeDue([2])
    await actions.archiveCompleted([])
    expect(store.getState().autoArchived).toEqual([1, 2])
    actions.dismissAutoArchived()
    expect(store.getState().autoArchived).toEqual([])

    await actions.archiveCompleted([])
    expect(store.getState().autoArchived).toEqual([])
  })

  it("shows a failure of the run", async () => {
    const { fake, store, actions } = setup()
    fake.failNext("archiveCompleted", { code: "OPERATION_PENDING", message: "An earlier change is still waiting." })
    await actions.archiveCompleted([])
    expect(store.getState()).toMatchObject({ error: "An earlier change is still waiting.", autoArchived: [] })
  })
})

describe("what is on screen and what is not (spec 5.1)", () => {
  it("reads again on Refresh what a view has asked for, and nothing else", async () => {
    const { fake, store, actions } = setup()
    await actions.loadList("trash")
    await actions.loadUsage()
    await actions.locate(5)
    fake.calls.length = 0

    actions.reload()
    await expect.poll(() => fake.calls.filter((call) => call === "getStored").length).toBeGreaterThan(0)
    await expect.poll(() => [...fake.calls].sort()).toContain("getTrashUsage")
    expect(fake.calls).toContain("listTrashed")
    expect(fake.calls).not.toContain("listArchived")
    expect(store.getState().lists.archive).toBeNull()
  })

  it("lets go of a list and of an issue that no view shows, and drops their late answers", async () => {
    const { fake, store, actions } = setup()
    await actions.loadList("trash")
    await actions.loadUsage()
    await actions.locate(8)

    const release = fake.holdNext("listTrashed")
    const late = actions.loadList("trash")
    actions.release("trash")
    release()
    await late
    expect(store.getState()).toMatchObject({ lists: { archive: null, trash: null }, usage: null })

    const held = fake.holdNext("getStored")
    const located = actions.locate(8)
    actions.forget(8)
    held()
    await located
    expect(store.getState().details).toEqual({})

    // Nothing is on screen now, so a change in the trash makes nothing be read.
    fake.calls.length = 0
    await actions.deletePermanently(9)
    expect(fake.calls).toEqual(["deletePermanently"])
  })
})

describe("a workspace that is closed or replaced", () => {
  it("forgets everything, and drops answers that arrive afterwards", async () => {
    const { fake, store, actions } = setup()
    await actions.loadList("archive")
    actions.select("archive", 5)
    actions.fail("Something.")
    const release = fake.holdNext("listTrashed")
    const late = actions.loadList("trash")

    actions.reset()
    release()
    await late

    expect(store.getState()).toMatchObject({
      lists: { archive: null, trash: null },
      usage: null,
      details: {},
      selected: { archive: null, trash: null },
      error: null,
      autoArchived: [],
    })
  })
})
