import type { UserFile } from "@napkid/contracts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createFakeApi, type FakeApiOptions, issue, update } from "@/test/fake-api"
import { createIssueStore, draftOf, type Region } from "./issue-store"

const first: Region = { update: "u-a" }
const REFERENCE = "![shot](attachments/000001/shot.png)"

function setup(options: FakeApiOptions["workspace"] = {}) {
  const fake = createFakeApi({
    workspace: {
      issues: [issue(1, { title: "First" })],
      descriptions: { 1: "Saved text." },
      updates: { 1: [update("u-a", "The first update.")] },
      ...options,
    },
  })
  const store = createIssueStore(fake.api)
  fake.api.issues.onChanged((event) => store.getState().issuesChanged(event))
  fake.api.attachments.onChanged((event) => store.getState().attachmentsChanged(event))
  const entry = () => {
    const found = store.getState().entries[1]
    if (found === undefined) {
      throw new Error("No entry for issue 1.")
    }
    return found
  }
  return { fake, store, entry, actions: store.getState() }
}

const file = (name: string, type = ""): UserFile => ({
  name,
  type,
  arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
})

/** Lets the calls that are on their way finish. */
const settled = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("putting a reference into the text (spec 8.6)", () => {
  it("puts the description into Write mode when no editor is open, with the text as a paragraph at its end", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)

    actions.insertText(1, REFERENCE)

    expect(entry().draft).toMatchObject({ baseText: "Saved text.", text: `Saved text.\n\n${REFERENCE}` })
    // It is part of the draft: the file changes when the user saves.
    expect(fake.applyRequests).toEqual([])
  })

  it("adds no more blank lines than a paragraph needs", async () => {
    const { entry, actions } = setup({ descriptions: { 1: "" } })
    await actions.open(1)

    actions.insertText(1, REFERENCE)
    expect(entry().draft?.text).toBe(REFERENCE)

    actions.setDraftText(1, "A line.\n")
    actions.insertText(1, REFERENCE)
    expect(entry().draft?.text).toBe(`A line.\n\n${REFERENCE}`)

    actions.setDraftText(1, "A line.\n\n")
    actions.insertText(1, REFERENCE)
    expect(entry().draft?.text).toBe(`A line.\n\n${REFERENCE}`)
  })

  it("puts the text at the cursor, and what is inserted next right after it", async () => {
    const { entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.noteCursor(1, "description", "Saved".length)

    actions.insertText(1, "[a]")
    actions.insertText(1, "[b]")

    expect(entry().draft?.text).toBe("Saved[a][b] text.")
  })

  it("goes by the end of the text when the cursor it knows of is beyond it", async () => {
    const { entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.noteCursor(1, "description", 400)

    actions.insertText(1, "[a]")

    expect(entry().draft?.text).toBe("Saved text.\n\n[a]")
  })

  it("uses the editor the user was last in, and another open one when that is closed", async () => {
    const { entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.startEditing(1, first)

    actions.insertText(1, "[a]")
    expect(draftOf(entry(), first)?.text).toBe("The first update.\n\n[a]")
    expect(entry().draft?.text).toBe("Saved text.")

    actions.noteCursor(1, "description", 0)
    actions.insertText(1, "[b]")
    expect(entry().draft?.text).toBe("[b]Saved text.")

    actions.noteCursor(1, first, 0)
    await actions.discardDraft(1, first)
    actions.insertText(1, "[c]")
    expect(entry().draft?.text).toBe("[b][c]Saved text.")
    expect(entry().updateDrafts).toEqual({})
  })

  it("forgets the cursor of an editor that was closed", async () => {
    const { entry, actions } = setup()
    await actions.open(1)
    actions.startEditing(1)
    actions.noteCursor(1, "description", 0)
    await actions.discardDraft(1)

    actions.insertText(1, "[a]")

    expect(entry().draft?.text).toBe("Saved text.\n\n[a]")
  })

  it("changes nothing in an issue that cannot be edited", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    fake.breakIssue(1, "The front matter is not valid.")
    await settled()

    actions.insertText(1, REFERENCE)
    actions.insertText(7, REFERENCE)

    expect(entry().draft).toBeNull()
  })
})

describe("attachments of an issue (spec 8.6)", () => {
  it("lists the files only once a view asks for them", async () => {
    const { fake, entry, actions } = setup({
      attachments: { 1: ["shot.png", "notes.txt"] },
      descriptions: { 1: REFERENCE },
    })
    await actions.open(1)
    expect(entry().attachments).toBeNull()
    expect(fake.calls).not.toContain("listAttachments")

    await actions.loadAttachments(1)

    expect(entry().attachments).toEqual([
      {
        name: "notes.txt",
        size: 9,
        image: false,
        referenced: false,
        reference: "[notes.txt](attachments/000001/notes.txt)",
      },
      { name: "shot.png", size: 8, image: true, referenced: true, reference: REFERENCE },
    ])
  })

  it("shows an empty list when the files cannot be listed", async () => {
    const { fake, entry, actions } = setup({ attachments: { 1: ["shot.png"] } })
    await actions.open(1)
    fake.failNext("listAttachments", { code: "PERMISSION_DENIED", message: "The folder cannot be read." })

    await actions.loadAttachments(1)

    expect(entry().attachments).toEqual([])
  })

  it("attaches the files the user picked and returns them, and nothing when the dialog was cancelled", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    await actions.loadAttachments(1)

    expect(await actions.chooseAttachments(1)).toEqual([])

    fake.chooseFilesNext(["shot.png", "notes.txt"])
    const added = await actions.chooseAttachments(1)
    await settled()

    expect(added.map((attachment) => attachment.reference)).toEqual([
      "[notes.txt](attachments/000001/notes.txt)",
      REFERENCE,
    ])
    expect(entry().attachments?.map((attachment) => attachment.name)).toEqual(["notes.txt", "shot.png"])
  })

  it("attaches dropped and pasted files, and never replaces a file that is there", async () => {
    const { fake, entry, actions } = setup({ attachments: { 1: ["shot.png"] } })
    await actions.open(1)
    await actions.loadAttachments(1)

    const added = await actions.importFiles(1, [file("shot.png", "image/png")])
    await settled()

    expect(fake.importRequests).toEqual([{ id: 1, names: ["shot.png"] }])
    expect(added.map((attachment) => attachment.name)).toEqual(["shot-2.png"])
    expect(entry().attachments?.map((attachment) => attachment.name)).toEqual(["shot-2.png", "shot.png"])
  })

  it("INV-4: shows why files could not be attached, and returns none", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    fake.failNext("importFiles", { code: "VALIDATION_ERROR", message: "The file is too large." })

    expect(await actions.importFiles(1, [file("huge.bin")])).toEqual([])

    expect(entry().error).toBe("The file is too large.")
    expect(fake.attachments(1)).toEqual([])
  })

  it("follows a change of the files: the list and the issue, whose Warning may have changed", async () => {
    const { fake, entry, actions } = setup({ attachments: { 1: ["shot.png"] } })
    await actions.open(1)
    await actions.loadAttachments(1)
    const calls = fake.calls.length

    expect(await actions.deleteAttachment(1, "shot.png")).toBe(true)
    await settled()

    expect(fake.deleteAttachmentRequests).toEqual([{ id: 1, name: "shot.png" }])
    expect(entry().attachments).toEqual([])
    expect(fake.calls.slice(calls).sort()).toEqual(["deleteAttachment", "get", "listAttachments"])
  })

  it("does not list files for a view that never asked, and ignores issues no view shows", async () => {
    const { fake, entry, store, actions } = setup({ attachments: { 1: ["shot.png"] } })
    await actions.open(1)

    actions.attachmentsChanged({ id: 1 })
    actions.attachmentsChanged({ id: 7 })
    await settled()

    expect(entry().attachments).toBeNull()
    expect(fake.calls).not.toContain("listAttachments")
    expect(store.getState().entries[7]).toBeUndefined()
  })

  it("INV-4: says why a file could not be deleted or shown", async () => {
    const { fake, entry, actions } = setup({ attachments: { 1: ["shot.png"] } })
    await actions.open(1)

    expect(await actions.deleteAttachment(1, "other.png")).toBe(false)
    expect(entry().error).toBe('Issue 1 has no attachment "other.png".')
    expect(fake.attachments(1)).toEqual(["shot.png"])

    actions.dismissError(1)
    await actions.revealAttachment(1, "shot.png")
    expect(fake.revealAttachmentRequests).toEqual([{ id: 1, name: "shot.png" }])
    expect(entry().error).toBeNull()

    fake.failNext("revealAttachment", { code: "INTERNAL_ERROR", message: "The file manager did not open." })
    await actions.revealAttachment(1, "shot.png")
    expect(entry().error).toBe("The file manager did not open.")
  })

  it("lists the files again after a save, because what the text refers to may have changed", async () => {
    const { entry, actions } = setup({ attachments: { 1: ["shot.png"] } })
    await actions.open(1)
    await actions.loadAttachments(1)
    expect(entry().attachments?.[0]?.referenced).toBe(false)

    actions.insertText(1, REFERENCE)
    expect(await actions.saveDescription(1)).toBe(true)
    await settled()

    expect(entry().attachments?.[0]?.referenced).toBe(true)
  })
})

describe("history of an issue (spec 9.4 to 9.6)", () => {
  it("reads the revisions only once a view asks for them, and again after every change of the issue", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    expect(await actions.applyChange(1, { type: "set-title", value: "Renamed", seen: "First" })).toBe(true)
    await settled()
    expect(entry().revisions).toBeNull()
    expect(fake.calls).not.toContain("listRevisions")

    await actions.loadRevisions(1)
    expect(entry().revisions?.map((revision) => revision.events)).toEqual([
      [{ type: "issue_created" }],
      [{ type: "field_changed", field: "title", from: "First", to: "Renamed" }],
    ])
    // The list carries what happened, not the snapshots.
    expect(entry().revisions?.[0]).not.toHaveProperty("markdown")

    actions.startEditing(1, { update: null })
    actions.setDraftText(1, "A second update.", { update: null })
    expect(await actions.saveRegion(1, { update: null })).toBe(true)
    await settled()
    expect(entry().revisions?.at(-1)?.events).toEqual([{ type: "update_added", updateId: "u-1" }])

    fake.changeIssue(1, { description: "Written elsewhere." })
    await settled()
    expect(entry().revisions?.at(-1)?.events).toEqual([{ type: "external_change" }])
  })

  it("shows an empty history when the revisions cannot be read", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    fake.failNext("listRevisions", { code: "PERMISSION_DENIED", message: "The folder cannot be read." })

    await actions.loadRevisions(1)

    expect(entry().revisions).toEqual([])
  })

  it("hands out a snapshot on request", async () => {
    const { actions } = setup()
    await actions.open(1)

    expect(await actions.getRevision(1, 1)).toMatchObject({
      ok: true,
      data: { revision: 1, damaged: false, issue: { title: "First", description: "Saved text." } },
    })
    expect(await actions.getRevision(1, 9)).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } })
  })

  it("restores a revision against the version of the file the user is looking at, and shows the result", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    await actions.loadRevisions(1)
    await actions.applyChange(1, { type: "set-title", value: "Renamed", seen: "First" })
    actions.startEditing(1)
    actions.setDraftText(1, "Rewritten.")
    await actions.saveDescription(1)
    await settled()
    const seenVersion = entry().detail?.version

    const result = await actions.restoreRevision(1, 1)
    await settled()

    expect(result.ok).toBe(true)
    expect(fake.restoreRequests).toEqual([{ id: 1, revision: 1, seenVersion }])
    expect(entry().detail).toMatchObject({ title: "First", description: { text: "Saved text." } })
    expect(entry().revisions?.at(-1)?.events).toEqual([{ type: "revision_restored", revision: 1 }])
    expect(entry().revisions).toHaveLength(4)
  })

  it("passes on the values the user chose in place of ones the workspace no longer has", async () => {
    const { fake, entry, actions } = setup({ issues: [issue(1, { title: "First", status: "blocked" })] })
    await actions.open(1)
    await actions.applyChange(1, { type: "set-status", value: "todo", seen: "blocked" })

    const refused = await actions.restoreRevision(1, 1)
    expect(refused).toMatchObject({ ok: false, error: { details: { field: "status", value: "blocked" } } })
    expect(entry().detail?.status).toBe("todo")

    const result = await actions.restoreRevision(1, 1, { status: "done", priority: null })
    expect(result.ok).toBe(true)
    expect(fake.restoreRequests.at(-1)).toMatchObject({ revision: 1, status: "done", priority: null })
    expect(entry().detail?.status).toBe("done")
  })

  it("INV-1: restores nothing when the file changed in the meantime, and shows what it holds now", async () => {
    const { fake, entry, actions } = setup()
    await actions.open(1)
    await actions.applyChange(1, { type: "set-title", value: "Renamed", seen: "First" })
    // The view has not caught up with the other program's change yet.
    const release = fake.holdNext("get")
    fake.changeIssue(1, { description: "Written elsewhere." })

    const result = await actions.restoreRevision(1, 1)
    release()
    await settled()

    expect(result).toMatchObject({ ok: false, error: { code: "ISSUE_CONFLICT" } })
    expect(entry().detail).toMatchObject({ title: "Renamed", description: { text: "Written elsewhere." } })
    expect(fake.description(1)).toBe("Written elsewhere.")
  })

  it("restores nothing for an issue that is not loaded", async () => {
    const { fake, actions } = setup()
    expect(await actions.restoreRevision(1, 1)).toMatchObject({ ok: false, error: { code: "ISSUE_NOT_FOUND" } })
    expect(fake.restoreRequests).toEqual([])
  })
})
