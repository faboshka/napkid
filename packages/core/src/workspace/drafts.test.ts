import { describe, expect, it } from "vitest"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import {
  expectError,
  expectOk,
  newWorkspace,
  readText,
  snapshot,
  testEnvironment,
  writeExternally,
} from "../test-support/workspace"
import { openWorkspace } from "./workspace"

const DRAFTS = ".napkid/recovery/drafts"
const DRAFT_FILE = `${DRAFTS}/000001-description.json`

async function workspaceWithIssue() {
  const workspace = await newWorkspace()
  const issue = expectOk(await workspace.session.createIssue({ title: "Write the report", description: "First." }))
  return { ...workspace, issue }
}

/** Everything that is issue data: the files in the root and the history. Drafts must never touch it. */
async function issueData(fs: Parameters<typeof snapshot>[0]) {
  const files = await snapshot(fs)
  return Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith(".napkid/recovery/")))
}

describe("emergency drafts (spec 10.7)", () => {
  it("keeps a draft in a file of its own and changes no issue data", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    const before = await issueData(fs)

    expectOk(
      await session.saveDraft({
        issueId: 1,
        type: "description",
        baseHash: issue.description.hash,
        text: "First.\n\nAnd a second paragraph, not saved yet.",
      }),
    )

    expect(JSON.parse(await readText(fs, DRAFT_FILE))).toEqual({
      format: 1,
      issue_id: 1,
      type: "description",
      base_hash: issue.description.hash,
      saved_at: "2026-11-12T09:00:00Z",
      text: "First.\n\nAnd a second paragraph, not saved yet.",
    })
    expect(await issueData(fs)).toEqual(before)
    expect(expectOk(await session.listDrafts())).toEqual([
      {
        issueId: 1,
        type: "description",
        baseHash: issue.description.hash,
        savedAt: "2026-11-12T09:00:00Z",
        text: "First.\n\nAnd a second paragraph, not saved yet.",
      },
    ])
    // Nothing is left half-way between written and in place.
    expect(Object.keys(await snapshot(fs, ".napkid/recovery"))).toEqual([DRAFT_FILE])
  })

  it("replaces the draft of the same issue and region", async () => {
    const { fs, session, environment, issue } = await workspaceWithIssue()
    const draft = { issueId: 1, type: "description", baseHash: issue.description.hash } as const
    expectOk(await session.saveDraft({ ...draft, text: "one" }))
    environment.advance(5_000)
    expectOk(await session.saveDraft({ ...draft, text: "two" }))

    expect(expectOk(await session.listDrafts())).toEqual([{ ...draft, savedAt: "2026-11-12T09:00:05Z", text: "two" }])
    expect(Object.keys(await snapshot(fs, DRAFTS))).toEqual([DRAFT_FILE])
  })

  it("removes a draft that is discarded, and discarding one that is not there is no failure", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    expectOk(await session.saveDraft({ issueId: 1, type: "description", baseHash: issue.description.hash, text: "x" }))

    expectOk(await session.discardDraft({ issueId: 1, type: "description" }))
    expect(await snapshot(fs, DRAFTS)).toEqual({})
    expectOk(await session.discardDraft({ issueId: 1, type: "description" }))
    expectOk(await session.discardDraft({ issueId: 77, type: "description" }))
    expect(expectOk(await session.listDrafts())).toEqual([])
  })

  it("removes the draft when the description is saved", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    const baseHash = issue.description.hash
    expectOk(await session.saveDraft({ issueId: 1, type: "description", baseHash, text: "Second." }))

    expectOk(await session.applyChange(1, { type: "set-description", text: "Second.", baseHash }))

    expect(await snapshot(fs, DRAFTS)).toEqual({})
    expect(expectOk(await session.listDrafts())).toEqual([])
  })

  it("keeps the draft when the save is refused", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    const baseHash = issue.description.hash
    expectOk(await session.saveDraft({ issueId: 1, type: "description", baseHash, text: "Mine." }))
    const file = await readText(fs, "000001.md")
    await writeExternally(fs, "000001.md", file.replace("First.", "Theirs."))

    expectError(await session.applyChange(1, { type: "set-description", text: "Mine.", baseHash }), "ISSUE_CONFLICT")

    expect(expectOk(await session.listDrafts()).map((draft) => draft.text)).toEqual(["Mine."])
  })

  it("scenario G: a draft written before the app was killed is offered again, and the saved file is untouched", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    expectOk(
      await session.saveDraft({
        issueId: 1,
        type: "description",
        baseHash: issue.description.hash,
        text: "Typed but never saved.",
      }),
    )
    const before = await issueData(fs)

    // The app is killed: the session is never closed, and its process is gone.
    const next = testEnvironment({ processId: 200, idSeed: 1000 })
    const reopened = expectOk(await openWorkspace(fs, next))

    expect(expectOk(await reopened.listDrafts())).toEqual([
      {
        issueId: 1,
        type: "description",
        baseHash: issue.description.hash,
        savedAt: "2026-11-12T09:00:00Z",
        text: "Typed but never saved.",
      },
    ])
    expect(await issueData(fs)).toEqual(before)
    expect(expectOk(await reopened.getIssue(1)).description.text).toBe("First.")

    // Recovering is loading the text into the editor; only a save changes the file, and it clears the draft.
    expectOk(
      await reopened.applyChange(1, {
        type: "set-description",
        text: "Typed but never saved.",
        baseHash: issue.description.hash,
      }),
    )
    expect(expectOk(await reopened.listDrafts())).toEqual([])
    expect(await readText(fs, "000001.md")).toContain("Typed but never saved.")
  })

  it("scenario G: discarding after a crash removes the draft and nothing else", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    expectOk(await session.saveDraft({ issueId: 1, type: "description", baseHash: issue.description.hash, text: "x" }))
    const before = await issueData(fs)

    const reopened = expectOk(await openWorkspace(fs, testEnvironment({ processId: 200, idSeed: 1000 })))
    expectOk(await reopened.discardDraft({ issueId: 1, type: "description" }))

    expect(expectOk(await reopened.listDrafts())).toEqual([])
    expect(await issueData(fs)).toEqual(before)
    expect(await snapshot(fs, DRAFTS)).toEqual({})
  })

  it("drops a draft that holds what the issue file already says", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    // What a crash leaves between the save of a description and the removal of its draft.
    expectOk(
      await session.saveDraft({ issueId: 1, type: "description", baseHash: issue.description.hash, text: "First.\n" }),
    )

    expect(expectOk(await session.listDrafts())).toEqual([])
    expect(await snapshot(fs, DRAFTS)).toEqual({})
  })

  it("keeps the draft of an issue whose file is gone or cannot be read", async () => {
    const { fs, session, issue } = await workspaceWithIssue()
    const second = expectOk(await session.createIssue({ title: "Second", description: "Text." }))
    expectOk(
      await session.saveDraft({ issueId: 1, type: "description", baseHash: issue.description.hash, text: "one" }),
    )
    expectOk(
      await session.saveDraft({ issueId: 2, type: "description", baseHash: second.description.hash, text: "two" }),
    )
    await fs.remove("000001.md")
    await writeExternally(fs, "000002.md", "not an issue file any more\n")

    expect(expectOk(await session.listDrafts()).map((draft) => [draft.issueId, draft.text])).toEqual([
      [1, "one"],
      [2, "two"],
    ])
  })

  it("leaves a file it cannot understand in place and says so in the log (INV-9, INV-13)", async () => {
    const { fs, session, environment, issue } = await workspaceWithIssue()
    expectOk(
      await session.saveDraft({ issueId: 1, type: "description", baseHash: issue.description.hash, text: "kept" }),
    )
    await writeExternally(fs, `${DRAFTS}/000002-description.json`, "{ not json")
    // The content names another issue than the file name does.
    await writeExternally(
      fs,
      `${DRAFTS}/000003-description.json`,
      (await readText(fs, DRAFT_FILE)).replace('"issue_id": 1', '"issue_id": 9'),
    )
    await writeExternally(fs, `${DRAFTS}/notes.txt`, "not a draft")

    expect(expectOk(await session.listDrafts()).map((draft) => draft.text)).toEqual(["kept"])
    expect(Object.keys(await snapshot(fs, DRAFTS))).toEqual([
      DRAFT_FILE,
      `${DRAFTS}/000002-description.json`,
      `${DRAFTS}/000003-description.json`,
      `${DRAFTS}/notes.txt`,
    ])
    expect(environment.logs.filter((line) => line.includes("could not be understood"))).toHaveLength(2)
  })

  it("skips a draft file that disappears while the drafts are listed, and reports one that cannot be read", async () => {
    const workspace = await workspaceWithIssue()
    expectOk(
      await workspace.session.saveDraft({
        issueId: 1,
        type: "description",
        baseHash: workspace.issue.description.hash,
        text: "x",
      }),
    )
    await workspace.session.close()
    for (const [reason, expected] of [
      ["not-found", "listed"],
      ["permission-denied", "PERMISSION_DENIED"],
    ] as const) {
      const faulty = createFaultFileSystem(workspace.fs, {
        failures: [{ operation: "readFile", path: DRAFT_FILE, reason }],
      })
      const session = expectOk(await openWorkspace(faulty, testEnvironment({ processId: 300, idSeed: 500 })))
      const result = await session.listDrafts()
      if (expected === "listed") {
        expect(expectOk(result)).toEqual([])
      } else {
        expectError(result, expected)
      }
      await session.close()
    }
    // Nothing was removed because it could not be read (INV-9).
    expect(Object.keys(await snapshot(workspace.fs, DRAFTS))).toEqual([DRAFT_FILE])
  })

  it("keeps a draft for each update, and one for the update that is being written, in files of their own", async () => {
    const { fs, session } = await workspaceWithIssue()
    const added = expectOk(await session.applyChange(1, { type: "add-update", text: "Saved update." }))
    const update = added.updates[0]
    if (update === undefined) {
      throw new Error("The update was not added.")
    }
    const before = await issueData(fs)

    expectOk(
      await session.saveDraft({
        issueId: 1,
        type: "update",
        updateId: update.id,
        baseHash: update.hash,
        text: "Saved update, being edited.",
      }),
    )
    expectOk(
      await session.saveDraft({
        issueId: 1,
        type: "update",
        updateId: null,
        baseHash: `sha256:${"0".repeat(64)}`,
        text: "A new update, not added yet.",
      }),
    )

    expect(Object.keys(await snapshot(fs, DRAFTS))).toEqual([
      `${DRAFTS}/000001-update-${update.id}.json`,
      `${DRAFTS}/000001-update-new.json`,
    ])
    expect(JSON.parse(await readText(fs, `${DRAFTS}/000001-update-new.json`))).toMatchObject({
      format: 1,
      issue_id: 1,
      type: "update",
      update_id: null,
      text: "A new update, not added yet.",
    })
    expect(expectOk(await session.listDrafts())).toMatchObject([
      { type: "update", updateId: update.id, text: "Saved update, being edited." },
      { type: "update", updateId: null, text: "A new update, not added yet." },
    ])
    expect(await issueData(fs)).toEqual(before)
  })

  it("removes the draft of an update when the update is saved, added, or deleted", async () => {
    const { fs, session } = await workspaceWithIssue()
    const draft = { issueId: 1, type: "update", baseHash: `sha256:${"0".repeat(64)}` } as const

    expectOk(await session.saveDraft({ ...draft, updateId: null, text: "New." }))
    const added = expectOk(await session.applyChange(1, { type: "add-update", text: "New." }))
    const update = added.updates[0]
    if (update === undefined) {
      throw new Error("The update was not added.")
    }
    expect(await snapshot(fs, DRAFTS)).toEqual({})

    expectOk(await session.saveDraft({ ...draft, updateId: update.id, text: "Edited." }))
    const edited = expectOk(
      await session.applyChange(1, {
        type: "edit-update",
        updateId: update.id,
        text: "Edited.",
        seenHash: update.hash,
      }),
    )
    expect(await snapshot(fs, DRAFTS)).toEqual({})

    expectOk(await session.saveDraft({ ...draft, updateId: update.id, text: "Edited again." }))
    expectOk(
      await session.applyChange(1, {
        type: "delete-update",
        updateId: update.id,
        seenHash: edited.updates[0]?.hash ?? "",
      }),
    )
    expect(await snapshot(fs, DRAFTS)).toEqual({})
  })

  it("drops the draft of an update that the file already holds, and discards one on request", async () => {
    const { fs, session } = await workspaceWithIssue()
    const added = expectOk(await session.applyChange(1, { type: "add-update", text: "On disk." }))
    const update = added.updates[0]
    const draft = { issueId: 1, type: "update", baseHash: update?.hash ?? "" } as const
    // What a crash leaves between a save and the removal of its draft.
    expectOk(await session.saveDraft({ ...draft, updateId: update?.id ?? "", text: "On disk.\n" }))
    expectOk(await session.saveDraft({ ...draft, updateId: null, text: "On disk." }))
    expect(expectOk(await session.listDrafts())).toEqual([])
    expect(await snapshot(fs, DRAFTS)).toEqual({})

    expectOk(await session.saveDraft({ ...draft, updateId: null, text: "Not saved." }))
    expectOk(await session.discardDraft({ issueId: 1, type: "update", updateId: null }))
    expect(await snapshot(fs, DRAFTS)).toEqual({})
  })

  it("INV-10: names the draft of an update with an unusual ID by a hash, never by the ID as written", async () => {
    const { fs, session } = await workspaceWithIssue()
    const draft = { issueId: 1, type: "update", baseHash: `sha256:${"0".repeat(64)}`, text: "x" } as const
    for (const updateId of ["../../000001", "a/b", "with space", "new", "C:\\x", ".hidden", "a".repeat(200)]) {
      expectOk(await session.saveDraft({ ...draft, updateId }))
    }

    const names = Object.keys(await snapshot(fs, DRAFTS))
    expect(names).toHaveLength(7)
    for (const name of names) {
      expect(name).toMatch(/^\.napkid\/recovery\/drafts\/000001-update-h-[0-9a-f]{32}\.json$/)
    }
    // Each is found again under its own ID.
    expect(
      expectOk(await session.listDrafts()).map((entry) => (entry.type === "update" ? entry.updateId : null)),
    ).toEqual(["../../000001", ".hidden", "C:\\x", "a".repeat(200), "a/b", "new", "with space"].sort())
    expectOk(await session.discardDraft({ issueId: 1, type: "update", updateId: "../../000001" }))
    expect(Object.keys(await snapshot(fs, DRAFTS))).toHaveLength(6)
    expect(Object.keys(await snapshot(fs)).filter((path) => !path.startsWith(".napkid/"))).toEqual(["000001.md"])
  })

  it("refuses a draft that is not valid", async () => {
    const { fs, session } = await workspaceWithIssue()
    expectError(
      await session.saveDraft({ issueId: 1, type: "description", baseHash: "sha256:short", text: "x" }),
      "VALIDATION_ERROR",
    )
    expectError(await session.discardDraft({ issueId: 0, type: "description" }), "VALIDATION_ERROR")
    expect(await snapshot(fs, ".napkid/recovery").catch(() => ({}))).toEqual({})
  })

  it("still keeps a draft while an earlier change waits for a blocked file", async () => {
    const workspace = await newWorkspace()
    const blocked = createFaultFileSystem(workspace.fs, {
      failures: [{ operation: "rename", path: "000001.md", reason: "busy" }],
    })
    await workspace.session.close()
    const session = expectOk(await openWorkspace(blocked, testEnvironment({ processId: 300, idSeed: 500 })))
    expectError(await session.createIssue({ title: "Blocked" }), "OPERATION_PENDING")

    expectOk(
      await session.saveDraft({
        issueId: 1,
        type: "description",
        baseHash: `sha256:${"0".repeat(64)}`,
        text: "typed while the file was busy",
      }),
    )
    expect(expectOk(await session.listDrafts()).map((draft) => draft.text)).toEqual(["typed while the file was busy"])
  })

  it("reports a draft that cannot be written, and the session goes on", async () => {
    const workspace = await workspaceWithIssue()
    const full = createFaultFileSystem(workspace.fs, {
      failures: [{ operation: "createExclusive", path: /staging/, reason: "disk-full" }],
    })
    await workspace.session.close()
    const session = expectOk(await openWorkspace(full, testEnvironment({ processId: 300, idSeed: 500 })))

    expectError(
      await session.saveDraft({
        issueId: 1,
        type: "description",
        baseHash: workspace.issue.description.hash,
        text: "x",
      }),
      "DISK_FULL",
    )
    expect(expectOk(await session.listDrafts())).toEqual([])
    expect(session.listActive().map((issue) => issue.title)).toEqual(["Write the report"])
  })
})
