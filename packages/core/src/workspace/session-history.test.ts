import { describe, expect, it } from "vitest"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import {
  expectError,
  expectOk,
  newWorkspace,
  readText,
  reopen,
  snapshot,
  testEnvironment,
  writeExternally,
} from "../test-support/workspace"
import { openWorkspace } from "./workspace"

const HISTORY = ".napkid/history/000001"
const snapshotPath = (revision: number) => `${HISTORY}/${String(revision).padStart(6, "0")}.md`
const metadataPath = (revision: number) => `${HISTORY}/${String(revision).padStart(6, "0")}.json`

/** An issue with a history of five revisions: created, priority, description, an update, the update edited. */
async function setup() {
  const workspace = await newWorkspace()
  const { session, environment } = workspace
  const created = expectOk(
    await session.createIssue({ title: "First title", description: "First description.", tags: ["a"] }),
  )
  environment.advance(60_000)
  expectOk(await session.applyChange(1, { type: "set-priority", value: "high", seen: null }))
  environment.advance(60_000)
  expectOk(
    await session.applyChange(1, {
      type: "set-description",
      text: "Second description.",
      baseHash: created.description.hash,
    }),
  )
  environment.advance(60_000)
  const added = expectOk(await session.applyChange(1, { type: "add-update", text: "An update." }))
  const update = added.updates[0]
  if (update === undefined) {
    throw new Error("The update was not added.")
  }
  environment.advance(60_000)
  const issue = expectOk(
    await session.applyChange(1, {
      type: "edit-update",
      updateId: update.id,
      text: "An update, edited.",
      seenHash: update.hash,
    }),
  )
  return { ...workspace, issue, updateId: update.id }
}

describe("listing revisions (spec 9.2, 9.4)", () => {
  it("lists them oldest first with time, source, and what each one changed", async () => {
    const { session, updateId } = await setup()
    expect(expectOk(await session.listRevisions(1))).toEqual([
      {
        revision: 1,
        timestamp: "2026-11-12T09:00:00Z",
        source: "application",
        events: [{ type: "issue_created" }],
        damaged: false,
      },
      {
        revision: 2,
        timestamp: "2026-11-12T09:01:00Z",
        source: "application",
        events: [{ type: "field_changed", field: "priority", from: null, to: "high" }],
        damaged: false,
      },
      {
        revision: 3,
        timestamp: "2026-11-12T09:02:00Z",
        source: "application",
        events: [{ type: "description_changed" }],
        damaged: false,
      },
      {
        revision: 4,
        timestamp: "2026-11-12T09:03:00Z",
        source: "application",
        events: [{ type: "update_added", updateId }],
        damaged: false,
      },
      {
        revision: 5,
        timestamp: "2026-11-12T09:04:00Z",
        source: "application",
        events: [{ type: "update_edited", updateId }],
        damaged: false,
      },
    ])
  })

  it("needs the metadata only: no snapshot is read for the list", async () => {
    const { fs, session, environment } = await setup()
    await session.close()
    const blind = createFaultFileSystem(fs, {
      failures: [{ operation: "readFile", path: /history\/.*\.md$/, reason: "permission-denied" }],
    })
    environment.alive.clear()
    const reopened = expectOk(await openWorkspace(blind, testEnvironment({ processId: 300, idSeed: 500 })))
    expect(expectOk(await reopened.listRevisions(1))).toHaveLength(5)
  })

  it("records an edit made outside the app as a revision of its own, with its source", async () => {
    const { fs, session } = await setup()
    const file = await readText(fs, "000001.md")
    await writeExternally(fs, "000001.md", file.replace("Second description.", "Edited elsewhere."))
    expectOk(await session.applyChange(1, { type: "set-priority", value: "low", seen: "high" }))

    const list = expectOk(await session.listRevisions(1))
    expect(list.slice(-2)).toMatchObject([
      { revision: 6, source: "external", events: [{ type: "external_change" }] },
      { revision: 7, source: "application", events: [{ type: "field_changed", field: "priority" }] },
    ])
  })

  it("INV-13: lists a revision whose metadata is missing or not understood as damaged, and passes unknown events on", async () => {
    const { fs, session } = await setup()
    await fs.remove(metadataPath(2))
    await writeExternally(fs, metadataPath(3), "{ not json")
    const fourth = JSON.parse(await readText(fs, metadataPath(4)))
    // A metadata file that describes another revision than its name says.
    await writeExternally(fs, metadataPath(4), JSON.stringify({ ...fourth, revision: 9 }))
    const fifth = JSON.parse(await readText(fs, metadataPath(5)))
    await writeExternally(
      fs,
      metadataPath(5),
      JSON.stringify({ ...fifth, events: [{ type: "merged_from", other: 12 }, { type: "description_changed" }] }),
    )

    const list = expectOk(await session.listRevisions(1))
    expect(list.map((entry) => [entry.revision, entry.damaged])).toEqual([
      [1, false],
      [2, true],
      [3, true],
      [4, true],
      [5, false],
    ])
    expect(list[1]).toEqual({ revision: 2, timestamp: null, source: null, events: [], damaged: true })
    expect(list[4]?.events).toEqual([{ type: "unknown", name: "merged_from" }, { type: "description_changed" }])
  })

  it("answers for an issue that is not there as every other call does", async () => {
    const { session } = await setup()
    expectError(await session.listRevisions(7), "ISSUE_NOT_FOUND")
    expectError(await session.getRevision(7, 1), "ISSUE_NOT_FOUND")
  })
})

describe("reading a revision (spec 9.2, 9.5)", () => {
  it("returns the snapshot as it was, and the issue it holds", async () => {
    const { fs, session } = await setup()
    const revision = expectOk(await session.getRevision(1, 2))

    expect(revision).toMatchObject({ revision: 2, source: "application", damaged: false })
    expect(revision.markdown).toBe(await readText(fs, snapshotPath(2)))
    expect(revision.issue).toEqual({
      title: "First title",
      status: "backlog",
      priority: "high",
      dueDate: null,
      tags: ["a"],
      description: "First description.",
      updates: [],
    })
    expect(expectOk(await session.getRevision(1, 5)).issue?.updates).toMatchObject([{ text: "An update, edited." }])
  })

  it("verifies the hash when a revision is read: a changed snapshot is damaged, and still shown", async () => {
    const { fs, session } = await setup()
    const original = await readText(fs, snapshotPath(3))
    await writeExternally(fs, snapshotPath(3), original.replace("Second description.", "Tampered."))

    const revision = expectOk(await session.getRevision(1, 3))
    expect(revision.damaged).toBe(true)
    expect(revision.markdown).toContain("Tampered.")
    // The list goes by the metadata alone and cannot know yet.
    expect(expectOk(await session.listRevisions(1))[2]?.damaged).toBe(false)
  })

  it("shows a snapshot that is no issue file as text", async () => {
    const { fs, session } = await setup()
    await writeExternally(fs, snapshotPath(3), "not an issue file\n")
    const revision = expectOk(await session.getRevision(1, 3))
    expect(revision).toMatchObject({ damaged: true, issue: null, markdown: "not an issue file\n" })
  })

  it("says so when there is no such revision", async () => {
    const { session } = await setup()
    expect(expectError(await session.getRevision(1, 99), "VALIDATION_ERROR").message).toContain("no revision 99")
  })
})

describe("restoring a revision (spec 9.6)", () => {
  it("brings back title, priority, due date, tags, description, and updates, as a new revision", async () => {
    const { fs, session, environment, issue } = await setup()
    const changed = expectOk(
      await session.applyChange(1, { type: "set-title", value: "Later title", seen: "First title" }),
    )
    expectOk(await session.applyChange(1, { type: "set-tags", value: ["b", "c"], seen: ["a"] }))
    const latest = expectOk(await session.applyChange(1, { type: "set-due-date", value: "2026-12-24", seen: null }))
    expect(changed.rank).toBe(issue.rank)
    const before = await snapshot(fs, HISTORY)
    environment.advance(60 * 60 * 1000)

    const restored = expectOk(await session.restoreRevision({ id: 1, revision: 2, seenVersion: latest.version }))

    expect(restored).toMatchObject({
      id: 1,
      title: "First title",
      status: "backlog",
      priority: "high",
      dueDate: null,
      tags: ["a"],
      description: { text: "First description." },
      updates: [],
      // Never changed by a restore: the creation time and the place on the board.
      createdAt: "2026-11-12T09:00:00Z",
      rank: issue.rank,
      updatedAt: "2026-11-12T10:04:00Z",
    })
    const file = await readText(fs, "000001.md")
    expect(file).toContain("<!-- napkid:updates:start -->\n\n<!-- napkid:updates:end -->\n")
    expect(file).not.toContain("An update, edited.")

    // INV-7: a restore adds history and removes none.
    const after = await snapshot(fs, HISTORY)
    expect(Object.fromEntries(Object.entries(after).filter(([path]) => path in before))).toEqual(before)
    const list = expectOk(await session.listRevisions(1))
    expect(list).toHaveLength(9)
    expect(list.at(-1)).toMatchObject({
      revision: 9,
      source: "application",
      events: [{ type: "revision_restored", revision: 2 }],
    })
    // INV-6: the newest revision is the issue file.
    expect(after[snapshotPath(9)]).toBe(file)
  })

  it("brings back updates as they were, with their IDs and times", async () => {
    const { session, issue, updateId } = await setup()
    const update = issue.updates[0]
    const deleted = expectOk(
      await session.applyChange(1, { type: "delete-update", updateId, seenHash: update?.hash ?? "" }),
    )
    expectOk(await session.applyChange(1, { type: "add-update", text: "A later one." }))
    const latest = expectOk(await session.getIssue(1))
    expect(latest.updates).toHaveLength(2)
    expect(deleted.updates[0]?.deletedAt).not.toBeNull()

    const restored = expectOk(await session.restoreRevision({ id: 1, revision: 4, seenVersion: latest.version }))
    expect(restored.updates).toEqual([
      expect.objectContaining({
        id: updateId,
        at: "2026-11-12T09:03:00Z",
        editedAt: null,
        deletedAt: null,
        text: "An update.",
      }),
    ])
  })

  it("puts the issue at the top of its column when the status changes, with the completion time that goes with it", async () => {
    const { session, environment } = await setup()
    expectOk(await session.createIssue({ title: "Other" }))
    environment.advance(60_000)
    const done = expectOk(await session.applyChange(1, { type: "set-status", value: "done", seen: "backlog" }))
    expect(done.completedAt).toBe("2026-11-12T09:05:00Z")

    const restored = expectOk(await session.restoreRevision({ id: 1, revision: 5, seenVersion: done.version }))
    expect(restored).toMatchObject({ status: "backlog", completedAt: null })
    expect(
      session
        .listActive()
        .filter((entry) => entry.status === "backlog")
        .map((entry) => entry.id),
    ).toEqual([1, 2])

    // And forward again, to the revision in which it was done.
    const again = expectOk(await session.restoreRevision({ id: 1, revision: 6, seenVersion: restored.version }))
    expect(again.status).toBe("done")
    expect(again.completedAt).not.toBeNull()
  })

  it("changes nothing and adds no revision when the revision is what the issue already is", async () => {
    const { fs, session, issue } = await setup()
    const before = await snapshot(fs)
    const result = expectOk(await session.restoreRevision({ id: 1, revision: 5, seenVersion: issue.version }))
    expect(result.version).toBe(issue.version)
    expect(await snapshot(fs)).toEqual(before)
  })

  it("INV-1: refuses when the issue is no longer the one the user was looking at", async () => {
    const { fs, session, issue } = await setup()
    const theirs = (await readText(fs, "000001.md")).replace("Second description.", "Edited elsewhere.")
    await writeExternally(fs, "000001.md", theirs)

    const error = expectError(
      await session.restoreRevision({ id: 1, revision: 2, seenVersion: issue.version }),
      "ISSUE_CONFLICT",
    )
    expect(error.details).toMatchObject({ current: { description: { text: "Edited elsewhere." } } })
    expect(await readText(fs, "000001.md")).toBe(theirs)
  })

  it("INV-7: a restore over an edit made outside the app records that edit first, so nothing it replaces is lost", async () => {
    const { fs, session } = await setup()
    const theirs = (await readText(fs, "000001.md")).replace(
      "<!-- napkid:update:end -->",
      "<!-- napkid:update:end -->\n\nA note that another program left between the updates.",
    )
    await writeExternally(fs, "000001.md", theirs)
    // The user has seen the file as it is now, and restores all the same.
    const seen = expectOk(await session.getIssue(1))

    expectOk(await session.restoreRevision({ id: 1, revision: 3, seenVersion: seen.version }))

    expect(await readText(fs, "000001.md")).not.toContain("A note that another program left")
    expect(await readText(fs, snapshotPath(6))).toBe(theirs)
    const history = expectOk(await session.listRevisions(1))
    expect(history.slice(5).map((revision) => [revision.source, revision.events])).toEqual([
      ["external", [{ type: "external_change" }]],
      ["application", [{ type: "revision_restored", revision: 3 }]],
    ])
  })

  it("never restores a damaged revision, a missing one, or one that is no issue file", async () => {
    const { fs, session, issue } = await setup()
    const file = await readText(fs, "000001.md")
    const request = { id: 1, seenVersion: issue.version }
    await writeExternally(fs, snapshotPath(2), (await readText(fs, snapshotPath(2))).replace("First", "Forged"))
    await fs.remove(metadataPath(3))

    expect(
      expectError(await session.restoreRevision({ ...request, revision: 2 }), "VALIDATION_ERROR").message,
    ).toContain("damaged")
    expect(
      expectError(await session.restoreRevision({ ...request, revision: 3 }), "VALIDATION_ERROR").message,
    ).toContain("damaged")
    expectError(await session.restoreRevision({ ...request, revision: 99 }), "VALIDATION_ERROR")
    expectError(await session.restoreRevision({ ...request, revision: 0 }), "VALIDATION_ERROR")
    expect(await readText(fs, "000001.md")).toBe(file)
  })

  it("asks for a replacement when the status or the priority of the revision is not configured any more", async () => {
    const extra = (yaml: string) =>
      yaml
        .replace(
          "    - { id: todo,",
          '    - { id: blocked, name: Blocked, category: active, color: "#AA0000" }\n    - { id: todo,',
        )
        .replace("    - { id: low,", '    - { id: someday, name: Someday, color: "#00AA00" }\n    - { id: low,')
    const { fs, session, environment } = await newWorkspace({ config: extra })
    expectOk(await session.createIssue({ title: "Was blocked", status: "blocked", priority: "someday" }))
    expectOk(await session.applyChange(1, { type: "set-status", value: "todo", seen: "blocked" }))
    expectOk(await session.applyChange(1, { type: "set-priority", value: "high", seen: "someday" }))
    await session.close()
    const config = await readText(fs, ".napkid/config.yaml")
    await writeExternally(
      fs,
      ".napkid/config.yaml",
      config
        .split("\n")
        .filter((line) => !line.includes("id: blocked") && !line.includes("id: someday"))
        .join("\n"),
    )
    environment.alive.clear()
    const reopened = await reopen(fs, testEnvironment({ processId: 300, idSeed: 500 }))
    const issue = expectOk(await reopened.getIssue(1))
    const request = { id: 1, revision: 1, seenVersion: issue.version }

    const status = expectError(await reopened.restoreRevision(request), "VALIDATION_ERROR")
    expect(status.details).toEqual({ field: "status", value: "blocked" })
    const priority = expectError(
      await reopened.restoreRevision({ ...request, status: "in-progress" }),
      "VALIDATION_ERROR",
    )
    expect(priority.details).toEqual({ field: "priority", value: "someday" })
    expectError(await reopened.restoreRevision({ ...request, status: "nowhere", priority: null }), "VALIDATION_ERROR")
    expect(expectOk(await reopened.getIssue(1)).version).toBe(issue.version)

    // The priority may be replaced or cleared.
    const restored = expectOk(await reopened.restoreRevision({ ...request, status: "in-progress", priority: null }))
    expect(restored).toMatchObject({ status: "in-progress", priority: null, title: "Was blocked" })
  })

  it("INV-2: keeps the text around the regions of the file as it is now, and takes the updates region from the revision", async () => {
    const written = `---
id: 4
title: By hand
status: todo
ticket: EXP-17
---

Text before the description.

<!-- napkid:description:start -->
Original description.
<!-- napkid:description:end -->

Text between the regions.

<!-- napkid:updates:start -->
<!-- napkid:update:start id="one" at="2026-11-01T10:00:00Z" origin="import" -->
The first one.
<!-- napkid:update:end -->

A note between updates.

<!-- napkid:updates:end -->

Text after the updates.
`
    const { fs, session } = await newWorkspace({ files: { "000004.md": written } })
    const first = expectOk(await session.getIssue(4))
    // The first change records the file as found (revision 1), then itself (revision 2).
    const changed = expectOk(
      await session.applyChange(4, {
        type: "set-description",
        text: "Rewritten description.",
        baseHash: first.description.hash,
      }),
    )
    const added = expectOk(await session.applyChange(4, { type: "add-update", text: "A second one." }))
    expect(changed.updates).toHaveLength(1)

    const restored = expectOk(await session.restoreRevision({ id: 4, revision: 1, seenVersion: added.version }))

    expect(restored.description.text).toBe("Original description.")
    expect(restored.updates.map((update) => update.text)).toEqual(["The first one."])
    const file = await readText(fs, "000004.md")
    for (const kept of [
      "ticket: EXP-17\n",
      "Text before the description.\n",
      "Text between the regions.\n",
      '<!-- napkid:update:start id="one" at="2026-11-01T10:00:00Z" origin="import" -->\nThe first one.\n<!-- napkid:update:end -->',
      "A note between updates.\n",
      "Text after the updates.\n",
    ]) {
      expect(file, kept).toContain(kept)
    }
    expect(file).not.toContain("A second one.")
  })

  it("restores into a revision that had no markers yet: the updates region becomes empty", async () => {
    const { fs, session } = await newWorkspace({
      files: { "000005.md": "---\nid: 5\ntitle: Plain\nstatus: todo\n---\n\nPlain text.\n" },
    })
    const added = expectOk(await session.applyChange(5, { type: "add-update", text: "An update." }))
    const restored = expectOk(await session.restoreRevision({ id: 5, revision: 1, seenVersion: added.version }))
    expect(restored.updates).toEqual([])
    expect(restored.description.text).toBe("Plain text.")
    expect(await readText(fs, "000005.md")).toContain("<!-- napkid:updates:start -->\n\n<!-- napkid:updates:end -->")
  })
})
