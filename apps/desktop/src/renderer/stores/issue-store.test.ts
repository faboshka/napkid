import type { EmergencyDraft } from "@napkid/contracts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createFakeApi, type FakeApiOptions, fakeHash, issue } from "@/test/fake-api"
import { BACKUP_DELAY_MS, createIssueStore, dirtyIssues, isDirty } from "./issue-store"

function setup(options: FakeApiOptions["workspace"] = {}) {
  const fake = createFakeApi({
    workspace: { issues: [issue(1, { title: "First" })], descriptions: { 1: "Saved text." }, ...options },
  })
  const store = createIssueStore(fake.api)
  fake.api.issues.onChanged((event) => store.getState().issuesChanged(event))
  const entry = (id = 1) => {
    const found = store.getState().entries[id]
    if (found === undefined) {
      throw new Error(`No entry for issue ${id}.`)
    }
    return found
  }
  return { fake, store, entry, actions: store.getState() }
}

/** Lets the calls that are on their way finish. */
const settled = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("loading an issue for a view", () => {
  it("loads the issue once, however many views ask for it", async () => {
    const { fake, entry, actions } = setup()
    await Promise.all([actions.open(1), actions.open(1)])
    await actions.open(1)

    expect(entry().detail).toMatchObject({ id: 1, title: "First", description: { text: "Saved text." } })
    expect(fake.calls.filter((call) => call === "get")).toHaveLength(1)
  })

  it("INV-13: says that an issue is gone, or why it cannot be read, instead of showing nothing", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(7)
    expect(entry(7)).toMatchObject({ detail: null, unavailable: { kind: "gone" } })

    fake.failNext("get", { code: "PERMISSION_DENIED", message: "The file cannot be read." })
    await actions.open(1)
    expect(entry()).toMatchObject({
      detail: null,
      unavailable: { kind: "failed", message: "The file cannot be read." },
    })
  })

  it("forgets an issue no view shows, but never one with unsaved text", async () => {
    const { store, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Saved text. And more.")
    actions.release(1)
    expect(store.getState().entries[1]).toBeDefined()

    await actions.discardDraft(1)
    actions.release(1)
    expect(store.getState().entries[1]).toBeUndefined()
  })

  it("drops an answer that arrives for an issue that was released meanwhile", async () => {
    const { fake, store, actions } = setup()
    const release = fake.holdNext("get")
    const loading = actions.open(1)
    actions.release(1)
    release()
    await loading
    expect(store.getState().entries[1]).toBeUndefined()
  })
})

describe("changing fields (spec 8.3)", () => {
  it("sends the value the user saw along with the new one, and shows the result", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)

    expect(await actions.applyChange(1, { type: "set-priority", value: "high", seen: null })).toBe(true)

    expect(fake.applyRequests).toEqual([{ id: 1, change: { type: "set-priority", value: "high", seen: null } }])
    expect(entry()).toMatchObject({ detail: { priority: "high" }, error: null })
  })

  it("INV-1: after a conflict it shows the current value and the reason, and has changed nothing", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    fake.changeIssue(1, { fields: { priority: "low" } })
    // The window has not heard of the change yet when the user picks a value.
    expect(await actions.applyChange(1, { type: "set-priority", value: "high", seen: null })).toBe(false)

    expect(entry().detail?.priority).toBe("low")
    expect(entry().error).toContain("was changed in the meantime")
    expect(fake.issues()[0]?.priority).toBe("low")
  })

  it("INV-4: keeps showing the saved state when a change fails, with the reason", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    fake.failNext("applyChange", { code: "DISK_FULL", message: "There is no space left on the disk." })

    expect(await actions.applyChange(1, { type: "set-title", value: "Renamed", seen: "First" })).toBe(false)
    expect(entry()).toMatchObject({ detail: { title: "First" }, error: "There is no space left on the disk." })

    actions.dismissError(1)
    expect(entry().error).toBeNull()
    actions.fail(1, "Something else.")
    expect(entry().error).toBe("Something else.")
  })
})

describe("drafts of a description (spec 12.4, 8.1)", () => {
  it("starts from the saved text and counts as unsaved only while it differs from it", async () => {
    const { store, entry, actions } = setup()
    await actions.open(1)
    expect(isDirty(entry())).toBe(false)

    actions.startEditing(1)
    expect(entry().draft).toEqual({
      baseText: "Saved text.",
      baseHash: fakeHash("Saved text."),
      text: "Saved text.",
      conflict: null,
    })
    expect(isDirty(entry())).toBe(false)

    actions.setDraftText(1, "Saved text. More.")
    expect(isDirty(entry())).toBe(true)
    expect(dirtyIssues(store.getState())).toEqual([1])

    // Typing back to the saved text leaves nothing unsaved.
    actions.setDraftText(1, "Saved text.")
    expect(isDirty(entry())).toBe(false)
    expect(dirtyIssues(store.getState())).toEqual([])
  })

  it("saves against the description the draft started from, and leaves Write mode", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Rewritten.")

    expect(await actions.saveDescription(1)).toBe(true)

    expect(fake.applyRequests).toEqual([
      { id: 1, change: { type: "set-description", text: "Rewritten.", baseHash: fakeHash("Saved text.") } },
    ])
    expect(fake.description(1)).toBe("Rewritten.")
    expect(entry()).toMatchObject({
      draft: null,
      saving: false,
      error: null,
      detail: { description: { text: "Rewritten." } },
    })
  })

  it("keeps what was typed while a save was on its way as a new draft on top of the saved text", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "First version.")
    const release = fake.holdNext("applyChange")
    const saving = actions.saveDescription(1)
    expect(entry().saving).toBe(true)
    // A second save while one is running does nothing.
    expect(await actions.saveDescription(1)).toBe(false)
    actions.setDraftText(1, "First version. And a thought that came late.")
    release()

    expect(await saving).toBe(false)
    expect(fake.description(1)).toBe("First version.")
    expect(entry().draft).toEqual({
      baseText: "First version.",
      baseHash: fakeHash("First version."),
      text: "First version. And a thought that came late.",
      conflict: null,
    })
  })

  it("INV-4: keeps the text and says why when a save fails", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Not on disk yet.")
    fake.failNext("applyChange", { code: "FILE_BUSY", message: "Another program is using the file." })

    expect(await actions.saveDescription(1)).toBe(false)

    expect(entry()).toMatchObject({
      saving: false,
      error: "Another program is using the file.",
      draft: { text: "Not on disk yet.", conflict: null },
    })
    expect(fake.description(1)).toBe("Saved text.")
  })

  it("discarding leaves Write mode and changes nothing", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Thrown away.")
    await actions.discardDraft(1)

    expect(entry().draft).toBeNull()
    expect(fake.applyRequests).toEqual([])
    expect(fake.description(1)).toBe("Saved text.")
  })
})

describe("changes by other programs while an issue is open (spec 11.5)", () => {
  it("shows the external edit when nothing is unsaved", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    fake.changeIssue(1, { fields: { title: "Renamed outside" }, description: "Rewritten outside." })
    await settled()

    expect(entry().detail).toMatchObject({ title: "Renamed outside", description: { text: "Rewritten outside." } })
  })

  it("lets an editor without changes follow the file", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    fake.changeIssue(1, { description: "Rewritten outside." })
    await settled()

    expect(entry().draft).toEqual({
      baseText: "Rewritten outside.",
      baseHash: fakeHash("Rewritten outside."),
      text: "Rewritten outside.",
      conflict: null,
    })
  })

  it("keeps a draft when another region of the file changed, and saves it without a conflict", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "My text.")
    fake.changeIssue(1, { fields: { priority: "urgent" } })
    await settled()

    expect(entry()).toMatchObject({ detail: { priority: "urgent" }, draft: { text: "My text.", conflict: null } })
    expect(await actions.saveDescription(1)).toBe(true)
    expect(fake.description(1)).toBe("My text.")
    expect(fake.issues()[0]?.priority).toBe("urgent")
  })

  it("scenario B: marks the draft conflicted when its description changed, keeps both versions, and blocks saving", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "My text.")
    fake.changeIssue(1, { description: "Their text." })
    await settled()

    expect(entry().draft).toEqual({
      baseText: "Saved text.",
      baseHash: fakeHash("Saved text."),
      text: "My text.",
      conflict: { text: "Their text.", hash: fakeHash("Their text.") },
    })
    const before = fake.applyRequests.length
    expect(await actions.saveDescription(1)).toBe(false)
    expect(fake.applyRequests).toHaveLength(before)
    expect(entry().error).toContain("changed outside napkid")
    expect(fake.description(1)).toBe("Their text.")
  })

  it("scenario B: a save that the main process refuses as a conflict shows both versions too (INV-1)", async () => {
    const { fake } = setup()
    // This window never hears of the external change: only the save finds out.
    const deaf = createIssueStore(fake.api)
    await deaf.getState().open(1)
    deaf.getState().startEditing(1)
    deaf.getState().setDraftText(1, "My text.")
    fake.changeIssue(1, { description: "Their text." })

    expect(await deaf.getState().saveDescription(1)).toBe(false)

    expect(deaf.getState().entries[1]).toMatchObject({
      saving: false,
      detail: { description: { text: "Their text." } },
      draft: { text: "My text.", conflict: { text: "Their text." } },
    })
    expect(fake.description(1)).toBe("Their text.")
  })

  it("resolves a conflict by reloading: the editor takes the current text and the user's text is set aside", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "My text.")
    fake.changeIssue(1, { description: "Their text." })
    await settled()

    actions.reloadCurrentText(1)

    expect(entry()).toMatchObject({
      setAside: "My text.",
      error: null,
      draft: { baseText: "Their text.", text: "Their text.", conflict: null },
    })
    expect(isDirty(entry())).toBe(false)
    actions.dismissSetAside(1)
    expect(entry().setAside).toBeNull()
  })

  it("resolves a conflict by keeping one's own version: the next save replaces the text the user has now seen", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "My text.")
    fake.changeIssue(1, { description: "Their text." })
    await settled()

    actions.keepMyVersion(1)
    expect(entry().draft).toEqual({
      baseText: "Their text.",
      baseHash: fakeHash("Their text."),
      text: "My text.",
      conflict: null,
    })
    expect(await actions.saveDescription(1)).toBe(true)
    expect(fake.description(1)).toBe("My text.")
  })

  it("ends a conflict by itself when the file returns to what the draft started from, or to what the user typed", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "My text.")
    fake.changeIssue(1, { description: "Their text." })
    await settled()
    fake.changeIssue(1, { description: "Saved text." })
    await settled()
    expect(entry().draft).toMatchObject({ text: "My text.", conflict: null })

    fake.changeIssue(1, { description: "My text." })
    await settled()
    expect(entry().draft).toMatchObject({ baseText: "My text.", text: "My text.", conflict: null })
    expect(isDirty(entry())).toBe(false)
  })

  it("shows a deleted file as gone and keeps the draft, written to disk at once", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Unsaved when the file went away.")
    fake.removeIssue(1)
    await settled()

    expect(entry()).toMatchObject({
      unavailable: { kind: "gone" },
      detail: { title: "First" },
      draft: { text: "Unsaved when the file went away." },
    })
    expect(fake.drafts()).toMatchObject([{ issueId: 1, text: "Unsaved when the file went away." }])
    expect(await actions.saveDescription(1)).toBe(false)
    expect(entry().error).toContain("cannot be saved")
  })

  it("turns the view read-only when the file becomes a Problem, and editable again when it is fixed", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    fake.breakIssue(1, "The frontmatter is not valid YAML.")
    await settled()
    expect(entry()).toMatchObject({ unavailable: { kind: "read-only" }, detail: { title: "First" } })
    expect(entry().unavailable?.message).toContain("The frontmatter is not valid YAML.")
    actions.startEditing(1)
    expect(entry().draft).toBeNull()

    // The file comes back with the bytes it had. The event names the version the entry already holds,
    // and must not be taken for the echo of a change of its own.
    fake.repairIssue(1)
    await settled()
    expect(entry().unavailable).toBeNull()
    actions.startEditing(1)
    expect(entry().draft).not.toBeNull()
  })

  it("ignores the echo of its own change, and events for issues no view shows", async () => {
    const { fake, actions } = setup({ issues: [issue(1), issue(2)] })
    await actions.open(1)
    await actions.applyChange(1, { type: "set-priority", value: "high", seen: null })
    fake.changeIssue(2, { fields: { priority: "low" } })
    await settled()

    expect(fake.calls.filter((call) => call === "get")).toHaveLength(1)
  })
})

describe("emergency drafts (spec 10.7)", () => {
  it("writes the draft two seconds after typing stops, and not before", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "a")
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS - 1)
    actions.setDraftText(1, "ab")
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS - 1)
    expect(fake.saveDraftRequests).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    expect(fake.saveDraftRequests).toEqual([
      { issueId: 1, type: "description", baseHash: fakeHash("Saved text."), text: "ab" },
    ])
    expect(fake.applyRequests).toEqual([])
  })

  it("removes the backup when the text is typed back to what is saved, and when the draft is discarded", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "changed")
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS)
    expect(fake.drafts()).toHaveLength(1)

    actions.setDraftText(1, "Saved text.")
    await settled()
    expect(fake.drafts()).toEqual([])

    actions.setDraftText(1, "changed again")
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS)
    expect(fake.drafts()).toHaveLength(1)
    await actions.discardDraft(1)
    expect(fake.drafts()).toEqual([])
  })

  it("asks for nothing to be removed when no backup was written", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "changed")
    await actions.discardDraft(1)
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS * 2)

    expect(fake.saveDraftRequests).toEqual([])
    expect(fake.discardDraftRequests).toEqual([])
  })

  it("writes no backup for a text that is being saved, and none after the save", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "saved in time")
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS - 1)
    await actions.saveDescription(1)
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS * 2)

    expect(fake.saveDraftRequests).toEqual([])
    expect(fake.drafts()).toEqual([])
  })

  it("tries again after the next change when a backup could not be written", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    fake.failNext("saveDraft", { code: "DISK_FULL", message: "There is no space left on the disk." })
    actions.setDraftText(1, "a")
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS)
    expect(fake.drafts()).toEqual([])

    actions.setDraftText(1, "ab")
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS)
    expect(fake.drafts()).toMatchObject([{ text: "ab" }])
  })

  it("stops every timer when the workspace is left", async () => {
    const { fake, store, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "changed")
    actions.reset()
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS * 2)

    expect(fake.saveDraftRequests).toEqual([])
    expect(store.getState()).toMatchObject({ entries: {}, recoverable: [] })
  })
})

describe("recovering drafts after a crash (spec 10.7, scenario G)", () => {
  type DescriptionDraftFile = Extract<EmergencyDraft, { type: "description" }>
  const draft = (overrides: Partial<DescriptionDraftFile> = {}): DescriptionDraftFile => ({
    issueId: 1,
    type: "description",
    baseHash: fakeHash("Saved text."),
    savedAt: "2026-11-12T09:00:00Z",
    text: "Typed before the crash.",
    ...overrides,
  })

  it("lists the drafts that are on disk", async () => {
    const { store, actions } = setup({ drafts: [draft()] })
    await actions.loadRecoverable()
    expect(store.getState().recoverable).toEqual([draft()])
  })

  it("puts a recovered draft into the editor without changing the file", async () => {
    const { fake, store, entry, actions } = setup({ drafts: [draft()] })
    await actions.loadRecoverable()

    expect(await actions.recover(draft())).toBe(true)

    expect(entry().draft).toEqual({
      baseText: "Saved text.",
      baseHash: fakeHash("Saved text."),
      text: "Typed before the crash.",
      conflict: null,
    })
    expect(store.getState().recoverable).toEqual([])
    expect(fake.description(1)).toBe("Saved text.")
    expect(fake.applyRequests).toEqual([])
    // The draft on disk stays until the text is saved or discarded, and is not written a second time.
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS * 2)
    expect(fake.saveDraftRequests).toEqual([])
    expect(fake.drafts()).toHaveLength(1)

    expect(await actions.saveDescription(1)).toBe(true)
    expect(fake.description(1)).toBe("Typed before the crash.")
    expect(fake.drafts()).toEqual([])
  })

  it("shows a recovered draft together with the current text when the description changed since it started", async () => {
    const { fake, entry, actions } = setup({ drafts: [draft({ baseHash: fakeHash("An older text.") })] })
    await actions.loadRecoverable()

    expect(await actions.recover(draft({ baseHash: fakeHash("An older text.") }))).toBe(true)

    expect(entry().draft).toMatchObject({
      text: "Typed before the crash.",
      conflict: { text: "Saved text.", hash: fakeHash("Saved text.") },
    })
    expect(await actions.saveDescription(1)).toBe(false)
    expect(fake.description(1)).toBe("Saved text.")
  })

  it("discards a recovered draft only on request, and removes it from disk", async () => {
    const { fake, store, actions } = setup({ drafts: [draft()] })
    await actions.loadRecoverable()

    fake.failNext("discardDraft", { code: "FILE_BUSY", message: "Another program is using the file." })
    expect((await actions.discardRecoverable(draft())).ok).toBe(false)
    expect(store.getState().recoverable).toHaveLength(1)

    expect((await actions.discardRecoverable(draft())).ok).toBe(true)
    expect(store.getState().recoverable).toEqual([])
    expect(fake.drafts()).toEqual([])
    expect(fake.description(1)).toBe("Saved text.")
  })

  it("leaves a draft in the list when its issue cannot be edited, and never replaces text that is being typed", async () => {
    const { store, actions } = setup({ drafts: [draft({ issueId: 9 }), draft()] })
    await actions.loadRecoverable()

    expect(await actions.recover(draft({ issueId: 9 }))).toBe(false)
    expect(store.getState().recoverable).toHaveLength(2)

    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Being typed right now.")
    expect(await actions.recover(draft())).toBe(false)
    expect(store.getState().entries[1]?.draft?.text).toBe("Being typed right now.")
  })

  it("offers nothing when the drafts cannot be listed, and nothing that is already in an editor", async () => {
    const { fake, store, actions } = setup({ drafts: [draft()] })
    fake.failNext("listDrafts", { code: "INTERNAL_ERROR", message: "x" })
    await actions.loadRecoverable()
    expect(store.getState().recoverable).toEqual([])

    await actions.recover(draft())
    await actions.loadRecoverable()
    expect(store.getState().recoverable).toEqual([])
  })
})
