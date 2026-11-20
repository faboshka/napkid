import type { IssueSummary } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import {
  expectError,
  expectOk,
  issueText,
  newWorkspace,
  readText,
  snapshot,
  writeExternally,
} from "../test-support/workspace"
import type { WorkspaceEvent, WorkspaceSession } from "./session"
import { openWorkspace } from "./workspace"

const HAND_WRITTEN = (id: number, status = "todo") =>
  `---\nid: ${id}\ntitle: By hand ${id}\nstatus: ${status}\n---\nNotes.\n`

const BODY =
  "\n## Description\n\n<!-- napkid:description:start -->\n\nText.\n\n<!-- napkid:description:end -->\n\n## Updates\n\n<!-- napkid:updates:start -->\n\n<!-- napkid:updates:end -->\n"

/** A complete issue file, as the app writes it. */
function ranked(id: number, rank: string, status = "todo"): string {
  return issueText(id, [], BODY).replace('rank: "V"', `rank: "${rank}"`).replace("status: todo", `status: ${status}`)
}

function column(session: WorkspaceSession, status: string): number[] {
  return session
    .listActive()
    .filter((issue) => issue.status === status)
    .map((issue) => issue.id)
}

function seenOf(session: WorkspaceSession, id: number) {
  const issue = session.listActive().find((entry) => entry.id === id) as IssueSummary
  return { status: issue.status, rank: issue.rank }
}

async function lastRevision(fs: Parameters<typeof snapshot>[0], id: number) {
  const files = await snapshot(fs, `.napkid/history/${String(id).padStart(6, "0")}`)
  const name = Object.keys(files)
    .filter((path) => path.endsWith(".json"))
    .sort()
    .at(-1) as string
  return { ...JSON.parse(files[name] as string), snapshot: files[name.replace(".json", ".md")] }
}

describe("moving and reordering (spec 8.4)", () => {
  const files = {
    "000001.md": ranked(1, "B"),
    "000002.md": ranked(2, "D"),
    "000003.md": ranked(3, "F"),
    "000004.md": ranked(4, "V", "done").replace("---\n", '---\ncompleted_at: "2026-11-01T00:00:00Z"\n'),
  }

  it("INV-6 reorders within a column by changing only the rank, and does not count as an update", async () => {
    const { fs, session, environment } = await newWorkspace({ files })
    environment.advance(60_000)
    const before = await readText(fs, "000003.md")
    const moved = expectOk(
      await session.moveIssue(3, { status: "todo", previousId: 1, nextId: 2, seen: seenOf(session, 3) }),
    )
    expect(moved).toMatchObject({ id: 3, rank: "C", status: "todo", updatedAt: "2026-11-01T00:00:00Z" })
    expect(column(session, "todo")).toEqual([1, 3, 2])
    const after = await readText(fs, "000003.md")
    expect(after).toBe(before.replace('rank: "F"', 'rank: "C"'))
    expect(await lastRevision(fs, 3)).toMatchObject({
      source: "application",
      events: [{ type: "rank_changed", from: "F", to: "C" }],
      snapshot: after,
    })
    expect(await readText(fs, "000001.md")).toBe(ranked(1, "B"))
    expect(await readText(fs, "000002.md")).toBe(ranked(2, "D"))
  })

  it("moves to the ends of a column", async () => {
    const { session } = await newWorkspace({ files })
    expectOk(await session.moveIssue(1, { status: "todo", previousId: 3, nextId: null, seen: seenOf(session, 1) }))
    expect(column(session, "todo")).toEqual([2, 3, 1])
    expectOk(await session.moveIssue(3, { status: "todo", previousId: null, nextId: 2, seen: seenOf(session, 3) }))
    expect(column(session, "todo")).toEqual([3, 2, 1])
  })

  it("moves to another column: status, rank, completion time, and update time change (spec 8.9)", async () => {
    const { fs, session, environment } = await newWorkspace({ files })
    environment.advance(60_000)
    const moved = expectOk(
      await session.moveIssue(2, { status: "done", previousId: 4, nextId: null, seen: seenOf(session, 2) }),
    )
    expect(moved).toMatchObject({
      status: "done",
      rank: "V01",
      completedAt: "2026-11-12T09:01:00Z",
      updatedAt: "2026-11-12T09:01:00Z",
    })
    expect(column(session, "done")).toEqual([4, 2])
    expect(column(session, "todo")).toEqual([1, 3])
    expect(await lastRevision(fs, 2)).toMatchObject({
      events: [{ type: "field_changed", field: "status", from: "todo", to: "done" }],
    })
    const back = expectOk(
      await session.moveIssue(2, { status: "backlog", previousId: null, nextId: null, seen: seenOf(session, 2) }),
    )
    expect(back).toMatchObject({ status: "backlog", rank: "V", completedAt: null })
    expect(await readText(fs, "000002.md")).not.toContain("completed_at")
  })

  it("writes nothing when a card is dropped where it already is", async () => {
    const { fs, session } = await newWorkspace({ files })
    const before = await snapshot(fs)
    for (const [id, previousId, nextId] of [
      [1, null, 2],
      [2, 1, 3],
      [3, 2, null],
    ] as const) {
      expectOk(await session.moveIssue(id, { status: "todo", previousId, nextId, seen: seenOf(session, id) }))
    }
    expectOk(await session.moveIssue(4, { status: "done", previousId: null, nextId: null, seen: seenOf(session, 4) }))
    expect(await snapshot(fs)).toEqual(before)
  })

  it("INV-1 refuses a move based on a place that has changed, or on a neighbor that is gone", async () => {
    const { fs, session } = await newWorkspace({ files })
    const before = await snapshot(fs)
    const stale = expectError(
      await session.moveIssue(3, { status: "todo", previousId: 1, nextId: 2, seen: { status: "todo", rank: "A" } }),
      "ISSUE_CONFLICT",
    )
    expect(stale.details).toMatchObject({ current: { id: 3, rank: "F" } })
    expectError(
      await session.moveIssue(3, { status: "todo", previousId: 1, nextId: 2, seen: { status: "done", rank: "F" } }),
      "ISSUE_CONFLICT",
    )
    expectError(
      await session.moveIssue(3, { status: "todo", previousId: 99, nextId: 2, seen: seenOf(session, 3) }),
      "ISSUE_CONFLICT",
    )
    expectError(
      await session.moveIssue(3, { status: "todo", previousId: 4, nextId: null, seen: seenOf(session, 3) }),
      "ISSUE_CONFLICT",
    )
    expectError(
      await session.moveIssue(3, { status: "todo", previousId: 2, nextId: 1, seen: seenOf(session, 3) }),
      "ISSUE_CONFLICT",
    )
    expectError(
      await session.moveIssue(3, { status: "nowhere", previousId: null, nextId: null, seen: seenOf(session, 3) }),
      "VALIDATION_ERROR",
    )
    expectError(await session.moveIssue(3, { status: "todo" } as never), "VALIDATION_ERROR")
    expectError(
      await session.moveIssue(77, {
        status: "todo",
        previousId: null,
        nextId: null,
        seen: { status: "todo", rank: null },
      }),
      "ISSUE_NOT_FOUND",
    )
    expect(await snapshot(fs)).toEqual(before)
  })

  it("rebalances the column in one transaction when no rank fits, keeping the visible order", async () => {
    const { fs, session, environment } = await newWorkspace({
      files: {
        "000001.md": ranked(1, "B"),
        "000002.md": ranked(2, "B"),
        "000003.md": ranked(3, "F"),
        "000005.md": HAND_WRITTEN(5),
      },
    })
    expect(column(session, "todo")).toEqual([5, 1, 2, 3])
    environment.advance(3_600_000)
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))

    expectOk(await session.moveIssue(3, { status: "todo", previousId: 1, nextId: 2, seen: seenOf(session, 3) }))
    expect(column(session, "todo")).toEqual([5, 1, 3, 2])
    const ranks = session.listActive().map((issue) => issue.rank)
    expect(new Set(ranks).size).toBe(4)
    expect(ranks.every((rank) => rank !== null)).toBe(true)
    expect(session.listActive().flatMap((issue) => issue.warnings)).toEqual([])
    expect(events.map((event) => `${event.type}:${"id" in event ? event.id : ""}`).sort()).toEqual([
      "issue-changed:1",
      "issue-changed:2",
      "issue-changed:3",
      "issue-changed:5",
    ])
    for (const id of [1, 2, 5]) {
      expect((await lastRevision(fs, id)).events).toMatchObject([{ type: "rank_changed" }])
    }
    // The hand-written file is completed by its first change, with the times it already stood for.
    const completed = await readText(fs, "000005.md")
    expect(completed).toContain('created_at: "2026-11-12T09:00:00Z"\nupdated_at: "2026-11-12T09:00:00Z"\n')
    expect(completed).toContain("<!-- napkid:description:start -->\n\nNotes.\n")
    expect(await snapshot(fs, ".napkid/recovery")).toEqual({})
    await session.close()
    const reopened = expectOk(await openWorkspace(fs, environment))
    expect(column(reopened, "todo")).toEqual([5, 1, 3, 2])
  })

  it("puts a new issue and a status change at the very top, above issues without a rank", async () => {
    const { session } = await newWorkspace({
      files: { "000001.md": ranked(1, "0"), "000005.md": HAND_WRITTEN(5), "000006.md": ranked(6, "V", "backlog") },
    })
    const created = expectOk(await session.createIssue({ title: "New", status: "todo" }))
    expect(column(session, "todo")).toEqual([created.id, 5, 1])
    expectOk(await session.applyChange(6, { type: "set-status", value: "todo", seen: "backlog" }))
    expect(column(session, "todo")).toEqual([6, created.id, 5, 1])
    expect(session.listActive().flatMap((issue) => issue.warnings)).toEqual([])
  })

  it("leaves the workspace unchanged when one of the files to rebalance cannot be managed", async () => {
    const { fs, session } = await newWorkspace({
      files: { "000001.md": ranked(1, "B"), "000002.md": ranked(2, "B"), "000003.md": ranked(3, "F") },
    })
    await writeExternally(fs, "000002.md", "broken in the meantime")
    const before = await snapshot(fs)
    expectError(
      await session.moveIssue(3, { status: "todo", previousId: 1, nextId: 2, seen: seenOf(session, 3) }),
      "ISSUE_READ_ONLY",
    )
    expect(await snapshot(fs)).toEqual(before)
    expect(session.problems().map((entry) => entry.path)).toEqual(["000002.md"])
  })
})

describe("choosing a status for a file with an unknown one (spec 6.8, scenario R)", () => {
  it("scenario R at core level: the file leaves the board, is listed as a Problem, and returns once a status is chosen", async () => {
    const { fs, session, environment } = await newWorkspace({
      files: { "000001.md": issueText(1), "000002.md": ranked(2, "W") },
    })
    await writeExternally(fs, "000001.md", issueText(1).replace("status: todo", "status: blocked"))
    expectOk(await session.refresh())
    expect(column(session, "todo")).toEqual([2])
    expect(session.problems()).toMatchObject([{ path: "000001.md", code: "status-unknown", id: 1 }])
    expectError(await session.applyChange(1, { type: "set-title", value: "x", seen: "Issue 1" }), "ISSUE_READ_ONLY")
    expect(session.problems()).toHaveLength(1)

    environment.advance(60_000)
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))
    const fixed = expectOk(await session.chooseStatus(1, "in-review"))
    expect(fixed).toMatchObject({ id: 1, status: "in-review", rank: "V", updatedAt: "2026-11-12T09:01:00Z" })
    expect(session.problems()).toEqual([])
    expect(column(session, "in-review")).toEqual([1])
    expect(events.map((event) => event.type).sort()).toEqual(["issue-added", "problems-changed"])
    expect(await readText(fs, "000001.md")).toContain("status: in-review\n")
    expect(await lastRevision(fs, 1)).toMatchObject({
      events: [{ type: "field_changed", field: "status", from: "blocked", to: "in-review" }],
    })
  })

  it("keeps the file a Problem when choosing fails, and refuses files with other faults", async () => {
    const { fs, session } = await newWorkspace({
      files: { "000001.md": issueText(1).replace("status: todo", "status: blocked"), "000002.md": "not an issue" },
    })
    const before = await snapshot(fs)
    expectError(await session.chooseStatus(1, "nowhere"), "VALIDATION_ERROR")
    expect(session.problems().map((entry) => entry.code)).toEqual(["status-unknown", "frontmatter-missing"])
    expectError(await session.chooseStatus(2, "todo"), "ISSUE_READ_ONLY")
    expectError(await session.chooseStatus(9, "todo"), "ISSUE_NOT_FOUND")
    expect(await snapshot(fs)).toEqual(before)
    const done = expectOk(await session.chooseStatus(1, "done"))
    expect(done.completedAt).toBe("2026-11-12T09:00:00Z")
  })
})

describe("reconciliation (spec 11.3 to 11.5)", () => {
  it("INV-3 notices files that appeared, changed, broke, were repaired, or vanished, and writes nothing", async () => {
    const { fs, session } = await newWorkspace({ files: { "000001.md": issueText(1), "000002.md": ranked(2, "W") } })
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))
    const types = () => events.splice(0).map((event) => `${event.type}${"id" in event ? `:${event.id}` : ""}`)

    /** A refresh, with the check that it changed no file. */
    const refresh = async () => {
      const before = await snapshot(fs)
      expectOk(await session.refresh())
      expect(await snapshot(fs)).toEqual(before)
    }

    await writeExternally(fs, "000007.md", HAND_WRITTEN(7))
    await writeExternally(fs, "000001.md", issueText(1).replace("Issue 1", "Renamed outside"))
    await writeExternally(fs, "notes.md", "not an issue")
    await refresh()
    expect(types()).toEqual(["issue-changed:1", "issue-added:7"])
    expect(session.listActive().map((issue) => issue.title)).toEqual(["By hand 7", "Renamed outside", "Issue 2"])

    await writeExternally(fs, "000002.md", "broken")
    await fs.remove("000007.md")
    await refresh()
    expect(types()).toEqual(["issue-removed:2", "issue-removed:7", "problems-changed"])
    expect(session.problems()).toMatchObject([{ path: "000002.md", code: "frontmatter-missing" }])

    await writeExternally(fs, "000002.md", ranked(2, "W"))
    await refresh()
    expect(types()).toEqual(["issue-added:2", "problems-changed"])
    expect(session.problems()).toEqual([])

    await refresh()
    expect(types()).toEqual([])
    // The ID of a file that came and went is not handed out again (INV-8).
    expect(expectOk(await session.createIssue({ title: "After" })).id).toBe(8)
  })

  it("ignores the app's own writes (spec 11.4)", async () => {
    const { session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    expectOk(await session.createIssue({ title: "Mine" }))
    expectOk(await session.applyChange(1, { type: "set-title", value: "Changed here", seen: "Issue 1" }))
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))
    expectOk(await session.refresh())
    expectOk(await session.refresh())
    expect(events).toEqual([])
  })

  it("does not read files again whose size and time are unchanged, unless the time is too fresh to trust", async () => {
    const { fs, environment, session } = await newWorkspace({
      files: { "000001.md": issueText(1), "000002.md": ranked(2, "W") },
    })
    await session.close()
    const counting = createFaultFileSystem(fs)
    const opened = expectOk(await openWorkspace(counting, environment))
    const reads = () =>
      counting.log.filter((event) => event.operation === "readFile" && event.path.endsWith(".md")).length

    // Right after the files were written their times prove nothing: a second write could share them.
    let before = reads()
    expectOk(await opened.refresh())
    expect(reads() - before).toBe(2)

    environment.advance(10_000)
    expectOk(await opened.refresh())
    before = reads()
    expectOk(await opened.refresh())
    expect(reads() - before).toBe(0)

    // Same size, same time, other content: found while the time is fresh.
    const events: WorkspaceEvent[] = []
    opened.on((event) => events.push(event))
    await writeExternally(fs, "000001.md", issueText(1).replace("Issue 1", "Issue X"))
    expectOk(await opened.refresh())
    expect(events).toMatchObject([{ type: "issue-changed", id: 1 }])
  })

  it("looks at the root shortly after the watcher reports a change to an issue file, and only then", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))

    await writeExternally(fs, "notes.txt", "unrelated")
    await fs.makeDir("attachments/000001")
    await environment.elapse()
    expect(events).toEqual([])

    await writeExternally(fs, "000002.md", ranked(2, "W"))
    await writeExternally(fs, "000001.md", issueText(1).replace("Issue 1", "Edited"))
    expect(events).toEqual([])
    await environment.elapse()
    expect(events.map((event) => event.type)).toEqual(["issue-changed", "issue-added"])
    expect(session.listActive().map((issue) => issue.title)).toEqual(["Edited", "Issue 2"])

    // The app's own write is reported by the watcher too, and found to be known.
    events.length = 0
    expectOk(await session.applyChange(2, { type: "set-title", value: "Mine", seen: "Issue 2" }))
    await environment.elapse()
    expect(events.map((event) => event.type)).toEqual(["issue-changed"])

    await session.close()
    await writeExternally(fs, "000003.md", ranked(3, "X"))
    await environment.elapse()
    expect(session.listActive()).toHaveLength(2)
  })
})
