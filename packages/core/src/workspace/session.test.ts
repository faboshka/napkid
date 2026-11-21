import type { IssueChange, IssueDetail } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { parseIssueFile } from "../issues/issue-file"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import { contentHash } from "../persistence/hash"
import { bytes } from "../test-support/bytes"
import {
  expectError,
  expectOk,
  issueText,
  newWorkspace,
  readText,
  snapshot,
  testEnvironment,
  writeExternally,
} from "../test-support/workspace"
import type { WorkspaceEvent } from "./session"
import { openWorkspace } from "./workspace"

const HISTORY = ".napkid/history"

async function revisions(fs: Parameters<typeof snapshot>[0], id: string) {
  const files = await snapshot(fs, `${HISTORY}/${id}`).catch(() => ({}) as Record<string, string>)
  return Object.entries(files)
    .filter(([path]) => path.endsWith(".json"))
    .map(([path, content]) => ({ ...JSON.parse(content), snapshot: files[path.replace(".json", ".md")] }))
}

const HAND_WRITTEN =
  "---\nid: 5\ntitle: By hand\nstatus: todo\n# my own comment\nticket: EXP-17\n---\n\nNotes from another editor.\n"

describe("creating issues (spec 8.2)", () => {
  it("writes the issue file, revision 1, and the next ID in one go", async () => {
    const { fs, session } = await newWorkspace()
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))
    const issue = expectOk(
      await session.createIssue({
        title: "  Implement export  ",
        priority: "high",
        dueDate: "2026-12-01",
        tags: ["backend", " export ", "backend"],
        description: "\nImplement Markdown workspace export.\n",
      }),
    )
    const file = await readText(fs, "000001.md")
    expect(file).toBe(`---
id: 1
title: "Implement export"
status: backlog
rank: "V"
priority: high
due_date: "2026-12-01"
tags:
  - backend
  - export
created_at: "2026-11-12T09:00:00Z"
updated_at: "2026-11-12T09:00:00Z"
---

## Description

<!-- napkid:description:start -->

Implement Markdown workspace export.

<!-- napkid:description:end -->

## Updates

<!-- napkid:updates:start -->

<!-- napkid:updates:end -->
`)
    expect(issue).toEqual({
      id: 1,
      title: "Implement export",
      status: "backlog",
      rank: "V",
      priority: "high",
      dueDate: "2026-12-01",
      tags: ["backend", "export"],
      createdAt: "2026-11-12T09:00:00Z",
      updatedAt: "2026-11-12T09:00:00Z",
      completedAt: null,
      warnings: [],
      version: contentHash(file),
      description: {
        text: "Implement Markdown workspace export.",
        hash: contentHash("Implement Markdown workspace export."),
      },
      updates: [],
      archivedAt: null,
      unarchivedAt: null,
      trashedAt: null,
      restoredAt: null,
    } satisfies IssueDetail)
    expect(await revisions(fs, "000001")).toEqual([
      {
        meta_version: 1,
        revision: 1,
        timestamp: "2026-11-12T09:00:00Z",
        source: "application",
        events: [{ type: "issue_created" }],
        content_hash: contentHash(file),
        snapshot: file,
      },
    ])
    expect(JSON.parse(await readText(fs, ".napkid/state.json")).next_id).toBe(2)
    expect(session.listActive()).toEqual(
      [issue].map(
        ({
          description: _d,
          updates: _u,
          archivedAt: _a,
          unarchivedAt: _ua,
          trashedAt: _t,
          restoredAt: _r,
          ...summary
        }) => summary,
      ),
    )
    expect(events).toEqual([{ type: "issue-added", id: 1, version: issue.version }])
    expect(await snapshot(fs, ".napkid/recovery")).toEqual({})
  })

  it("puts a new issue at the top of its column, and a completed one gets its completion time", async () => {
    const { session } = await newWorkspace()
    const first = expectOk(await session.createIssue({ title: "First", status: "todo" }))
    const second = expectOk(await session.createIssue({ title: "Second", status: "todo" }))
    const done = expectOk(await session.createIssue({ title: "Already done", status: "done" }))
    expect([first.rank, second.rank, done.rank]).toEqual(["V", "Uzz", "V"])
    expect(done.completedAt).toBe("2026-11-12T09:00:00Z")
    expect(session.listActive().map((issue) => issue.title)).toEqual(["Second", "First", "Already done"])
  })

  it("INV-8 never hands out an ID twice, whatever else is in the workspace", async () => {
    const { fs, environment, session } = await newWorkspace({
      files: { "000004.md": issueText(4), ".napkid/trash/000009.md": "x", ".napkid/history/000012/000001.md": "x" },
    })
    expect(expectOk(await session.createIssue({ title: "a" })).id).toBe(13)
    await writeExternally(fs, "000014.md", issueText(14))
    await writeExternally(fs, "000015.md", "anything")
    expect(expectOk(await session.createIssue({ title: "b" })).id).toBe(16)
    await fs.remove("000016.md")
    expect(expectOk(await session.createIssue({ title: "c" })).id).toBe(17)
    await session.close()
    const reopened = expectOk(await openWorkspace(fs, environment))
    expect(expectOk(await reopened.createIssue({ title: "d" })).id).toBe(18)
  })

  it("runs operations one at a time, in the order they were asked for", async () => {
    const { fs, session } = await newWorkspace()
    const results = await Promise.all(["a", "b", "c", "d", "e"].map((title) => session.createIssue({ title })))
    expect(results.map((result) => expectOk(result).id)).toEqual([1, 2, 3, 4, 5])
    expect(JSON.parse(await readText(fs, ".napkid/state.json")).next_id).toBe(6)
    expect(new Set(session.listActive().map((issue) => issue.rank)).size).toBe(5)
  })

  it("validates the title, the status, and what the configuration requires or switches off", async () => {
    const strict = await newWorkspace({
      config: (yaml) =>
        yaml
          .replace("priority:\n    mode: optional", "priority:\n    mode: required")
          .replace("tags:\n    mode: optional", "tags:\n    mode: off"),
    })
    const { session, fs } = strict
    const before = await snapshot(fs)
    for (const input of [
      { title: "" },
      { title: "x".repeat(201) },
      { title: "two\nlines" },
      { title: "x", status: "nowhere" },
      { title: "x" },
      { title: "x", priority: null },
      { title: "x", priority: "critical" },
      { title: "x", priority: "high", tags: ["a"] },
      { title: "x", priority: "high", dueDate: "2026-02-30" },
      { title: "x", priority: "high", tags: ["a,b"] },
    ]) {
      expectError(await session.createIssue(input), "VALIDATION_ERROR")
    }
    expectError(
      await session.createIssue({ title: "x", priority: "high", description: "```\nopen" }),
      "INVALID_MARKDOWN",
    )
    expect(await snapshot(fs)).toEqual(before)
    expect(expectOk(await session.createIssue({ title: "x", priority: "high" })).id).toBe(1)
  })

  it("uses the default priority of the configuration", async () => {
    const { session } = await newWorkspace({ config: (yaml) => yaml.replace("default: null", "default: medium") })
    expect(expectOk(await session.createIssue({ title: "x" })).priority).toBe("medium")
    expect(expectOk(await session.createIssue({ title: "y", priority: null })).priority).toBeNull()
  })
})

describe("changing issues (spec 8.1)", () => {
  async function withIssue() {
    const workspace = await newWorkspace()
    const issue = expectOk(
      await workspace.session.createIssue({ title: "Old", priority: "low", tags: ["a"], description: "Text." }),
    )
    workspace.environment.advance(60_000)
    return { ...workspace, issue }
  }

  it("INV-6 INV-7 applies each kind of change in place and appends a revision that equals the file", async () => {
    const { fs, session, environment, issue } = await withIssue()
    const changes: [IssueChange, object][] = [
      [
        { type: "set-title", value: "New", seen: "Old" },
        { type: "field_changed", field: "title", from: "Old", to: "New" },
      ],
      [
        { type: "set-priority", value: "high", seen: "low" },
        { type: "field_changed", field: "priority", from: "low", to: "high" },
      ],
      [
        { type: "set-priority", value: null, seen: "high" },
        { type: "field_changed", field: "priority", from: "high", to: null },
      ],
      [
        { type: "set-due-date", value: "2026-12-01", seen: null },
        { type: "field_changed", field: "due_date", from: null, to: "2026-12-01" },
      ],
      [
        { type: "set-tags", value: ["a", "b"], seen: ["a"] },
        { type: "field_changed", field: "tags", from: ["a"], to: ["a", "b"] },
      ],
      [
        { type: "set-description", text: "Better text.", baseHash: issue.description.hash },
        { type: "description_changed" },
      ],
    ]
    let expectedRevisions = 1
    for (const [change, event] of changes) {
      environment.advance(1000)
      const history = await revisions(fs, "000001")
      const result = expectOk(await session.applyChange(1, change))
      expectedRevisions += 1
      const file = await readText(fs, "000001.md")
      const after = await revisions(fs, "000001")
      expect(after).toHaveLength(expectedRevisions)
      expect(after.slice(0, -1)).toEqual(history)
      expect(after.at(-1)).toMatchObject({
        revision: expectedRevisions,
        source: "application",
        events: [event],
        snapshot: file,
        content_hash: contentHash(file),
        timestamp: result.updatedAt,
      })
      expect(result.version).toBe(contentHash(file))
      expect(session.listActive()[0]?.version).toBe(result.version)
    }
    expect(await readText(fs, "000001.md")).toContain(
      'title: "New"\nstatus: backlog\nrank: "V"\ndue_date: "2026-12-01"\ntags:\n  - a\n  - b\ncreated_at: "2026-11-12T09:00:00Z"\nupdated_at: "2026-11-12T09:01:06Z"\n---\n',
    )
    expect(await readText(fs, "000001.md")).toContain("\n\nBetter text.\n\n")
  })

  it("moves an issue to another status: top of the column, completion time set and removed (spec 8.9)", async () => {
    const { fs, session, environment } = await withIssue()
    expectOk(await session.createIssue({ title: "Already there", status: "done" }))
    environment.advance(5000)
    const done = expectOk(await session.applyChange(1, { type: "set-status", value: "done", seen: "backlog" }))
    expect(done).toMatchObject({
      status: "done",
      rank: "Uzz",
      completedAt: "2026-11-12T09:01:05Z",
      updatedAt: "2026-11-12T09:01:05Z",
      warnings: [],
    })
    expect(session.listActive().map((issue) => issue.id)).toEqual([1, 2])

    environment.advance(5000)
    const moved = expectOk(await session.applyChange(1, { type: "set-status", value: "done", seen: "done" }))
    expect(moved.updatedAt).toBe(done.updatedAt)

    const back = expectOk(await session.applyChange(1, { type: "set-status", value: "todo", seen: "done" }))
    expect(back).toMatchObject({ status: "todo", completedAt: null, rank: "V" })
    expect(await readText(fs, "000001.md")).not.toContain("completed_at")
    expect((await revisions(fs, "000001")).at(-1)?.events).toEqual([
      { type: "field_changed", field: "status", from: "done", to: "todo" },
    ])
    expectError(
      await session.applyChange(1, { type: "set-status", value: "nowhere", seen: "todo" }),
      "VALIDATION_ERROR",
    )
  })

  it("a change that changes nothing writes nothing: no revision, no new update time", async () => {
    const { fs, session, issue } = await withIssue()
    const before = await snapshot(fs)
    const unchanged: IssueChange[] = [
      { type: "set-title", value: " Old ", seen: "something else entirely" },
      { type: "set-priority", value: "low", seen: null },
      { type: "set-tags", value: ["a", "a"], seen: [] },
      { type: "set-due-date", value: null, seen: "2026-01-01" },
      { type: "set-description", text: "\nText.\n\n", baseHash: contentHash("stale") },
    ]
    for (const change of unchanged) {
      expect(expectOk(await session.applyChange(1, change))).toEqual(issue)
    }
    expect(await snapshot(fs)).toEqual(before)
  })

  it("INV-1 refuses a change based on a value that is no longer there, and returns what is there now", async () => {
    const { fs, session, issue } = await withIssue()
    const before = await snapshot(fs)
    const field = expectError(
      await session.applyChange(1, { type: "set-priority", value: "high", seen: "medium" }),
      "ISSUE_CONFLICT",
    )
    expect(field.message).toBe('The field "priority" of issue 1 was changed in the meantime. Nothing was saved.')
    expect(field.details).toEqual({ current: issue })
    const description = expectError(
      await session.applyChange(1, { type: "set-description", text: "Mine.", baseHash: contentHash("What I saw.") }),
      "ISSUE_CONFLICT",
    )
    expect(description.details).toEqual({ current: issue })
    expectError(await session.applyChange(1, { type: "set-tags", value: ["b"], seen: [] }), "ISSUE_CONFLICT")
    expect(await snapshot(fs)).toEqual(before)
  })

  it("scenario A: an external edit of the description and a priority change in the app both survive", async () => {
    const { fs, session, environment } = await withIssue()
    const edited = (await readText(fs, "000001.md")).replace(
      "Text.",
      "Rewritten in another editor.\n\nWith a second paragraph.",
    )
    environment.advance(30_000)
    await writeExternally(fs, "000001.md", edited)
    environment.advance(30_000)

    const result = expectOk(await session.applyChange(1, { type: "set-priority", value: "urgent", seen: "low" }))
    expect(result.description.text).toBe("Rewritten in another editor.\n\nWith a second paragraph.")
    expect(result.priority).toBe("urgent")
    const file = await readText(fs, "000001.md")
    expect(file).toBe(
      edited
        .replace("priority: low", "priority: urgent")
        .replace('updated_at: "2026-11-12T09:00:00Z"', 'updated_at: "2026-11-12T09:02:00Z"'),
    )
    // Spec 9.3: the external edit is recorded before the app writes.
    expect(await revisions(fs, "000001")).toMatchObject([
      { revision: 1, source: "application" },
      {
        revision: 2,
        source: "external",
        events: [{ type: "external_change" }],
        snapshot: edited,
        timestamp: "2026-11-12T09:01:30Z",
      },
      { revision: 3, source: "application", snapshot: file },
    ])
  })

  it("scenario B: a description changed on both sides is a conflict, and nothing is overwritten", async () => {
    const { fs, session, issue } = await withIssue()
    const edited = (await readText(fs, "000001.md")).replace("Text.", "Their version.")
    await writeExternally(fs, "000001.md", edited)
    const error = expectError(
      await session.applyChange(1, { type: "set-description", text: "My version.", baseHash: issue.description.hash }),
      "ISSUE_CONFLICT",
    )
    expect((error.details as { current: IssueDetail }).current.description.text).toBe("Their version.")
    expect(await readText(fs, "000001.md")).toBe(edited)
    expect(await revisions(fs, "000001")).toHaveLength(1)
    const theirs = (error.details as { current: IssueDetail }).current.description.hash
    expectOk(await session.applyChange(1, { type: "set-description", text: "Merged by hand.", baseHash: theirs }))
    expect((await revisions(fs, "000001")).map((revision) => revision.source)).toEqual([
      "application",
      "external",
      "application",
    ])
  })

  it("INV-1 notices a file that changes between reading it and committing the change", async () => {
    const { fs, environment, session } = await withIssue()
    await session.close()
    let interfered = false
    const racing = createFaultFileSystem(fs, {
      intercept: async (event) => {
        if (event.operation === "createExclusive" && event.path.includes("/transactions/") && !interfered) {
          interfered = true
          await writeExternally(
            fs,
            "000001.md",
            (await readText(fs, "000001.md")).replace("Text.", "Changed in the gap."),
          )
        }
      },
    })
    const raced = expectOk(await openWorkspace(racing, environment))
    const error = expectError(
      await raced.applyChange(1, { type: "set-title", value: "New", seen: "Old" }),
      "ISSUE_CONFLICT",
    )
    expect((error.details as { current: IssueDetail }).current.description.text).toBe("Changed in the gap.")
    expect(await readText(fs, "000001.md")).toContain('title: "Old"')
    expect(await snapshot(fs, ".napkid/recovery")).toEqual({})
    expect(await revisions(fs, "000001")).toHaveLength(1)
  })

  it("scenario Q: a description with a marker line is refused with the file unchanged, and accepted inside a fence", async () => {
    const { fs, session, issue } = await withIssue()
    const before = await snapshot(fs)
    const marker = "<!-- napkid:updates:end -->"
    const refused = expectError(
      await session.applyChange(1, {
        type: "set-description",
        text: `See:\n${marker}`,
        baseHash: issue.description.hash,
      }),
      "INVALID_MARKDOWN",
    )
    expect(refused.message).toContain("Line 2 is a napkid marker")
    expect(await snapshot(fs)).toEqual(before)
    const fenced = `See:\n\n~~~\n${marker}\n~~~`
    const accepted = expectOk(
      await session.applyChange(1, { type: "set-description", text: fenced, baseHash: issue.description.hash }),
    )
    expect(accepted.description.text).toBe(fenced)
    expect(expectOk(await session.getIssue(1)).description.text).toBe(fenced)
    const reparsed = parseIssueFile(bytes(await readText(fs, "000001.md")))
    expect(reparsed.ok && reparsed.document.body.description.text).toBe(fenced)
  })

  it("refuses values the configuration does not allow, and changes that are not well-formed", async () => {
    const { fs, session } = await newWorkspace({
      config: (yaml) =>
        yaml
          .replace("due_date:\n    mode: optional", "due_date:\n    mode: required")
          .replace("tags:\n    mode: optional", "tags:\n    mode: off"),
      files: { "000001.md": issueText(1, ['due_date: "2026-12-01"', "priority: low"]) },
    })
    const before = await snapshot(fs)
    for (const change of [
      { type: "set-due-date", value: null, seen: "2026-12-01" },
      { type: "set-tags", value: ["a"], seen: [] },
      { type: "set-priority", value: "critical", seen: "low" },
      { type: "set-title", value: "", seen: "Issue 1" },
      { type: "set-due-date", value: "tomorrow", seen: "2026-12-01" },
      { type: "set-nothing", value: 1 },
    ]) {
      expectError(await session.applyChange(1, change as never), "VALIDATION_ERROR")
    }
    expect(await snapshot(fs)).toEqual(before)
    expectError(await session.applyChange(77, { type: "set-title", value: "x", seen: "y" }), "ISSUE_NOT_FOUND")
  })
})

describe("hand-written and changing files", () => {
  it("scenario N at core level: the first change completes a hand-written file and keeps everything in it", async () => {
    const { fs, session, environment } = await newWorkspace({ files: { "000005.md": HAND_WRITTEN } })
    const [listed] = session.listActive()
    expect(listed).toMatchObject({ id: 5, rank: null, createdAt: "2026-11-12T09:00:00Z" })
    expect(listed?.warnings.map((warning) => warning.code)).toEqual(["rank-missing"])
    environment.advance(3_600_000)

    const result = expectOk(await session.applyChange(5, { type: "set-priority", value: "high", seen: null }))
    expect(result.warnings).toEqual([])
    expect(await readText(fs, "000005.md")).toBe(`---
id: 5
title: By hand
status: todo
rank: "V"
priority: high
created_at: "2026-11-12T09:00:00Z"
updated_at: "2026-11-12T10:00:00Z"
# my own comment
ticket: EXP-17
---

## Description

<!-- napkid:description:start -->

Notes from another editor.

<!-- napkid:description:end -->

## Updates

<!-- napkid:updates:start -->

<!-- napkid:updates:end -->
`)
    expect(await revisions(fs, "000005")).toMatchObject([
      {
        revision: 1,
        source: "external",
        events: [{ type: "issue_created" }],
        snapshot: HAND_WRITTEN,
        timestamp: "2026-11-12T09:00:00Z",
      },
      {
        revision: 2,
        source: "application",
        events: [{ type: "field_changed", field: "priority", from: null, to: "high" }],
      },
    ])
  })

  it("picks up a file that appeared, changed, broke, or vanished when it is next read", async () => {
    const { fs, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))

    await writeExternally(fs, "000002.md", issueText(2).replace('rank: "V"', 'rank: "W"'))
    expect(expectOk(await session.getIssue(2)).title).toBe("Issue 2")
    await writeExternally(fs, "000001.md", issueText(1).replace("Issue 1", "Renamed outside"))
    expect(expectOk(await session.getIssue(1)).title).toBe("Renamed outside")
    expect(session.listActive().map((issue) => issue.title)).toEqual(["Renamed outside", "Issue 2"])

    await writeExternally(fs, "000001.md", "no longer an issue")
    const broken = expectError(
      await session.applyChange(1, { type: "set-title", value: "x", seen: "Renamed outside" }),
      "ISSUE_READ_ONLY",
    )
    expect(broken.details).toMatchObject({ path: "000001.md", code: "frontmatter-missing" })
    expect(session.problems()).toHaveLength(1)
    expect(session.listActive().map((issue) => issue.id)).toEqual([2])

    await writeExternally(fs, "000001.md", issueText(1))
    expectOk(await session.getIssue(1))
    expect(session.problems()).toEqual([])

    await fs.remove("000002.md")
    expectError(await session.getIssue(2), "ISSUE_NOT_FOUND")
    expect(session.listActive().map((issue) => issue.id)).toEqual([1])
    expect(events.map((event) => event.type)).toEqual([
      "issue-added",
      "issue-changed",
      "issue-removed",
      "problems-changed",
      "problems-changed",
      "issue-added",
      "issue-removed",
    ])
  })

  it("INV-1 never edits an issue whose ID a second file claims, and keeps reporting both", async () => {
    const { fs, session } = await newWorkspace({
      files: {
        "000008.md": issueText(8),
        "0000008.md": issueText(8),
        "000009.md": issueText(9),
        ".napkid/trash/000009.md": "x",
      },
    })
    const before = await snapshot(fs)
    const listed = session.problems().map((entry) => `${entry.path}: ${entry.code}`)
    expect(listed).toEqual([
      "0000008.md: duplicate-id",
      "0000008.md: name-not-canonical",
      "000008.md: duplicate-id",
      "000009.md: duplicate-id",
    ])
    expect(session.listActive()).toEqual([])
    for (const id of [8, 9]) {
      expectError(await session.getIssue(id), "ISSUE_READ_ONLY")
      const error = expectError(
        await session.applyChange(id, { type: "set-title", value: "x", seen: `Issue ${id}` }),
        "ISSUE_READ_ONLY",
      )
      expect(error.details).toMatchObject({ code: "duplicate-id" })
    }
    expect(session.problems().map((entry) => `${entry.path}: ${entry.code}`)).toEqual(listed)
    expect(await snapshot(fs)).toEqual(before)

    // Once the second file is gone, the issue is an ordinary one again. The entries of the removed file
    // stay until the root is read again, which happens at the next opening (and with Phase 2, on change).
    await fs.remove("0000008.md")
    expect(expectOk(await session.getIssue(8)).title).toBe("Issue 8")
    expect(session.problems().some((entry) => entry.path === "000008.md")).toBe(false)
    await session.close()
    const reopened = expectOk(await openWorkspace(fs, testEnvironment({ idSeed: 700 })))
    expect(reopened.problems().map((entry) => entry.path)).toEqual(["000009.md"])
    expect(reopened.listActive().map((issue) => issue.id)).toEqual([8])
  })

  it("keeps a stored value the app cannot read until that field is changed (spec 6.8)", async () => {
    const source = issueText(1, ["priority: [not, a, priority]", 'due_date: "soon"'])
    const { fs, session } = await newWorkspace({ files: { "000001.md": source } })
    const [listed] = session.listActive()
    expect(listed?.warnings.map((warning) => warning.code)).toEqual(["priority-invalid", "due-date-invalid"])
    expectOk(await session.applyChange(1, { type: "set-title", value: "New", seen: "Issue 1" }))
    expect(await readText(fs, "000001.md")).toContain('priority: [not, a, priority]\ndue_date: "soon"\n')
    const fixed = expectOk(await session.applyChange(1, { type: "set-due-date", value: "2026-12-01", seen: null }))
    expect(fixed.warnings.map((warning) => warning.code)).toEqual(["priority-invalid"])
  })
})

describe("failures (spec 10.4, 10.6, 10.8)", () => {
  it.each(["disk-full", "permission-denied"] as const)(
    "INV-4 reports %s before the commit point and changes nothing",
    async (reason) => {
      const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
      await session.close()
      const failing = createFaultFileSystem(fs, {
        failures: [{ operation: "createExclusive", path: /transactions/, reason }],
      })
      const opened = expectOk(await openWorkspace(failing, environment))
      const before = await snapshot(fs)
      expectError(await opened.createIssue({ title: "x" }), reason === "disk-full" ? "DISK_FULL" : "PERMISSION_DENIED")
      expectError(
        await opened.applyChange(1, { type: "set-title", value: "x", seen: "Issue 1" }),
        reason === "disk-full" ? "DISK_FULL" : "PERMISSION_DENIED",
      )
      expect(await snapshot(fs)).toEqual(before)
      expect(opened.listActive().map((issue) => issue.title)).toEqual(["Issue 1"])
    },
  )

  it("keeps a committed change pending while a file is busy, makes later writes wait, and finishes on retry", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    await session.close()
    const busy = createFaultFileSystem(fs, {
      failures: [{ operation: "rename", path: "000001.md", reason: "busy", times: 2 }],
    })
    const opened = expectOk(await openWorkspace(busy, environment))
    const events: WorkspaceEvent[] = []
    opened.on((event) => events.push(event))

    const error = expectError(
      await opened.applyChange(1, { type: "set-title", value: "New", seen: "Issue 1" }),
      "OPERATION_PENDING",
    )
    expect(error.details).toMatchObject({ operation: "Change issue 1", reason: "blocked", path: "000001.md" })
    expect(opened.pendingOperation()).toMatchObject({ path: "000001.md" })
    expect(await readText(fs, "000001.md")).toContain('title: "Issue 1"')
    expect(opened.listActive()[0]?.title).toBe("Issue 1")

    expectError(await opened.createIssue({ title: "Must wait" }), "OPERATION_PENDING")
    expectError(await opened.retryPendingOperation(), "OPERATION_PENDING")
    expect(expectOk(await opened.retryPendingOperation())).toBeNull()
    expect(opened.pendingOperation()).toBeNull()
    expect(await readText(fs, "000001.md")).toContain('title: "New"')
    expect(opened.listActive()[0]?.title).toBe("New")
    // The listeners are told when the change starts to wait and when it is through, and of what it
    // changed only then. A retry that is still blocked by the same file says nothing new.
    expect(events).toEqual([
      { type: "pending-changed" },
      { type: "issue-changed", id: 1, version: opened.listActive()[0]?.version },
      { type: "pending-changed" },
    ])
    expect(await snapshot(fs, ".napkid/recovery")).toEqual({})
    expect(expectOk(await opened.retryPendingOperation())).toBeNull()
    expect(expectOk(await opened.createIssue({ title: "Now it goes" })).id).toBe(2)
  })

  it("says which file is in the way now when a retry gets past the first one and stops at another", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    await session.close()
    const revision = ".napkid/history/000001/000002.md"
    const busy = createFaultFileSystem(fs, {
      failures: [
        { operation: "rename", path: "000001.md", reason: "busy", times: 1 },
        { operation: "rename", path: revision, reason: "permission-denied", times: 1 },
      ],
    })
    const opened = expectOk(await openWorkspace(busy, environment))
    const events: string[] = []
    opened.on((event) => events.push(event.type))

    expectError(await opened.applyChange(1, { type: "set-title", value: "New", seen: "Issue 1" }), "OPERATION_PENDING")
    expect(opened.pendingOperation()).toMatchObject({
      operation: "Change issue 1",
      path: "000001.md",
      message: "In use by another program: 000001.md",
    })

    const second = expectError(await opened.retryPendingOperation(), "OPERATION_PENDING")
    expect(second.message).toBe(`Still blocked: Permission denied: ${revision}.`)
    expect(second.details).toMatchObject({ path: revision })
    expect(opened.pendingOperation()).toMatchObject({ path: revision, message: `Permission denied: ${revision}` })
    // The issue file is written already; the change is not through, and nothing else is let in.
    expect(await readText(fs, "000001.md")).toContain('title: "New"')
    expectError(await opened.createIssue({ title: "Must wait" }), "OPERATION_PENDING")

    expectOk(await opened.retryPendingOperation())
    expect(opened.pendingOperation()).toBeNull()
    expect(events).toEqual(["pending-changed", "pending-changed", "issue-changed", "pending-changed"])
    expect(await snapshot(fs, ".napkid/recovery")).toEqual({})
  })

  it("INV-14 stops writing when the lock has been taken over, and says so once", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))
    const lock = JSON.parse(await readText(fs, ".napkid/lock"))
    await writeExternally(fs, ".napkid/lock", JSON.stringify({ ...lock, instance_id: "someone-else", pid: 999 }))
    const before = await snapshot(fs)

    expectError(await session.applyChange(1, { type: "set-title", value: "x", seen: "Issue 1" }), "WORKSPACE_LOCK_LOST")
    expectError(await session.createIssue({ title: "x" }), "WORKSPACE_LOCK_LOST")
    expect(await snapshot(fs)).toEqual(before)
    expect(events).toEqual([{ type: "closed", code: "WORKSPACE_LOCK_LOST" }])
    expect(environment.timers).toBe(0)
    await session.close()
    expect(JSON.parse(await readText(fs, ".napkid/lock")).instance_id).toBe("someone-else")
  })

  it("refreshes the lock in the background and notices there when it is lost", async () => {
    const { fs, environment, session } = await newWorkspace()
    environment.advance(10_000)
    await environment.tick()
    expect(JSON.parse(await readText(fs, ".napkid/lock")).refreshed_at).toBe("2026-11-12T09:00:10Z")
    const events: WorkspaceEvent[] = []
    session.on((event) => events.push(event))
    await fs.remove(".napkid/lock")
    await environment.tick()
    await environment.tick()
    expect(events).toEqual([{ type: "closed", code: "WORKSPACE_LOCK_LOST" }])
    expectError(await session.createIssue({ title: "x" }), "WORKSPACE_LOCK_LOST")
  })

  it("logs a refresh that fails for another reason and carries on", async () => {
    const { fs, environment, session } = await newWorkspace()
    await session.close()
    const flaky = createFaultFileSystem(fs, {
      failures: [{ operation: "rename", path: ".napkid/lock", reason: "busy", times: 1 }],
    })
    const opened = expectOk(await openWorkspace(flaky, environment))
    await environment.tick()
    expect(environment.logs.at(-1)).toMatch(/^warn: The workspace lock could not be refreshed/)
    expect(expectOk(await opened.createIssue({ title: "still works" })).id).toBe(1)
  })

  it("stops for good when a file changes under a committed change, and asks for the workspace to be reopened", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    await session.close()
    const racing = createFaultFileSystem(fs, {
      intercept: async (event) => {
        if (event.operation === "rename" && event.to?.endsWith(".json") && event.to.includes("/transactions/")) {
          await writeExternally(fs, "000001.md", issueText(1).replace("Issue 1", "Changed at the worst moment"))
        }
      },
    })
    const opened = expectOk(await openWorkspace(racing, environment))
    const events: WorkspaceEvent[] = []
    opened.on((event) => events.push(event))
    const error = expectError(
      await opened.applyChange(1, { type: "set-title", value: "New", seen: "Issue 1" }),
      "WORKSPACE_RECOVERY_REQUIRED",
    )
    expect(error.details).toMatchObject({ reason: "unexpected-state", path: "000001.md" })
    expect(await readText(fs, "000001.md")).toContain("Changed at the worst moment")
    expectError(await opened.createIssue({ title: "x" }), "WORKSPACE_RECOVERY_REQUIRED")
    expectError(await opened.retryPendingOperation(), "WORKSPACE_RECOVERY_REQUIRED")
    expect(events).toEqual([{ type: "closed", code: "WORKSPACE_RECOVERY_REQUIRED" }])
    await opened.close()
    expectError(await openWorkspace(fs, testEnvironment({ idSeed: 900 })), "WORKSPACE_RECOVERY_REQUIRED")
  })

  it("hides the details of an unexpected error and logs them", async () => {
    const { fs, environment, session } = await newWorkspace()
    await session.close()
    const broken = createFaultFileSystem(fs, {
      intercept: (event) => {
        if (event.operation === "stat" && event.path === "000001.md") {
          throw new Error("secret internal detail")
        }
      },
    })
    const opened = expectOk(await openWorkspace(broken, environment))
    const error = expectError(await opened.createIssue({ title: "x" }), "INTERNAL_ERROR")
    expect(error.message).not.toContain("secret")
    expect(environment.logs.at(-1)).toContain("secret internal detail")
  })

  it("stops listening when asked to", async () => {
    const { session } = await newWorkspace()
    const events: WorkspaceEvent[] = []
    const stop = session.on((event) => events.push(event))
    expectOk(await session.createIssue({ title: "a" }))
    stop()
    expectOk(await session.createIssue({ title: "b" }))
    expect(events).toHaveLength(1)
  })
})
