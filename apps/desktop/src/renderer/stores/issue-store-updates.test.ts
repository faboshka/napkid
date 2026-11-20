import { EMPTY_REGION_HASH, type EmergencyDraft } from "@napkid/contracts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createFakeApi, type FakeApiOptions, fakeHash, issue, update } from "@/test/fake-api"
import {
  BACKUP_DELAY_MS,
  createIssueStore,
  draftOf,
  isDirty,
  NEW_UPDATE,
  type Region,
  unsavedRegions,
} from "./issue-store"

const FIRST = update("u-a", "The first update.")
const SECOND = update("u-b", "The second update.", { at: "2026-11-03T10:00:00Z" })
const first: Region = { update: "u-a" }

function setup(options: FakeApiOptions["workspace"] = {}) {
  const fake = createFakeApi({
    workspace: {
      issues: [issue(1, { title: "First" })],
      descriptions: { 1: "Saved text." },
      updates: { 1: [FIRST, SECOND] },
      ...options,
    },
  })
  const store = createIssueStore(fake.api)
  fake.api.issues.onChanged((event) => store.getState().issuesChanged(event))
  const entry = () => {
    const found = store.getState().entries[1]
    if (found === undefined) {
      throw new Error("No entry for issue 1.")
    }
    return found
  }
  const texts = () => entry().detail?.updates.map((entry) => entry.text)
  return { fake, store, entry, texts, actions: store.getState() }
}

/** Lets the calls that are on their way finish. */
const settled = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("drafts of updates (spec 8.5, 12.4)", () => {
  it("edits an update in a draft of its own, and saves it against the text the user saw", async () => {
    const { fake, entry, texts, actions } = setup()
    await actions.open(1)

    actions.startEditing(1, first)
    expect(draftOf(entry(), first)).toEqual({
      baseText: "The first update.",
      baseHash: FIRST.hash,
      text: "The first update.",
      conflict: null,
    })
    expect(entry().draft).toBeNull()
    expect(isDirty(entry())).toBe(false)

    actions.setDraftText(1, "The first update, reworded.", first)
    expect(unsavedRegions(entry())).toEqual([first])

    expect(await actions.saveRegion(1, first)).toBe(true)
    expect(fake.applyRequests.at(-1)?.change).toEqual({
      type: "edit-update",
      updateId: "u-a",
      text: "The first update, reworded.",
      seenHash: FIRST.hash,
    })
    expect(texts()).toEqual(["The first update, reworded.", "The second update."])
    expect(entry().detail?.updates[0]?.editedAt).not.toBeNull()
    expect(entry().updateDrafts).toEqual({})
    expect(isDirty(entry())).toBe(false)
  })

  it("writes a new update in a draft that starts empty, and adds it at the end", async () => {
    const { fake, entry, texts, actions } = setup()
    await actions.open(1)

    actions.startEditing(1, NEW_UPDATE)
    expect(draftOf(entry(), NEW_UPDATE)).toMatchObject({ baseText: "", baseHash: EMPTY_REGION_HASH, text: "" })
    actions.setDraftText(1, "A third one.", NEW_UPDATE)
    expect(unsavedRegions(entry())).toEqual([NEW_UPDATE])

    expect(await actions.saveRegion(1, NEW_UPDATE)).toBe(true)
    expect(fake.applyRequests.at(-1)?.change).toEqual({ type: "add-update", text: "A third one." })
    expect(texts()).toEqual(["The first update.", "The second update.", "A third one."])
    expect(entry().updateDrafts).toEqual({})
  })

  it("starts no draft for an update the issue does not have", async () => {
    const { entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1, { update: "u-nowhere" })
    expect(entry().updateDrafts).toEqual({})
  })

  it("keeps what was typed while a new update was being added as a draft of that update", async () => {
    const { fake, entry, texts, actions } = setup()
    await actions.open(1)
    actions.startEditing(1, NEW_UPDATE)
    actions.setDraftText(1, "A third one.", NEW_UPDATE)

    const release = fake.holdNext("applyChange")
    const saving = actions.saveRegion(1, NEW_UPDATE)
    actions.setDraftText(1, "A third one. And more.", NEW_UPDATE)
    release()

    expect(await saving).toBe(false)
    expect(texts()).toEqual(["The first update.", "The second update.", "A third one."])
    const added = entry().detail?.updates.at(-1)
    expect(draftOf(entry(), NEW_UPDATE)).toBeNull()
    expect(draftOf(entry(), { update: added?.id ?? "" })).toEqual({
      baseText: "A third one.",
      baseHash: added?.hash,
      text: "A third one. And more.",
      conflict: null,
    })
  })

  it("INV-4: keeps the text of an update and says why when it cannot be saved", async () => {
    const { fake, entry, texts, actions } = setup()
    await actions.open(1)
    actions.startEditing(1, NEW_UPDATE)

    expect(await actions.saveRegion(1, NEW_UPDATE)).toBe(false)
    expect(entry().error).toBe("An update needs some text.")

    actions.setDraftText(1, "A third one.", NEW_UPDATE)
    fake.failNext("applyChange", { code: "PERMISSION_DENIED", message: "The file cannot be written." })
    expect(await actions.saveRegion(1, NEW_UPDATE)).toBe(false)
    expect(entry()).toMatchObject({ saving: false, error: "The file cannot be written." })
    expect(draftOf(entry(), NEW_UPDATE)?.text).toBe("A third one.")
    expect(texts()).toEqual(["The first update.", "The second update."])
  })

  it("saves every region with unsaved text, and stops at the first one that cannot be saved", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Saved text. And more.")
    actions.startEditing(1, first)
    actions.setDraftText(1, "The first update, reworded.", first)
    actions.startEditing(1, { update: "u-b" })
    actions.startEditing(1, NEW_UPDATE)
    actions.setDraftText(1, "A third one.", NEW_UPDATE)
    expect(unsavedRegions(entry())).toEqual(["description", first, NEW_UPDATE])

    fake.failNext("applyChange", { code: "PERMISSION_DENIED", message: "The file cannot be written." })
    expect(await actions.saveAll(1)).toBe(false)
    expect(fake.applyRequests).toHaveLength(1)
    expect(unsavedRegions(entry())).toEqual(["description", first, NEW_UPDATE])

    expect(await actions.saveAll(1)).toBe(true)
    expect(fake.applyRequests.slice(1).map((request) => request.change.type)).toEqual([
      "set-description",
      "edit-update",
      "add-update",
    ])
    expect(isDirty(entry())).toBe(false)
    // An editor without changes is not closed by saving the others.
    expect(draftOf(entry(), { update: "u-b" })).not.toBeNull()
  })

  it("discards every draft of an issue at once", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.setDraftText(1, "Saved text. And more.")
    actions.startEditing(1, first)
    actions.setDraftText(1, "Reworded.", first)

    await actions.discardAllDrafts(1)

    expect(entry()).toMatchObject({ draft: null, updateDrafts: {} })
    expect(fake.applyRequests).toEqual([])
  })
})

describe("deleting and restoring updates (spec 8.5)", () => {
  it("deletes and restores an update with the hash of what the user sees of it", async () => {
    const { fake, entry, texts, actions } = setup()
    await actions.open(1)

    expect(await actions.deleteUpdate(1, "u-a")).toBe(true)
    expect(fake.applyRequests.at(-1)?.change).toEqual({ type: "delete-update", updateId: "u-a", seenHash: FIRST.hash })
    const deleted = entry().detail?.updates[0]
    expect(deleted?.deletedAt).not.toBeNull()
    expect(texts()).toHaveLength(2)

    expect(await actions.restoreUpdate(1, "u-a")).toBe(true)
    expect(fake.applyRequests.at(-1)?.change).toEqual({
      type: "restore-update",
      updateId: "u-a",
      seenHash: deleted?.hash,
    })
    expect(entry().detail?.updates[0]).toMatchObject({ text: "The first update.", deletedAt: null })
  })

  it("asks for nothing when the update is not on screen", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    expect(await actions.deleteUpdate(1, "u-nowhere")).toBe(false)
    expect(await actions.restoreUpdate(1, "u-nowhere")).toBe(false)
    expect(fake.applyRequests).toEqual([])
  })

  it("INV-1: deletes nothing when the update was changed elsewhere, and shows what it says now", async () => {
    const { fake, entry, texts, actions } = setup()
    await actions.open(1)
    // The view has not caught up with the other program's change yet.
    const release = fake.holdNext("get")
    fake.changeIssue(1, { updates: [update("u-a", "Reworded elsewhere."), SECOND] })

    expect(await actions.deleteUpdate(1, "u-a")).toBe(false)
    release()
    await settled()

    expect(texts()).toEqual(["Reworded elsewhere.", "The second update."])
    expect(entry().detail?.updates[0]?.deletedAt).toBeNull()
    expect(entry().error).toMatch(/changed in the meantime/)
    expect(fake.updates(1)[0]?.text).toBe("Reworded elsewhere.")
  })
})

describe("changes by other programs to an update that is being edited (spec 11.5)", () => {
  async function editing() {
    const context = setup()
    await context.actions.open(1)
    context.actions.startEditing(1, first)
    context.actions.setDraftText(1, "Mine.", first)
    return context
  }

  it("scenario B: keeps both versions of the update and blocks saving until the user has chosen", async () => {
    const { fake, entry, actions } = await editing()
    fake.changeIssue(1, { updates: [update("u-a", "Theirs."), SECOND] })
    await settled()

    expect(draftOf(entry(), first)).toMatchObject({
      text: "Mine.",
      conflict: { text: "Theirs.", hash: fakeHash("Theirs.") },
    })
    expect(await actions.saveRegion(1, first)).toBe(false)
    expect(entry().error).toMatch(/The update was changed outside napkid/)
    expect(fake.applyRequests).toEqual([])
  })

  it("leaves the draft of an update alone when another region of the file changed", async () => {
    const { fake, entry, actions } = await editing()
    fake.changeIssue(1, { description: "Another description.", updates: [FIRST, update("u-b", "Theirs.")] })
    await settled()

    expect(draftOf(entry(), first)).toMatchObject({ text: "Mine.", conflict: null })
    expect(await actions.saveRegion(1, first)).toBe(true)
    expect(fake.updates(1).map((entry) => entry.text)).toEqual(["Mine.", "Theirs."])
    expect(fake.description(1)).toBe("Another description.")
  })

  it("reloads the current text on request and sets the user's text aside, per update", async () => {
    const { fake, entry, actions } = await editing()
    fake.changeIssue(1, { updates: [update("u-a", "Theirs."), SECOND] })
    await settled()

    actions.reloadCurrentText(1, first)

    expect(draftOf(entry(), first)).toMatchObject({ baseText: "Theirs.", text: "Theirs.", conflict: null })
    expect(entry().updateSetAside).toEqual({ "u-a": "Mine." })
    expect(entry().setAside).toBeNull()
    actions.dismissSetAside(1, first)
    expect(entry().updateSetAside).toEqual({})
  })

  it("saves the user's version over the text they have now seen", async () => {
    const { fake, entry, actions } = await editing()
    fake.changeIssue(1, { updates: [update("u-a", "Theirs."), SECOND] })
    await settled()

    actions.keepMyVersion(1, first)
    expect(await actions.saveRegion(1, first)).toBe(true)

    expect(fake.applyRequests.at(-1)?.change).toMatchObject({ type: "edit-update", seenHash: fakeHash("Theirs.") })
    expect(fake.updates(1)[0]?.text).toBe("Mine.")
    expect(entry().updateDrafts).toEqual({})
  })

  it("INV-1: keeps unsaved text for an update that was removed from the file, and never saves it anywhere", async () => {
    const { fake, entry, actions } = await editing()
    fake.changeIssue(1, { updates: [SECOND] })
    await settled()

    expect(draftOf(entry(), first)).toMatchObject({ text: "Mine.", conflict: { text: "" } })
    expect(isDirty(entry())).toBe(true)
    expect(await actions.saveAll(1)).toBe(false)
    expect(fake.applyRequests).toEqual([])
  })

  it("closes an editor without changes when its update was removed from the file", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1, first)
    fake.changeIssue(1, { updates: [SECOND] })
    await settled()

    expect(entry().updateDrafts).toEqual({})
  })
})

describe("emergency drafts of updates (spec 10.7)", () => {
  it("backs up the text of each region under its own name", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    actions.startEditing(1, first)
    actions.setDraftText(1, "Mine.", first)
    actions.startEditing(1, NEW_UPDATE)
    actions.setDraftText(1, "A third one.", NEW_UPDATE)

    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS)

    expect(fake.saveDraftRequests).toEqual([
      { issueId: 1, type: "update", updateId: "u-a", baseHash: FIRST.hash, text: "Mine." },
      { issueId: 1, type: "update", updateId: null, baseHash: EMPTY_REGION_HASH, text: "A third one." },
    ])

    await actions.discardDraft(1, first)
    expect(fake.discardDraftRequests).toEqual([{ issueId: 1, type: "update", updateId: "u-a" }])
    expect(fake.drafts().map((draft) => draft.text)).toEqual(["A third one."])
  })

  it("leaves no backup behind once the update is saved", async () => {
    const { fake, actions } = setup()
    await actions.open(1)
    actions.startEditing(1, NEW_UPDATE)
    actions.setDraftText(1, "A third one.", NEW_UPDATE)
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS)
    expect(fake.drafts()).toHaveLength(1)

    expect(await actions.saveRegion(1, NEW_UPDATE)).toBe(true)
    await vi.advanceTimersByTimeAsync(BACKUP_DELAY_MS)

    expect(fake.drafts()).toEqual([])
    expect(fake.saveDraftRequests).toHaveLength(1)
  })
})

describe("recovering drafts of updates (spec 10.7, scenario G)", () => {
  const recovered = (updateId: string | null, baseHash: string): EmergencyDraft => ({
    issueId: 1,
    type: "update",
    updateId,
    baseHash,
    text: "Typed before the crash.",
    savedAt: "2026-11-12T09:59:00Z",
  })

  it("puts a recovered draft back into the editor of its update, or of the new one", async () => {
    const drafts = [recovered("u-a", FIRST.hash), recovered(null, EMPTY_REGION_HASH)]
    const { fake, store, entry, actions } = setup({ drafts })
    await actions.loadRecoverable()
    expect(store.getState().recoverable).toEqual(drafts)

    for (const draft of drafts) {
      expect(await actions.recover(draft)).toBe(true)
    }

    expect(draftOf(entry(), first)).toMatchObject({ text: "Typed before the crash.", conflict: null })
    expect(draftOf(entry(), NEW_UPDATE)).toMatchObject({ text: "Typed before the crash.", conflict: null })
    expect(store.getState().recoverable).toEqual([])
    expect(fake.applyRequests).toEqual([])
    // Still on disk: only a save or a discard removes them.
    expect(fake.drafts()).toHaveLength(2)
  })

  it("shows a recovered draft together with the current text when its update changed since", async () => {
    const draft = recovered("u-a", fakeHash("What it said before."))
    const { entry, actions } = setup({ drafts: [draft] })

    expect(await actions.recover(draft)).toBe(true)

    expect(draftOf(entry(), first)).toMatchObject({
      text: "Typed before the crash.",
      conflict: { text: "The first update." },
    })
  })

  it("leaves a draft in the list when its update is no longer in the file", async () => {
    const draft = recovered("u-nowhere", FIRST.hash)
    const { store, entry, actions } = setup({ drafts: [draft] })
    await actions.loadRecoverable()

    expect(await actions.recover(draft)).toBe(false)

    expect(entry().updateDrafts).toEqual({})
    expect(store.getState().recoverable).toEqual([draft])
  })
})
