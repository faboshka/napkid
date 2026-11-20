import type { IssueDetail } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { expectError, expectOk, newWorkspace, readText, snapshot, writeExternally } from "../test-support/workspace"

const HISTORY = ".napkid/history/000001"

async function setup() {
  const workspace = await newWorkspace()
  const issue = expectOk(await workspace.session.createIssue({ title: "With updates", description: "Described." }))
  return { ...workspace, issue }
}

async function revisions(fs: Parameters<typeof snapshot>[0]) {
  const files = await snapshot(fs, HISTORY)
  return Object.entries(files)
    .filter(([path]) => path.endsWith(".json"))
    .map(([path, content]) => ({ ...JSON.parse(content), snapshot: files[path.replace(".json", ".md")] }))
}

const updateOf = (issue: IssueDetail, position: number) => {
  const update = issue.updates[position]
  if (update === undefined) {
    throw new Error(`The issue has no update at position ${position}.`)
  }
  return update
}

describe("updates (spec 8.5)", () => {
  it("appends an update with a new ID and the time, as the block of spec 6.1, and records a revision", async () => {
    const { fs, session, environment } = await setup()
    environment.advance(60 * 60 * 1000)

    const issue = expectOk(
      await session.applyChange(1, { type: "add-update", text: "\nInitial implementation started.\n" }),
    )

    expect(issue.updates).toHaveLength(1)
    const update = updateOf(issue, 0)
    expect(update).toMatchObject({
      at: "2026-11-12T10:00:00Z",
      editedAt: null,
      deletedAt: null,
      text: "Initial implementation started.",
    })
    expect(update.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(issue.updatedAt).toBe("2026-11-12T10:00:00Z")
    expect(await readText(fs, "000001.md")).toContain(`## Updates

<!-- napkid:updates:start -->

<!-- napkid:update:start id="${update.id}" at="2026-11-12T10:00:00Z" -->

### 2026-11-12 10:00 UTC

Initial implementation started.

<!-- napkid:update:end -->

<!-- napkid:updates:end -->
`)
    const history = await revisions(fs)
    expect(history.at(-1)).toMatchObject({
      revision: 2,
      source: "application",
      events: [{ type: "update_added", update_id: update.id }],
    })
    // INV-6: the newest revision is the issue file.
    expect(history.at(-1)?.snapshot).toBe(await readText(fs, "000001.md"))
  })

  it("keeps updates oldest first: a new one goes to the end", async () => {
    const { fs, session, environment } = await setup()
    for (const text of ["First.", "Second.", "Third."]) {
      environment.advance(60_000)
      expectOk(await session.applyChange(1, { type: "add-update", text }))
    }
    const issue = expectOk(await session.getIssue(1))
    expect(issue.updates.map((update) => update.text)).toEqual(["First.", "Second.", "Third."])
    const file = await readText(fs, "000001.md")
    expect(file.indexOf("First.")).toBeLessThan(file.indexOf("Second."))
    expect(file.indexOf("Second.")).toBeLessThan(file.indexOf("Third."))
    // One blank line between blocks, as between a block and the marker that ends the region.
    expect(file).toContain("<!-- napkid:update:end -->\n\n<!-- napkid:update:start ")
    expect(file).toContain("<!-- napkid:update:end -->\n\n<!-- napkid:updates:end -->\n")
  })

  it("edits an update: the ID and the creation time stay, the edit time and the heading say so", async () => {
    const { fs, session, environment } = await setup()
    const added = updateOf(expectOk(await session.applyChange(1, { type: "add-update", text: "As first written." })), 0)
    environment.advance(30 * 60 * 1000)

    const issue = expectOk(
      await session.applyChange(1, {
        type: "edit-update",
        updateId: added.id,
        text: "As corrected.",
        seenHash: added.hash,
      }),
    )

    expect(updateOf(issue, 0)).toMatchObject({
      id: added.id,
      at: "2026-11-12T09:00:00Z",
      editedAt: "2026-11-12T09:30:00Z",
      deletedAt: null,
      text: "As corrected.",
    })
    const file = await readText(fs, "000001.md")
    expect(file).toContain(
      `<!-- napkid:update:start id="${added.id}" at="2026-11-12T09:00:00Z" edited_at="2026-11-12T09:30:00Z" -->\n\n### 2026-11-12 09:00 UTC (edited)\n\nAs corrected.\n\n<!-- napkid:update:end -->`,
    )
    expect(file).not.toContain("As first written.")
    expect((await revisions(fs)).at(-1)?.events).toEqual([{ type: "update_edited", update_id: added.id }])
  })

  it("deletes an update to a visible tombstone, and keeps the content in the history", async () => {
    const { fs, session, environment } = await setup()
    const added = updateOf(expectOk(await session.applyChange(1, { type: "add-update", text: "Said too much." })), 0)
    environment.advance(2 * 60 * 60 * 1000)

    const issue = expectOk(
      await session.applyChange(1, { type: "delete-update", updateId: added.id, seenHash: added.hash }),
    )

    expect(updateOf(issue, 0)).toMatchObject({
      id: added.id,
      at: "2026-11-12T09:00:00Z",
      deletedAt: "2026-11-12T11:00:00Z",
      text: "*This update was deleted.*",
    })
    const file = await readText(fs, "000001.md")
    expect(file).toContain(
      `<!-- napkid:update:start id="${added.id}" at="2026-11-12T09:00:00Z" deleted_at="2026-11-12T11:00:00Z" -->\n\n### 2026-11-12 09:00 UTC (deleted)\n\n*This update was deleted.*\n\n<!-- napkid:update:end -->`,
    )
    expect(file).not.toContain("Said too much.")
    const history = await revisions(fs)
    expect(history.at(-1)?.events).toEqual([{ type: "update_deleted", update_id: added.id }])
    // Deleting does not purge: the revision before still holds the text (INV-7).
    expect(history.at(-2)?.snapshot).toContain("Said too much.")
  })

  it("restores a deleted update with the text of the newest revision in which it was not deleted", async () => {
    const { fs, session, environment } = await setup()
    const added = updateOf(expectOk(await session.applyChange(1, { type: "add-update", text: "Version one." })), 0)
    environment.advance(60_000)
    const edited = updateOf(
      expectOk(
        await session.applyChange(1, {
          type: "edit-update",
          updateId: added.id,
          text: "Version two.",
          seenHash: added.hash,
        }),
      ),
      0,
    )
    environment.advance(60_000)
    const deleted = updateOf(
      expectOk(await session.applyChange(1, { type: "delete-update", updateId: added.id, seenHash: edited.hash })),
      0,
    )
    // Something else happens to the issue in between.
    expectOk(await session.applyChange(1, { type: "set-priority", value: "high", seen: null }))
    environment.advance(60_000)

    const issue = expectOk(
      await session.applyChange(1, { type: "restore-update", updateId: added.id, seenHash: deleted.hash }),
    )

    // The edit time was kept beside the deletion and is still there (review question Q10).
    expect(updateOf(issue, 0)).toMatchObject({
      id: added.id,
      at: "2026-11-12T09:00:00Z",
      editedAt: "2026-11-12T09:01:00Z",
      deletedAt: null,
      text: "Version two.",
    })
    expect(await readText(fs, "000001.md")).toContain("### 2026-11-12 09:00 UTC (edited)\n\nVersion two.\n")
    expect((await revisions(fs)).at(-1)?.events).toEqual([{ type: "update_restored", update_id: added.id }])
    expect(issue.priority).toBe("high")
  })

  it("each create, edit, delete, and restore is one revision; a change that changes nothing is none", async () => {
    const { fs, session } = await setup()
    const count = async () => (await revisions(fs)).length
    const before = await count()
    const added = updateOf(expectOk(await session.applyChange(1, { type: "add-update", text: "One." })), 0)
    expect(await count()).toBe(before + 1)

    // The same text, a restore of something that is not deleted: nothing to write (spec 8.1).
    expectOk(
      await session.applyChange(1, { type: "edit-update", updateId: added.id, text: "One.\n", seenHash: added.hash }),
    )
    expectOk(await session.applyChange(1, { type: "restore-update", updateId: added.id, seenHash: added.hash }))
    expect(await count()).toBe(before + 1)

    const deleted = updateOf(
      expectOk(await session.applyChange(1, { type: "delete-update", updateId: added.id, seenHash: added.hash })),
      0,
    )
    expect(await count()).toBe(before + 2)
    // Deleting what is deleted changes nothing either.
    expectOk(await session.applyChange(1, { type: "delete-update", updateId: added.id, seenHash: deleted.hash }))
    expect(await count()).toBe(before + 2)
  })

  it("refuses to edit a deleted update, and an update without text", async () => {
    const { fs, session } = await setup()
    expectError(await session.applyChange(1, { type: "add-update", text: " \n " }), "VALIDATION_ERROR")
    const added = updateOf(expectOk(await session.applyChange(1, { type: "add-update", text: "Text." })), 0)
    expectError(
      await session.applyChange(1, { type: "edit-update", updateId: added.id, text: "", seenHash: added.hash }),
      "VALIDATION_ERROR",
    )
    const deleted = updateOf(
      expectOk(await session.applyChange(1, { type: "delete-update", updateId: added.id, seenHash: added.hash })),
      0,
    )
    const file = await readText(fs, "000001.md")
    const refusal = expectError(
      await session.applyChange(1, {
        type: "edit-update",
        updateId: added.id,
        text: "Back from the dead.",
        seenHash: deleted.hash,
      }),
      "VALIDATION_ERROR",
    )
    expect(refusal.message).toContain("Restore it first")
    expect(await readText(fs, "000001.md")).toBe(file)
  })

  it("INV-1: a change to an update that is no longer what the user saw, or is gone, is a conflict and writes nothing", async () => {
    const { fs, session } = await setup()
    const added = updateOf(expectOk(await session.applyChange(1, { type: "add-update", text: "As seen." })), 0)
    const file = await readText(fs, "000001.md")
    const theirs = file.replace("As seen.", "As rewritten in another editor.")
    await writeExternally(fs, "000001.md", theirs)

    for (const change of [
      { type: "edit-update", updateId: added.id, text: "Mine.", seenHash: added.hash },
      { type: "delete-update", updateId: added.id, seenHash: added.hash },
      { type: "restore-update", updateId: added.id, seenHash: added.hash },
      { type: "delete-update", updateId: "no-such-update", seenHash: added.hash },
    ] as const) {
      const error = expectError(await session.applyChange(1, change), "ISSUE_CONFLICT")
      // The conflict carries the issue as it is now.
      expect(error.details).toMatchObject({ current: { updates: [{ text: "As rewritten in another editor." }] } })
    }
    expect(await readText(fs, "000001.md")).toBe(theirs)
  })

  it("a new update never conflicts: it is added to the file as another program left it", async () => {
    const { fs, session } = await setup()
    const file = await readText(fs, "000001.md")
    await writeExternally(fs, "000001.md", file.replace("Described.", "Described elsewhere."))

    const issue = expectOk(await session.applyChange(1, { type: "add-update", text: "Added in napkid." }))

    expect(issue.description.text).toBe("Described elsewhere.")
    expect(issue.updates.map((update) => update.text)).toEqual(["Added in napkid."])
    // The external edit is recorded before the app's change (spec 9.3).
    expect((await revisions(fs)).slice(-2).map((revision) => revision.source)).toEqual(["external", "application"])
  })

  it("W4: refuses an update whose text would break the file, and accepts the same text inside a code fence", async () => {
    const { fs, session } = await setup()
    const file = await readText(fs, "000001.md")
    for (const text of ["<!-- napkid:update:end -->", "<!-- napkid:updates:end -->", "```\nnever closed"]) {
      expectError(await session.applyChange(1, { type: "add-update", text }), "INVALID_MARKDOWN")
    }
    expect(await readText(fs, "000001.md")).toBe(file)

    const fenced = "Markers look like this:\n\n```\n<!-- napkid:update:end -->\n```"
    const issue = expectOk(await session.applyChange(1, { type: "add-update", text: fenced }))
    expect(updateOf(issue, 0).text).toBe(fenced)
    expect(updateOf(expectOk(await session.getIssue(1)), 0).text).toBe(fenced)
  })

  it("keeps a heading of the user's own inside an update, and Markdown of any kind", async () => {
    const { session } = await setup()
    const text = "### 2026-11-12 10:00 UTC\n\n## My own heading\n\n- a list\n\n| a | b |\n|---|---|\n| 1 | 2 |"
    const issue = expectOk(await session.applyChange(1, { type: "add-update", text }))
    // The generated heading is not content; a line of the same shape that the user wrote is.
    expect(updateOf(issue, 0).text).toBe(text)
    expect(updateOf(expectOk(await session.getIssue(1)), 0).text).toBe(text)
  })

  it("cannot restore an update whose text no revision holds", async () => {
    const tombstone = `---
id: 7
title: Tombstone only
status: todo
---

## Description

<!-- napkid:description:start -->

<!-- napkid:description:end -->

## Updates

<!-- napkid:updates:start -->

<!-- napkid:update:start id="u-1" at="2026-11-01T10:00:00Z" deleted_at="2026-11-02T10:00:00Z" -->

### 2026-11-01 10:00 UTC (deleted)

*This update was deleted.*

<!-- napkid:update:end -->

<!-- napkid:updates:end -->
`
    const { fs, session } = await newWorkspace({ files: { "000007.md": tombstone } })
    const issue = expectOk(await session.getIssue(7))
    const error = expectError(
      await session.applyChange(7, { type: "restore-update", updateId: "u-1", seenHash: updateOf(issue, 0).hash }),
      "VALIDATION_ERROR",
    )
    expect(error.message).toContain("not in the history")
    expect(await readText(fs, "000007.md")).toBe(tombstone)
  })
})

describe("updates in files written by hand (INV-2, spec 6.4, 6.7)", () => {
  it("gives a file without markers its structure with the first update, and keeps its text as the description", async () => {
    const { fs, session } = await newWorkspace({
      files: { "000005.md": "---\nid: 5\ntitle: By hand\nstatus: todo\n---\n\nNotes from another editor.\n" },
    })
    const issue = expectOk(await session.applyChange(5, { type: "add-update", text: "First update." }))

    expect(issue.description.text).toBe("Notes from another editor.")
    expect(issue.updates.map((update) => update.text)).toEqual(["First update."])
    const file = await readText(fs, "000005.md")
    expect(file).toContain(
      "<!-- napkid:description:start -->\n\nNotes from another editor.\n\n<!-- napkid:description:end -->",
    )
    expect(file).toContain("First update.\n\n<!-- napkid:update:end -->\n\n<!-- napkid:updates:end -->\n")
  })

  it("keeps unknown attributes of a marker, text between the blocks, and the other updates exactly", async () => {
    const written = `---
id: 9
title: Hand-made updates
status: todo
---

Text before the description.

<!-- napkid:description:start -->
Tight description.
<!-- napkid:description:end -->

Text between the regions.

<!-- napkid:updates:start -->
<!--   napkid:update:start   id="first" author="someone" at="2026-11-01T10:00:00Z" mood="good"   -->
The first one, without a heading.
<!-- napkid:update:end -->

A note between two updates that napkid does not show.

<!-- napkid:update:start id="second" at="2026-11-02T10:00:00Z" -->

### 2026-11-02 10:00 UTC

The second one.

<!-- napkid:update:end -->
<!-- napkid:updates:end -->

Text after the updates.
`
    const { fs, session, environment } = await newWorkspace({ files: { "000009.md": written } })
    const before = expectOk(await session.getIssue(9))
    expect(before.updates.map((update) => update.text)).toEqual([
      "The first one, without a heading.",
      "The second one.",
    ])
    environment.advance(60_000)

    const issue = expectOk(
      await session.applyChange(9, {
        type: "edit-update",
        updateId: "first",
        text: "The first one, edited.",
        seenHash: updateOf(before, 0).hash,
      }),
    )
    expect(issue.updates.map((update) => update.text)).toEqual(["The first one, edited.", "The second one."])

    const file = await readText(fs, "000009.md")
    // Unknown attributes keep their place and value; the new one follows the known ones.
    expect(file).toContain(
      '<!-- napkid:update:start id="first" author="someone" at="2026-11-01T10:00:00Z" edited_at="2026-11-12T09:01:00Z" mood="good" -->',
    )
    for (const kept of [
      "Text before the description.\n",
      "<!-- napkid:description:start -->\nTight description.\n<!-- napkid:description:end -->",
      "Text between the regions.\n",
      "A note between two updates that napkid does not show.\n",
      '<!-- napkid:update:start id="second" at="2026-11-02T10:00:00Z" -->\n\n### 2026-11-02 10:00 UTC\n\nThe second one.\n\n<!-- napkid:update:end -->\n<!-- napkid:updates:end -->',
      "Text after the updates.\n",
    ]) {
      expect(file, kept).toContain(kept)
    }

    const added = expectOk(await session.applyChange(9, { type: "add-update", text: "A third one." }))
    expect(added.updates.map((update) => update.text)).toEqual([
      "The first one, edited.",
      "The second one.",
      "A third one.",
    ])
    const after = await readText(fs, "000009.md")
    expect(after).toContain("A note between two updates that napkid does not show.\n")
    expect(after).toContain(
      "A third one.\n\n<!-- napkid:update:end -->\n\n<!-- napkid:updates:end -->\n\nText after the updates.\n",
    )
  })

  it("writes CRLF where the file has CRLF", async () => {
    const crlf = "---\r\nid: 3\r\ntitle: Windows\r\nstatus: todo\r\n---\r\n\r\nFrom Notepad.\r\n"
    const { fs, session } = await newWorkspace({ files: { "000003.md": crlf } })
    expectOk(await session.applyChange(3, { type: "add-update", text: "Line one.\nLine two." }))
    const file = await readText(fs, "000003.md")
    expect(file).toContain("Line one.\r\nLine two.\r\n\r\n<!-- napkid:update:end -->\r\n")
    expect(file.replaceAll("\r\n", "")).not.toContain("\n")
  })
})
