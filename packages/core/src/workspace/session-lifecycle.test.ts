import { describe, expect, it } from "vitest"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import type { FileSystem } from "../persistence/file-system"
import { bytes, text } from "../test-support/bytes"
import {
  expectError,
  expectOk,
  issueText,
  newWorkspace,
  readText,
  reopen,
  snapshot,
  testEnvironment,
  writeExternally,
} from "../test-support/workspace"
import type { WorkspaceEvent } from "./events"
import { openWorkspace } from "./workspace"

const DAY = 24 * 60 * 60 * 1000
const ARCHIVE = ".napkid/archive"
const TRASH = ".napkid/trash"
const HISTORY = ".napkid/history"
const HASH = `sha256:${"a".repeat(64)}`

const size = (content: string | undefined): number => new TextEncoder().encode(content ?? "").byteLength

/** The files below a directory that may not exist yet. */
async function filesIn(fs: FileSystem, directory: string): Promise<Record<string, string>> {
  return (await fs.stat(directory)) === null ? {} : snapshot(fs, directory)
}

/** Issue 1 with a description that refers to its attachment, and issue 2 without anything. */
async function setup() {
  const workspace = await newWorkspace()
  const { session, environment } = workspace
  const issue = expectOk(
    await session.createIssue({
      title: "With a file",
      description: "See ![shot](attachments/000001/shot.png).",
      priority: "urgent",
    }),
  )
  expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("PNG bytes") }))
  expectOk(await session.createIssue({ title: "Another" }))
  environment.advance(60_000)
  const events: WorkspaceEvent[] = []
  session.on((event) => events.push(event))
  return { ...workspace, issue, events }
}

function metadata(files: Record<string, string>, id: number, revision: number) {
  const name = `${HISTORY}/${String(id).padStart(6, "0")}/${String(revision).padStart(6, "0")}`
  return { ...JSON.parse(files[`${name}.json`] ?? "null"), snapshot: files[`${name}.md`] }
}

describe("archiving (spec 8.7, 8.8)", () => {
  it("moves the file into the archive with its attachment folder, and leaves the history where it is", async () => {
    const { fs, session, events } = await setup()
    const before = await snapshot(fs)

    expect(expectOk(await session.archiveIssue(1))).toBeNull()

    const files = await snapshot(fs)
    expect(files["000001.md"]).toBeUndefined()
    expect(files["attachments/000001/shot.png"]).toBeUndefined()
    expect(files[`${ARCHIVE}/attachments/000001/shot.png`]).toBe("PNG bytes")
    // W2: the file is what it was, with the time of the archiving and nothing else.
    expect(files[`${ARCHIVE}/000001.md`]).toBe(
      before["000001.md"]?.replace(
        'updated_at: "2026-11-12T09:00:00Z"\n',
        'updated_at: "2026-11-12T09:01:00Z"\narchived_at: "2026-11-12T09:01:00Z"\n',
      ),
    )
    expect(session.listActive().map((issue) => issue.id)).toEqual([2])
    expect(events).toEqual([
      { type: "issue-removed", id: 1 },
      { type: "stored-changed", location: "archive" },
    ])
    // A revision records it, the newest revision is the file (INV-6), and the old one is untouched.
    expect(metadata(files, 1, 2)).toMatchObject({
      revision: 2,
      timestamp: "2026-11-12T09:01:00Z",
      source: "application",
      events: [{ type: "archived" }],
      snapshot: files[`${ARCHIVE}/000001.md`],
    })
    expect(metadata(files, 1, 1).snapshot).toBe(before["000001.md"])
    expect(Object.keys(files).filter((path) => path.startsWith(".napkid/recovery/"))).toEqual([])
    // Everything about the other issue is as it was.
    expect(files["000002.md"]).toBe(before["000002.md"])
  })

  it("archives an issue whatever its status, and keeps status and rank", async () => {
    const { fs, session } = await setup()
    const moved = expectOk(await session.applyChange(2, { type: "set-status", value: "in-review", seen: "backlog" }))
    expectOk(await session.archiveIssue(2))
    const archived = await readText(fs, `${ARCHIVE}/000002.md`)
    expect(archived).toContain("status: in-review\n")
    expect(archived).toContain(`rank: "${moved.rank}"\n`)
  })

  it("has nothing to move for an issue without attachments, and creates no empty folder for it", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(2))
    expect((await fs.stat(`${ARCHIVE}/000002.md`))?.kind).toBe("file")
    expect(await fs.stat(`${ARCHIVE}/attachments`)).toBeNull()
  })

  it("records an edit made outside the app before it archives, and archives the edited file (spec 9.3)", async () => {
    const { fs, session } = await setup()
    await writeExternally(fs, "000002.md", (await readText(fs, "000002.md")).replace("Another", "Edited outside"))

    expectOk(await session.archiveIssue(2))

    const files = await snapshot(fs)
    expect(files[`${ARCHIVE}/000002.md`]).toContain('title: "Edited outside"')
    expect(metadata(files, 2, 2)).toMatchObject({ source: "external", events: [{ type: "external_change" }] })
    expect(metadata(files, 2, 2).snapshot).toContain('title: "Edited outside"')
    expect(metadata(files, 2, 3)).toMatchObject({ source: "application", events: [{ type: "archived" }] })
    expect(metadata(files, 2, 3).snapshot).toBe(files[`${ARCHIVE}/000002.md`])
  })

  it("completes a hand-written file on the way, as every first change does (spec 6.7)", async () => {
    const source = "---\nid: 5\ntitle: By hand\nstatus: todo\nextra: kept\n---\n\nNotes.\n"
    const { fs, session } = await newWorkspace({ files: { "000005.md": source } })
    expectOk(await session.archiveIssue(5))
    const archived = await readText(fs, `${ARCHIVE}/000005.md`)
    expect(archived).toContain("extra: kept\n")
    expect(archived).toContain('archived_at: "2026-11-12T09:00:00Z"\n')
    expect(archived).toContain("<!-- napkid:description:start -->\n\nNotes.\n\n<!-- napkid:description:end -->")
    // The rank is kept as it is, and there was none: it is given when the issue comes back.
    expect(archived).not.toContain("rank:")
    const back = expectOk(await session.unarchiveIssue({ id: 5 }))
    expect(back.rank).not.toBeNull()
  })

  it("refuses what is not an active issue, and a file that is a Problem", async () => {
    const { fs, session } = await setup()
    expectError(await session.archiveIssue(9), "ISSUE_NOT_FOUND")
    await writeExternally(fs, "000002.md", "not an issue file")
    const before = await snapshot(fs)
    expectError(await session.archiveIssue(2), "ISSUE_READ_ONLY")
    expect(await snapshot(fs)).toEqual(before)
  })

  it("INV-1 INV-10: refuses when something is in the way in the archive, and when the attachment folder is a link", async () => {
    const { fs, session } = await setup()
    await fs.makeDir(ARCHIVE)
    await writeExternally(fs, `${ARCHIVE}/000002.md`, "left here by something else")
    await fs.makeDir(`${ARCHIVE}/attachments/000001`)
    const before = await snapshot(fs)

    // Issue 2 is a duplicate now, by the rule of spec 6.8, and no duplicate is touched.
    expectError(await session.archiveIssue(2), "ISSUE_READ_ONLY")
    const taken = expectError(await session.archiveIssue(1), "INVALID_PATH")
    expect(taken.message).toContain(`${ARCHIVE}/attachments/000001`)
    expect(await snapshot(fs)).toEqual(before)

    await fs.remove(`${ARCHIVE}/attachments/000001`)
    await fs.remove("attachments/000001")
    fs.addSymlink("attachments/000001")
    const linked = expectError(await session.archiveIssue(1), "INVALID_PATH")
    expect(linked.message).toContain("attachments/000001")
    expect((await fs.stat("000001.md"))?.kind).toBe("file")
    expect((await fs.stat("attachments/000001"))?.kind).toBe("symlink")
  })
})

describe("unarchiving (spec 8.8)", () => {
  it("scenario C: an issue with an attachment is archived, looked at outside the app, and unarchived", async () => {
    const { fs, session, environment, events } = await setup()
    expectOk(await session.applyChange(1, { type: "set-status", value: "in-progress", seen: "backlog" }))
    const historyBefore = await snapshot(fs, `${HISTORY}/000001`)
    environment.advance(60_000)
    expectOk(await session.archiveIssue(1))

    // Outside the app: the reference in the text leads from the issue file to the attached file.
    const archived = await readText(fs, `${ARCHIVE}/000001.md`)
    const reference = /\]\((attachments\/000001\/shot\.png)\)/.exec(archived)?.[1]
    expect(reference).toBe("attachments/000001/shot.png")
    expect(text(await fs.readFile(`${ARCHIVE}/${reference}`))).toBe("PNG bytes")

    environment.advance(60_000)
    events.length = 0
    const back = expectOk(await session.unarchiveIssue({ id: 1 }))

    expect(back).toMatchObject({
      id: 1,
      status: "in-progress",
      warnings: [],
      archivedAt: null,
      unarchivedAt: "2026-11-12T09:03:00Z",
      updatedAt: "2026-11-12T09:03:00Z",
    })
    expect(session.listActive().map((issue) => issue.id)).toContain(1)
    expect(events).toEqual([
      { type: "issue-added", id: 1, version: back.version },
      { type: "stored-changed", location: "archive" },
    ])
    const files = await snapshot(fs)
    expect(files["attachments/000001/shot.png"]).toBe("PNG bytes")
    expect(files["000001.md"]).toContain("](attachments/000001/shot.png)")
    expect(files["000001.md"]).toMatch(/^unarchived_at: "2026-11-12T09:03:00Z"$/m)
    expect(files["000001.md"]).not.toMatch(/^archived_at/m)
    expect(Object.keys(files).filter((path) => path.startsWith(`${ARCHIVE}/`))).toEqual([])
    // The history is intact: what was there is unchanged, and the two moves were added.
    const history = await snapshot(fs, `${HISTORY}/000001`)
    expect(history).toMatchObject(historyBefore)
    expect(Object.keys(history)).toHaveLength(Object.keys(historyBefore).length + 4)
    expect(metadata(files, 1, 4)).toMatchObject({ source: "application", events: [{ type: "unarchived" }] })
    expect(metadata(files, 1, 4).snapshot).toBe(files["000001.md"])
  })

  it("keeps the rank when it is free in the column, and goes to the top when it is not", async () => {
    const { session } = await newWorkspace()
    const first = expectOk(await session.createIssue({ title: "First" }))
    expectOk(await session.archiveIssue(1))
    // The column is empty again, so the next issue gets the rank the archived one has.
    const second = expectOk(await session.createIssue({ title: "Second" }))
    expect(second.rank).toBe(first.rank)

    const back = expectOk(await session.unarchiveIssue({ id: 1 }))
    expect(back.rank).not.toBe(first.rank)
    expect(back.warnings).toEqual([])
    expect(session.listActive().map((issue) => issue.id)).toEqual([1, 2])

    // With the rank free, it is kept: the issue comes back where it was, below the one above it, and
    // not at the top, which is where an issue without a usable rank would go.
    expectOk(await session.archiveIssue(2))
    expect(expectOk(await session.unarchiveIssue({ id: 2 })).rank).toBe(second.rank)
    expect(session.listActive().map((issue) => issue.id)).toEqual([1, 2])
  })

  it("asks for a status when the one of the issue is gone, and moves nothing until it has one", async () => {
    const { fs, environment, session } = await setup()
    expectOk(await session.applyChange(1, { type: "set-status", value: "in-review", seen: "backlog" }))
    expectOk(await session.archiveIssue(1))
    await session.close()
    const config = await readText(fs, ".napkid/config.yaml")
    await writeExternally(fs, ".napkid/config.yaml", config.replace(/^ {4}- \{ id: in-review.*\n/m, ""))
    const reopened = await reopen(fs, environment)
    const before = await snapshot(fs)

    const refused = expectError(await reopened.unarchiveIssue({ id: 1 }), "VALIDATION_ERROR")
    expect(refused.details).toEqual({ field: "status", value: "in-review" })
    expectError(await reopened.unarchiveIssue({ id: 1, status: "nonsense" }), "VALIDATION_ERROR")
    expect(await snapshot(fs)).toEqual(before)

    const back = expectOk(await reopened.unarchiveIssue({ id: 1, status: "todo" }))
    expect(back.status).toBe("todo")
    const files = await snapshot(fs)
    expect(metadata(files, 1, 4).events).toEqual([
      { type: "unarchived" },
      { type: "field_changed", field: "status", from: "in-review", to: "todo" },
    ])
  })

  it("ignores a replacement for a status that still exists: the status is kept through every move", async () => {
    const { session } = await setup()
    expectOk(await session.archiveIssue(1))
    const back = expectOk(await session.unarchiveIssue({ id: 1, status: "done", priority: "low" }))
    expect(back).toMatchObject({ status: "backlog", priority: "urgent", completedAt: null })
  })

  it("brings an issue back with a Warning when a field has become required since", async () => {
    const { fs, environment, session } = await setup()
    expectOk(await session.archiveIssue(2))
    await session.close()
    const config = await readText(fs, ".napkid/config.yaml")
    await writeExternally(
      fs,
      ".napkid/config.yaml",
      config.replace("  priority:\n    mode: optional", "  priority:\n    mode: required"),
    )
    const reopened = await reopen(fs, environment)
    const back = expectOk(await reopened.unarchiveIssue({ id: 2 }))
    expect(back.warnings.map((warning) => warning.code)).toEqual(["required-field-missing"])
    expect(reopened.listActive().map((issue) => issue.id)).toContain(2)
  })

  it("reports a damaged file and an ID that is in use, and overwrites or repairs nothing", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(1))
    expectOk(await session.archiveIssue(2))
    await writeExternally(fs, "000001.md", issueText(1))
    await writeExternally(fs, `${ARCHIVE}/000002.md`, "---\nid: 2\ntitle: [broken\n---\n")
    const before = await snapshot(fs)

    const collision = expectError(await session.unarchiveIssue({ id: 1 }), "VALIDATION_ERROR")
    expect(collision.message).toContain('"000001.md"')
    const damaged = expectError(await session.unarchiveIssue({ id: 2 }), "ISSUE_READ_ONLY")
    expect(damaged.message).toContain("Issue 2")
    expectError(await session.unarchiveIssue({ id: 7 }), "ISSUE_NOT_FOUND")
    expect(await snapshot(fs)).toEqual(before)

    // A file whose content names another issue than its name does is not that issue.
    await writeExternally(fs, `${ARCHIVE}/000002.md`, issueText(3))
    expectError(await session.unarchiveIssue({ id: 2 }), "ISSUE_READ_ONLY")
  })

  it("refuses when something is where the attachment folder belongs, and leaves the issue in the archive", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(1))
    await fs.makeDir("attachments/000001")
    await writeExternally(fs, "attachments/000001/other.txt", "not ours")
    const before = await snapshot(fs)
    const refused = expectError(await session.unarchiveIssue({ id: 1 }), "INVALID_PATH")
    expect(refused.message).toContain('"attachments/000001"')
    expect(await snapshot(fs)).toEqual(before)
  })
})

describe("the trash (spec 8.7, 8.10)", () => {
  it("takes an issue from the board: trashed_at is set, and status, rank, and attachments are kept", async () => {
    const { fs, session, events } = await setup()
    const before = await readText(fs, "000001.md")

    expect(expectOk(await session.trashIssue({ id: 1, from: "board" }))).toBeNull()

    const files = await snapshot(fs)
    expect(files["000001.md"]).toBeUndefined()
    expect(files[`${TRASH}/000001.md`]).toBe(
      before.replace(
        'updated_at: "2026-11-12T09:00:00Z"\n',
        'updated_at: "2026-11-12T09:01:00Z"\ntrashed_at: "2026-11-12T09:01:00Z"\n',
      ),
    )
    expect(files[`${TRASH}/attachments/000001/shot.png`]).toBe("PNG bytes")
    expect(events).toEqual([
      { type: "issue-removed", id: 1 },
      { type: "stored-changed", location: "trash" },
    ])
    expect(metadata(files, 1, 2)).toMatchObject({
      events: [{ type: "trashed" }],
      snapshot: files[`${TRASH}/000001.md`],
    })
    expectError(await session.getIssue(1), "ISSUE_NOT_FOUND")
  })

  it("takes an issue from the archive: archived_at stays beside trashed_at", async () => {
    const { fs, session, environment, events } = await setup()
    expectOk(await session.archiveIssue(1))
    environment.advance(60_000)
    events.length = 0

    expectOk(await session.trashIssue({ id: 1, from: "archive" }))

    const files = await snapshot(fs)
    expect(Object.keys(files).filter((path) => path.startsWith(`${ARCHIVE}/`))).toEqual([])
    expect(files[`${TRASH}/000001.md`]).toContain(
      'archived_at: "2026-11-12T09:01:00Z"\ntrashed_at: "2026-11-12T09:02:00Z"\n',
    )
    expect(files[`${TRASH}/attachments/000001/shot.png`]).toBe("PNG bytes")
    expect(events).toEqual([
      { type: "stored-changed", location: "archive" },
      { type: "stored-changed", location: "trash" },
    ])
    expect(metadata(files, 1, 3)).toMatchObject({ events: [{ type: "trashed" }] })
  })

  it("INV-1: refuses when the ID is already in the trash, and leaves both files as they are", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(2))
    await fs.makeDir(TRASH)
    await writeExternally(fs, `${TRASH}/000002.md`, "left here by something else")
    const before = await snapshot(fs)
    const refused = expectError(await session.trashIssue({ id: 2, from: "archive" }), "INVALID_PATH")
    expect(refused.message).toContain(`${TRASH}/000002.md`)
    expect(await snapshot(fs)).toEqual(before)
  })

  it("says from where: an active issue is not taken from the archive, nor an archived one from the board", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(2))
    const before = await snapshot(fs)
    expectError(await session.trashIssue({ id: 1, from: "archive" }), "ISSUE_NOT_FOUND")
    expectError(await session.trashIssue({ id: 2, from: "board" }), "ISSUE_NOT_FOUND")
    // What the type rules out can still arrive over IPC, so it is asserted past the type here.
    expectError(await session.trashIssue({ id: 1, from: "trash" } as never), "VALIDATION_ERROR")
    expect(await snapshot(fs)).toEqual(before)
  })

  it("restores: trashed_at and archived_at go, restored_at is set, and the issue is on the board again", async () => {
    const { fs, session, environment, events } = await setup()
    expectOk(await session.archiveIssue(1))
    expectOk(await session.trashIssue({ id: 1, from: "archive" }))
    environment.advance(60_000)
    events.length = 0

    const back = expectOk(await session.restoreFromTrash({ id: 1 }))

    expect(back).toMatchObject({
      id: 1,
      status: "backlog",
      priority: "urgent",
      warnings: [],
      archivedAt: null,
      trashedAt: null,
      restoredAt: "2026-11-12T09:02:00Z",
      updatedAt: "2026-11-12T09:02:00Z",
    })
    const files = await snapshot(fs)
    expect(files["000001.md"]).not.toMatch(/^(archived_at|trashed_at)/m)
    expect(files["attachments/000001/shot.png"]).toBe("PNG bytes")
    expect(Object.keys(files).filter((path) => path.startsWith(`${TRASH}/`))).toEqual([])
    expect(events).toEqual([
      { type: "issue-added", id: 1, version: back.version },
      { type: "stored-changed", location: "trash" },
    ])
    expect(metadata(files, 1, 4)).toMatchObject({
      events: [{ type: "restored_from_trash" }],
      snapshot: files["000001.md"],
    })
    expect(session.listActive().map((issue) => issue.id)).toContain(1)
  })

  it("scenario D: the status of a trashed issue is deleted; restore finds that out and waits for a replacement", async () => {
    const { fs, environment, session } = await setup()
    expectOk(await session.applyChange(1, { type: "set-status", value: "in-review", seen: "backlog" }))
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    await session.close()
    const trashed = await filesIn(fs, TRASH)
    const config = await readText(fs, ".napkid/config.yaml")
    await writeExternally(fs, ".napkid/config.yaml", config.replace(/^ {4}- \{ id: in-review.*\n/m, ""))

    const reopened = await reopen(fs, environment)
    // The change of the configuration did not touch the trash.
    expect(await filesIn(fs, TRASH)).toEqual(trashed)

    const refused = expectError(await reopened.restoreFromTrash({ id: 1 }), "VALIDATION_ERROR")
    expect(refused.details).toEqual({ field: "status", value: "in-review" })
    expect(await filesIn(fs, TRASH)).toEqual(trashed)
    expect(reopened.listActive().map((issue) => issue.id)).toEqual([2])

    const back = expectOk(await reopened.restoreFromTrash({ id: 1, status: "done" }))
    expect(back.status).toBe("done")
    // It enters a completed status now, so that is when it was completed (spec 8.9).
    expect(back.completedAt).toBe(back.restoredAt)
    expect(await filesIn(fs, TRASH)).toEqual({})
  })

  it("lets the user replace or clear a priority that is gone", async () => {
    const { fs, environment, session } = await setup()
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    await session.close()
    const config = await readText(fs, ".napkid/config.yaml")
    await writeExternally(fs, ".napkid/config.yaml", config.replace(/^ {4}- \{ id: urgent.*\n/m, ""))
    const reopened = await reopen(fs, environment)

    const refused = expectError(await reopened.restoreFromTrash({ id: 1 }), "VALIDATION_ERROR")
    expect(refused.details).toEqual({ field: "priority", value: "urgent" })
    expectError(await reopened.restoreFromTrash({ id: 1, priority: "made-up" }), "VALIDATION_ERROR")

    const cleared = expectOk(await reopened.restoreFromTrash({ id: 1, priority: null }))
    expect(cleared.priority).toBeNull()
    expect(await readText(fs, "000001.md")).not.toContain("priority:")
    const files = await snapshot(fs)
    expect(metadata(files, 1, 3).events).toEqual([
      { type: "restored_from_trash" },
      { type: "field_changed", field: "priority", from: "urgent", to: null },
    ])

    expectOk(await reopened.trashIssue({ id: 1, from: "board" }))
    expect(expectOk(await reopened.restoreFromTrash({ id: 1, priority: "high" })).priority).toBeNull()
  })

  it("refuses to restore what is damaged, misnamed, or in the way of something, with the reason", async () => {
    const { fs, session } = await setup()
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    expectOk(await session.trashIssue({ id: 2, from: "board" }))

    // An active issue with the same ID.
    await writeExternally(fs, "000002.md", issueText(2))
    let before = await snapshot(fs)
    expect(expectError(await session.restoreFromTrash({ id: 2 }), "VALIDATION_ERROR").message).toContain('"000002.md"')
    expect(await snapshot(fs)).toEqual(before)
    await fs.remove("000002.md")

    // The same ID in the archive: the issue would be a duplicate the moment it is back.
    await fs.makeDir(ARCHIVE)
    await writeExternally(fs, `${ARCHIVE}/000002.md`, issueText(2))
    expectError(await session.restoreFromTrash({ id: 2 }), "VALIDATION_ERROR")
    await fs.remove(`${ARCHIVE}/000002.md`)

    // Unsafe attachment paths: something where the folder belongs, and a link in place of the folder.
    await fs.makeDir("attachments/000001")
    before = await snapshot(fs)
    expectError(await session.restoreFromTrash({ id: 1 }), "INVALID_PATH")
    expect(await snapshot(fs)).toEqual(before)
    await fs.remove("attachments/000001")
    await fs.remove(`${TRASH}/attachments/000001`)
    fs.addSymlink(`${TRASH}/attachments/000001`)
    expectError(await session.restoreFromTrash({ id: 1 }), "INVALID_PATH")
    expect((await fs.stat(`${TRASH}/000001.md`))?.kind).toBe("file")

    // Invalid structure, and a file that is another issue than its name says.
    await writeExternally(
      fs,
      `${TRASH}/000002.md`,
      "---\nid: 2\ntitle: x\nstatus: todo\n---\n<!-- napkid:updates:end -->\n",
    )
    expectError(await session.restoreFromTrash({ id: 2 }), "ISSUE_READ_ONLY")
    await writeExternally(fs, `${TRASH}/000002.md`, issueText(8))
    expect(expectError(await session.restoreFromTrash({ id: 2 }), "ISSUE_READ_ONLY").message).toContain("8")
    expect(session.listActive()).toEqual([])
  })

  it("keeps a committed move pending while the attachment folder is busy, and finishes on retry", async () => {
    const { fs, environment, session } = await setup()
    await session.close()
    const busy = createFaultFileSystem(fs, {
      failures: [{ operation: "rename", path: "attachments/000001", reason: "busy", times: 1 }],
    })
    const opened = expectOk(await openWorkspace(busy, environment))
    const events: WorkspaceEvent[] = []
    opened.on((event) => events.push(event))

    const error = expectError(await opened.trashIssue({ id: 1, from: "board" }), "OPERATION_PENDING")
    expect(error.details).toMatchObject({ operation: "Move issue 1 to the trash", reason: "blocked" })
    expectError(await opened.archiveIssue(2), "OPERATION_PENDING")
    // The attachments are still where they were; nothing of them is lost while the move waits.
    expect(text(await fs.readFile("attachments/000001/shot.png"))).toBe("PNG bytes")

    expect(expectOk(await opened.retryPendingOperation())).toBeNull()
    const files = await snapshot(fs)
    expect(files[`${TRASH}/000001.md`]).toContain("trashed_at")
    expect(files[`${TRASH}/attachments/000001/shot.png`]).toBe("PNG bytes")
    expect(files["000001.md"]).toBeUndefined()
    expect(opened.listActive().map((issue) => issue.id)).toEqual([2])
    expect(events).toContainEqual({ type: "issue-removed", id: 1 })
    expect(events).toContainEqual({ type: "stored-changed", location: "trash" })
    expect(await filesIn(fs, ".napkid/recovery")).toEqual({})
  })
})

describe("the lists of archived and trashed issues (spec 8.8, 8.10)", () => {
  it("lists what the views show, by ID, and reads the files only when asked", async () => {
    const { session, environment } = await setup()
    expectOk(await session.applyChange(2, { type: "set-status", value: "done", seen: "backlog" }))
    expectOk(await session.archiveIssue(2))
    environment.advance(60_000)
    expectOk(await session.archiveIssue(1))
    expectOk(await session.createIssue({ title: "Thrown away" }))
    expectOk(await session.trashIssue({ id: 3, from: "board" }))

    expect(expectOk(await session.listStored("archive"))).toEqual([
      {
        id: 1,
        name: "000001.md",
        title: "With a file",
        status: "backlog",
        archivedAt: "2026-11-12T09:02:00Z",
        trashedAt: null,
        problem: null,
      },
      {
        id: 2,
        name: "000002.md",
        title: "Another",
        status: "done",
        archivedAt: "2026-11-12T09:01:00Z",
        trashedAt: null,
        problem: null,
      },
    ])
    expect(expectOk(await session.listStored("trash"))).toEqual([
      {
        id: 3,
        name: "000003.md",
        title: "Thrown away",
        status: "backlog",
        archivedAt: null,
        trashedAt: "2026-11-12T09:02:00Z",
        problem: null,
      },
    ])
  })

  it("is empty for a workspace that has never archived or trashed anything", async () => {
    const { fs, session } = await setup()
    const before = await snapshot(fs)
    expect(expectOk(await session.listStored("archive"))).toEqual([])
    expect(expectOk(await session.listStored("trash"))).toEqual([])
    expect(expectOk(await session.trashUsage())).toEqual({
      count: 0,
      markdownBytes: 0,
      historyBytes: 0,
      attachmentBytes: 0,
      totalBytes: 0,
    })
    // INV-3: looking creates nothing.
    expect(await snapshot(fs)).toEqual(before)
    expect(await fs.stat(ARCHIVE)).toBeNull()
  })

  it("INV-13: lists a file it cannot use with the reason, and passes over what is not an issue file", async () => {
    const { fs, session } = await setup()
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    await writeExternally(fs, `${TRASH}/000004.md`, "no frontmatter here")
    await writeExternally(fs, `${TRASH}/5.md`, issueText(5))
    await writeExternally(fs, `${TRASH}/notes.txt`, "something else")
    fs.addSymlink(`${TRASH}/000006.md`)

    const rows = expectOk(await session.listStored("trash"))
    expect(rows.map((row) => [row.id, row.name, row.title, row.problem !== null])).toEqual([
      [1, "000001.md", "With a file", false],
      [4, "000004.md", null, true],
      [5, "5.md", null, true],
      [6, "000006.md", null, true],
    ])
    expect(rows[2]?.problem).toContain("standard form")
    expect(rows[3]?.problem).toContain("symbolic link")
  })

  it("hands out an archived or trashed issue in full, with its attachments and the size of its history", async () => {
    const { session } = await setup()
    expectOk(await session.archiveIssue(1))
    const archived = expectOk(await session.getStored({ id: 1, location: "archive" }))
    expect(archived).toMatchObject({
      location: "archive",
      attachments: ["shot.png"],
      revisions: 2,
      issue: {
        id: 1,
        title: "With a file",
        status: "backlog",
        priority: "urgent",
        description: { text: "See ![shot](attachments/000001/shot.png)." },
        archivedAt: "2026-11-12T09:01:00Z",
        trashedAt: null,
        // In the archive, an archiving time is what the file should have.
        warnings: [],
      },
    })
    expectError(await session.getStored({ id: 1, location: "trash" }), "ISSUE_NOT_FOUND")
    expectError(await session.getStored({ id: 2, location: "archive" }), "ISSUE_NOT_FOUND")

    expectOk(await session.trashIssue({ id: 1, from: "archive" }))
    const trashed = expectOk(await session.getStored({ id: 1, location: "trash" }))
    expect(trashed).toMatchObject({ location: "trash", attachments: ["shot.png"], revisions: 3 })
    expect(trashed.issue.trashedAt).toBe("2026-11-12T09:01:00Z")
  })

  it("serves the image of an archived or trashed issue to its read-only view, and nothing after a deletion", async () => {
    const { session } = await setup()
    expectOk(await session.archiveIssue(1))
    expect(text(expectOk(await session.readAttachment(1, "shot.png")).data)).toBe("PNG bytes")
    expectError(await session.readAttachment(1, "missing.png"), "VALIDATION_ERROR")
    expectOk(await session.trashIssue({ id: 1, from: "archive" }))
    expect(expectOk(await session.readAttachment(1, "shot.png")).contentType).toBe("image/png")
    expectOk(await session.deletePermanently(1))
    expectError(await session.readAttachment(1, "shot.png"), "ISSUE_NOT_FOUND")
  })

  it("refuses a request that names no issue or no place", async () => {
    const { session } = await setup()
    // What the types rule out can still arrive over IPC, so these are asserted past the types.
    expectError(await session.getStored({ id: 0, location: "archive" }), "VALIDATION_ERROR")
    expectError(await session.getStored({ id: 1, location: "history" } as never), "VALIDATION_ERROR")
    expectError(await session.listStored("history" as never), "VALIDATION_ERROR")
    expectError(await session.unarchiveIssue({ id: 1, rank: "a" } as never), "VALIDATION_ERROR")
    expectError(await session.restoreFromTrash({} as never), "VALIDATION_ERROR")
  })

  it("counts nothing for a link in place of a folder of the trash, and does not follow it", async () => {
    const { fs, session } = await setup()
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    const before = expectOk(await session.trashUsage())
    expect(before.attachmentBytes).toBe(9)
    await fs.remove(`${TRASH}/attachments/000001`)
    fs.addSymlink(`${TRASH}/attachments/000001`)
    expect(expectOk(await session.trashUsage())).toEqual({
      ...before,
      attachmentBytes: 0,
      totalBytes: before.totalBytes - 9,
    })
  })

  it("counts what the trash holds: issues, Markdown, history, attachments", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(2))
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    expectOk(await session.createIssue({ title: "Third" }))
    expectOk(await session.trashIssue({ id: 3, from: "board" }))
    await fs.makeDir(`${TRASH}/attachments/000003/nested`)
    await writeExternally(fs, `${TRASH}/attachments/000003/nested/deep.bin`, "12345")

    const files = await snapshot(fs)
    const sum = (prefix: string): number =>
      Object.entries(files)
        .filter(([path]) => path.startsWith(prefix))
        .reduce((total, [, content]) => total + size(content), 0)
    const markdown = size(files[`${TRASH}/000001.md`]) + size(files[`${TRASH}/000003.md`])
    const history = sum(`${HISTORY}/000001/`) + sum(`${HISTORY}/000003/`)
    expect(expectOk(await session.trashUsage())).toEqual({
      count: 2,
      markdownBytes: markdown,
      historyBytes: history,
      attachmentBytes: 9 + 5,
      totalBytes: markdown + history + 14,
    })
  })
})

describe("permanent deletion (spec 8.11)", () => {
  it("scenario K: a trashed issue is deleted for good, and its ID is never used again (INV-8)", async () => {
    const { fs, environment, session, events } = await setup()
    expectOk(await session.saveDraft({ issueId: 1, type: "description", baseHash: HASH, text: "Half a thought" }))
    expectOk(await session.saveDraft({ issueId: 1, type: "update", updateId: null, baseHash: HASH, text: "More" }))
    expectOk(await session.saveDraft({ issueId: 2, type: "description", baseHash: HASH, text: "Of another issue" }))
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    const before = await snapshot(fs)
    const ofIssue1 = (path: string): boolean =>
      path === `${TRASH}/000001.md` ||
      path.startsWith(`${TRASH}/attachments/000001/`) ||
      path.startsWith(`${HISTORY}/000001/`) ||
      path.startsWith(".napkid/recovery/drafts/000001-")
    expect(Object.keys(before).filter(ofIssue1)).toHaveLength(8)
    events.length = 0

    expect(expectOk(await session.deletePermanently(1))).toBeNull()

    const after = await snapshot(fs)
    // The file, the attachments, the history, and the drafts are gone, and nothing else is.
    expect(Object.keys(after).filter(ofIssue1)).toEqual([])
    expect(after).toEqual(Object.fromEntries(Object.entries(before).filter(([path]) => !ofIssue1(path))))
    expect(await fs.stat(`${HISTORY}/000001`)).toBeNull()
    expect(await fs.stat(`${TRASH}/attachments/000001`)).toBeNull()
    expect(events).toEqual([{ type: "stored-changed", location: "trash" }])

    expect(expectOk(await session.createIssue({ title: "The next one" })).id).toBe(3)
    await session.close()
    const reopened = await reopen(fs, environment)
    expect(expectOk(await reopened.createIssue({ title: "And one more" })).id).toBe(4)
  })

  it("INV-9: deletes only from the trash: an active or an archived issue is refused and untouched", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(2))
    const before = await snapshot(fs)
    expectError(await session.deletePermanently(1), "ISSUE_NOT_FOUND")
    expectError(await session.deletePermanently(2), "ISSUE_NOT_FOUND")
    expectError(await session.deletePermanently(9), "ISSUE_NOT_FOUND")
    expect(await snapshot(fs)).toEqual(before)
  })

  it("deletes a trashed file it cannot read, and never follows a link to do so", async () => {
    const { fs, session } = await setup()
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    expectOk(await session.trashIssue({ id: 2, from: "board" }))
    await writeExternally(fs, `${TRASH}/000002.md`, "no longer an issue file")
    expectOk(await session.deletePermanently(2))
    expect(await fs.stat(`${TRASH}/000002.md`)).toBeNull()
    expect(await fs.stat(`${HISTORY}/000002`)).toBeNull()

    await fs.remove(`${TRASH}/attachments/000001`)
    fs.addSymlink(`${TRASH}/attachments/000001`)
    const before = await snapshot(fs)
    const refused = expectError(await session.deletePermanently(1), "INVALID_PATH")
    expect(refused.message).toContain(`${TRASH}/attachments/000001`)
    expect(await snapshot(fs)).toEqual(before)
  })

  it("empties the trash in one go, and touches nothing outside it", async () => {
    const { fs, session, events } = await setup()
    expectOk(await session.createIssue({ title: "Stays active" }))
    expectOk(await session.createIssue({ title: "Stays archived" }))
    expectOk(await session.archiveIssue(4))
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    expectOk(await session.trashIssue({ id: 2, from: "board" }))
    await writeExternally(fs, `${TRASH}/notes.txt`, "not an issue")
    // A link under the name of an issue file is not something napkid put there: it is never removed.
    fs.addSymlink(`${TRASH}/000007.md`)
    expect(expectOk(await session.trashUsage()).count).toBe(2)
    const before = await snapshot(fs)
    const trashed = (path: string): boolean =>
      /^\.napkid\/trash\/00000[12]\.md$/.test(path) ||
      path.startsWith(`${TRASH}/attachments/`) ||
      /^\.napkid\/history\/00000[12]\//.test(path)
    events.length = 0

    expect(expectOk(await session.emptyTrash())).toEqual({ deleted: 2 })

    const after = await snapshot(fs)
    expect(after).toEqual(Object.fromEntries(Object.entries(before).filter(([path]) => !trashed(path))))
    expect(after[`${TRASH}/notes.txt`]).toBe("not an issue")
    expect((await fs.stat(`${TRASH}/000007.md`))?.kind).toBe("symlink")
    expect(expectOk(await session.listStored("trash")).map((row) => [row.id, row.problem !== null])).toEqual([
      [7, true],
    ])
    expect(events).toEqual([{ type: "stored-changed", location: "trash" }])
    expect(session.listActive().map((issue) => issue.id)).toEqual([3])
    expect(expectOk(await session.listStored("archive")).map((row) => row.id)).toEqual([4])

    events.length = 0
    expect(expectOk(await session.emptyTrash())).toEqual({ deleted: 0 })
    expect(events).toEqual([])
    // The name of the link stands for ID 7, and a name in the trash keeps its ID taken (INV-8).
    expect(expectOk(await session.createIssue({ title: "After" })).id).toBe(8)
  })

  it("empties nothing when one issue of the trash cannot be deleted safely", async () => {
    const { fs, session } = await setup()
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    expectOk(await session.trashIssue({ id: 2, from: "board" }))
    await fs.remove(`${TRASH}/attachments/000001`)
    fs.addSymlink(`${TRASH}/attachments/000001`)
    const before = await snapshot(fs)
    expectError(await session.emptyTrash(), "INVALID_PATH")
    expect(await snapshot(fs)).toEqual(before)
  })
})

describe("automatic archiving (spec 8.9)", () => {
  async function completed() {
    const workspace = await newWorkspace()
    const { session, environment } = workspace
    expectOk(await session.createIssue({ title: "Finished" }))
    expectOk(await session.createIssue({ title: "Still open" }))
    environment.advance(60_000)
    const done = expectOk(await session.applyChange(1, { type: "set-status", value: "done", seen: "backlog" }))
    return { ...workspace, done }
  }

  it("scenario E: a completed issue is archived when its time has come, and waits again after it is brought back", async () => {
    const { fs, session, environment, done } = await completed()
    expect(done.completedAt).toBe("2026-11-12T09:01:00Z")

    environment.advance(30 * DAY - 1000)
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })
    environment.advance(1000)
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [1] })

    const files = await snapshot(fs)
    expect(files["000001.md"]).toBeUndefined()
    expect(metadata(files, 1, 3)).toMatchObject({
      source: "automatic",
      events: [{ type: "archived" }],
      snapshot: files[`${ARCHIVE}/000001.md`],
    })
    expect(session.listActive().map((issue) => issue.id)).toEqual([2])

    environment.advance(DAY)
    const back = expectOk(await session.unarchiveIssue({ id: 1 }))
    expect(back.completedAt).toBe("2026-11-12T09:01:00Z")
    // It stays on the board: the waiting period starts again with the unarchiving.
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })
    environment.advance(30 * DAY - 1000)
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })
    expect(session.listActive().map((issue) => issue.id)).toContain(1)
    environment.advance(1000)
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [1] })
    expect(await readText(fs, `${ARCHIVE}/000001.md`)).toContain('completed_at: "2026-11-12T09:01:00Z"\n')
  })

  it("leaves an issue with unsaved text on the board: one the window names, and one with a draft on disk", async () => {
    const { session, environment } = await completed()
    expectOk(await session.applyChange(2, { type: "set-status", value: "done", seen: "backlog" }))
    expectOk(await session.createIssue({ title: "Third" }))
    expectOk(await session.applyChange(3, { type: "set-status", value: "done", seen: "backlog" }))
    expectOk(await session.saveDraft({ issueId: 2, type: "description", baseHash: HASH, text: "Half a thought" }))
    environment.advance(31 * DAY)

    expect(expectOk(await session.archiveCompleted({ unsaved: [1] }))).toEqual({ archived: [3] })
    expect(
      session
        .listActive()
        .map((issue) => issue.id)
        .sort(),
    ).toEqual([1, 2])

    expectOk(await session.discardDraft({ issueId: 2, type: "description" }))
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [1, 2] })
  })

  it("does nothing while it is switched off, and follows the configured number of days", async () => {
    const off = await newWorkspace({ config: (yaml) => yaml.replace("enabled: true", "enabled: false") })
    expectOk(await off.session.createIssue({ title: "Finished", status: "done" }))
    off.environment.advance(400 * DAY)
    expect(expectOk(await off.session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })

    const quick = await newWorkspace({ config: (yaml) => yaml.replace("after_days: 30", "after_days: 2") })
    expectOk(await quick.session.createIssue({ title: "Finished", status: "done" }))
    quick.environment.advance(2 * DAY - 1000)
    expect(expectOk(await quick.session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })
    quick.environment.advance(1000)
    expect(expectOk(await quick.session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [1] })
  })

  it("INV-9: deletes nothing: every file is where it was or in the archive, and the trash is not touched", async () => {
    const { fs, session, environment } = await completed()
    expectOk(await session.importAttachment(1, { name: "report.pdf", data: bytes("PDF bytes") }))
    expectOk(await session.trashIssue({ id: 2, from: "board" }))
    environment.advance(31 * DAY)
    const before = await snapshot(fs)

    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [1] })

    const after = await snapshot(fs)
    expect(after[`${ARCHIVE}/attachments/000001/report.pdf`]).toBe("PDF bytes")
    for (const [path, content] of Object.entries(before)) {
      if (path === "000001.md" || path === "attachments/000001/report.pdf") {
        continue
      }
      expect(after[path], path).toBe(content)
    }
    expect(await filesIn(fs, TRASH)).toEqual(
      Object.fromEntries(Object.entries(before).filter(([path]) => path.startsWith(TRASH))),
    )
  })

  it("archives each issue in a change of its own, and goes on after one that cannot be archived", async () => {
    const { fs, session, environment } = await completed()
    expectOk(await session.applyChange(2, { type: "set-status", value: "done", seen: "backlog" }))
    await fs.makeDir("attachments")
    fs.addSymlink("attachments/000001")
    environment.advance(31 * DAY)

    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [2] })
    expect(session.listActive().map((issue) => issue.id)).toEqual([1])
    expect(environment.logs.some((line) => line.startsWith("warn:") && line.includes("Issue 1"))).toBe(true)
  })

  it("waits for a change that is blocked, and for nothing else: the next run goes on", async () => {
    const { fs, environment, session } = await completed()
    expectOk(await session.importAttachment(1, { name: "report.pdf", data: bytes("PDF bytes") }))
    await session.close()
    environment.advance(31 * DAY)
    const busy = createFaultFileSystem(fs, {
      failures: [{ operation: "rename", path: "attachments/000001", reason: "busy", times: 1 }],
    })
    const opened = expectOk(await openWorkspace(busy, environment))

    // The archive of issue 1 is committed and waits for the folder. That is the user's to deal with.
    expectError(await opened.archiveCompleted({ unsaved: [] }), "OPERATION_PENDING")
    expect(opened.pendingOperation()).toMatchObject({ operation: "Archive issue 1" })
    // Nothing is evaluated while it waits.
    expect(expectOk(await opened.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })
    expectOk(await opened.retryPendingOperation())
    expect(text(await fs.readFile(`${ARCHIVE}/attachments/000001/report.pdf`))).toBe("PDF bytes")
    expect(opened.listActive().map((issue) => issue.id)).toEqual([2])
  })

  it("INV-3: a run with nothing due writes nothing", async () => {
    const { fs, session, environment } = await completed()
    environment.advance(DAY)
    const before = await snapshot(fs)
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toEqual({ archived: [] })
    expect(await snapshot(fs)).toEqual(before)
    expectError(await session.archiveCompleted({ unsaved: [0] }), "VALIDATION_ERROR")
  })
})

describe("drafts and identity across the lifecycle", () => {
  it("keeps the emergency draft of an issue that left the board; it is listed as one that cannot be edited", async () => {
    const { session } = await setup()
    expectOk(await session.saveDraft({ issueId: 1, type: "description", baseHash: HASH, text: "Half a thought" }))
    expectOk(await session.archiveIssue(1))
    expect(expectOk(await session.listDrafts()).map((draft) => [draft.issueId, draft.text])).toEqual([
      [1, "Half a thought"],
    ])
  })

  it("INV-8: an ID in the archive or in the trash is never given to a new issue, also after reopening", async () => {
    const { fs, session } = await setup()
    expectOk(await session.archiveIssue(1))
    expectOk(await session.trashIssue({ id: 2, from: "board" }))
    expect(expectOk(await session.createIssue({ title: "Third" })).id).toBe(3)
    await session.close()
    // Even with the counter lost, the names in the archive and in the trash keep their IDs taken.
    await fs.remove(".napkid/state.json")
    await fs.remove("000003.md")
    await fs.remove(`${HISTORY}/000003`)
    await fs.remove(`${HISTORY}/000002`)
    const reopened = expectOk(await openWorkspace(fs, testEnvironment({ idSeed: 900 })))
    expect(expectOk(await reopened.createIssue({ title: "After" })).id).toBe(3)
    expect(reopened.problems()).toEqual([])
  })
})
