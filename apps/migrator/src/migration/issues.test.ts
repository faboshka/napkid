import { populateWorkspace, openWorkspace } from "@napkid/core"
import { createMemoryFileSystem } from "@napkid/core/testing"
import { describe, expect, it } from "vitest"
import type { ExtractedHistory, ExtractedProject } from "../github/types.ts"
import { mapConfiguration } from "../mapping/configuration.ts"
import { resolveFields } from "../mapping/fields.ts"
import { type Mapping, NO_MAPPING, parseMapping } from "../mapping/mapping-file.ts"
import {
  comment,
  draft,
  due,
  fixedEnvironment,
  historyOf,
  issue,
  MIGRATED_AT,
  PRIORITY,
  priority,
  projectOf,
  STATUS,
  status,
  statusChange,
} from "../test-support/extracted.ts"
import { prepareIssues } from "./issues.ts"

function prepared(project: ExtractedProject, mapping: Mapping = NO_MAPPING, history: ExtractedHistory | null = null) {
  const fields = resolveFields(project.fields, mapping)
  const configuration = mapConfiguration(project.title, fields, mapping)
  return { configuration, issues: prepareIssues(project, fields, configuration, MIGRATED_AT, history) }
}

/** Writes what was prepared through the core, in memory, and opens the result as the app would. */
async function written(
  project: ExtractedProject,
  mapping: Mapping = NO_MAPPING,
  history: ExtractedHistory | null = null,
) {
  const { configuration, issues } = prepared(project, mapping, history)
  const fs = createMemoryFileSystem()
  const result = await populateWorkspace(fs, fixedEnvironment(), {
    config: configuration.config,
    issues: issues.map((one) => one.issue),
  })
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`)
  }
  const opened = await openWorkspace(fs, fixedEnvironment())
  if (!opened.ok) {
    throw new Error(`${opened.error.code}: ${opened.error.message}`)
  }
  const text = async (path: string) => new TextDecoder().decode(await fs.readFile(path))
  return { session: opened.data, text, issues }
}

describe("the issues napkid gets (spec 14 to 17, 19)", () => {
  it("MIG-A: an issue with its status, priority, due date, labels, description, and source identity", () => {
    const item = issue(3, {
      title: "Add the export",
      body: "What it **does**.",
      labels: ["bug", "area: api"],
      fieldValues: [status("O_doing"), priority("O_high"), due("2026-12-01")],
    })
    const [one] = prepared(projectOf([item])).issues
    expect(one?.issue).toEqual({
      id: 1,
      title: "Add the export",
      status: "in-progress",
      priority: "high",
      dueDate: "2026-12-01",
      tags: ["bug", "area: api"],
      createdAt: "2026-01-03T03:04:05Z",
      updatedAt: "2026-02-03T04:05:06Z",
      completedAt: null,
      archivedAt: null,
      description: "What it **does**.",
      updates: [],
      extra: {
        github: {
          repository: "some-org/frontend",
          issue_number: 3,
          issue_node_id: "I_some-org/frontend_3",
          project_item_id: "PVTI_some-org/frontend_3",
          url: "https://github.com/some-org/frontend/issues/3",
          author: "octocat",
        },
      },
      attachments: [],
    })
    expect(one?.notes).toEqual({
      fullTitle: null,
      labels: [],
      texts: [],
      defaultStatus: false,
      fallbackTimes: [],
      completion: null,
      unusableDueDate: null,
      rawHtml: false,
      unknownAuthors: 0,
    })
  })

  it("gives IDs from 1 in the order of creation, and by the ID of the item where the times are equal (spec 15.1, 15.4)", () => {
    const same = { createdAt: "2026-01-05T00:00:00Z" }
    const items = [issue(9), issue(2, same, "some-org/zeta"), issue(1), issue(2, same, "some-org/alpha"), draft(4)]
    const { issues } = prepared(projectOf(items))
    expect(issues.map((one) => [one.issue.id, one.projectItemId])).toEqual([
      [1, "PVTI_some-org/frontend_1"],
      [2, "PVTI_draft_4"],
      [3, "PVTI_some-org/alpha_2"],
      [4, "PVTI_some-org/zeta_2"],
      [5, "PVTI_some-org/frontend_9"],
    ])
  })

  it("MIG-B: keeps issues of the same number in different repositories as two issues, each with its repository", async () => {
    const items = [
      issue(4, { title: "Frontend", labels: ["bug", "area: ui"] }, "some-org/frontend"),
      issue(4, { title: "Backend", labels: ["bug"] }, "some-org/backend"),
    ]
    const { session, text, issues } = await written(projectOf(items))
    // A label is its name: the same one in two repositories is one tag (spec 14.2).
    expect(issues.map((one) => one.issue.tags)).toEqual([["bug"], ["bug", "area: ui"]])
    expect(issues.map((one) => one.issue.extra.github)).toEqual([
      expect.objectContaining({ repository: "some-org/backend", issue_number: 4 }),
      expect.objectContaining({ repository: "some-org/frontend", issue_number: 4 }),
    ])
    expect(session.listActive().map((one) => [one.id, one.title])).toEqual([
      [1, "Backend"],
      [2, "Frontend"],
    ])
    expect(await text("000001.md")).toContain('  repository: "some-org/backend"\n  issue_number: 4\n')
    expect(await text("000002.md")).toContain('  repository: "some-org/frontend"\n  issue_number: 4\n')
    await session.close()
  })

  it("imports a draft without anything of a repository (spec 9.2, 15.2)", () => {
    const [one] = prepared(projectOf([draft(1, { fieldValues: [status("O_todo")] })])).issues
    expect(one?.issue).toMatchObject({
      title: "Draft 1",
      status: "todo",
      description: "",
      updates: [],
      extra: { github: { project_item_id: "PVTI_draft_1", draft_issue_id: "DI_1", author: "octocat" } },
    })
    const unknown = draft(2, { source: { kind: "draft", draftIssueId: "DI_2", author: null } })
    expect(prepared(projectOf([unknown])).issues[0]?.issue.extra).toEqual({
      github: { project_item_id: "PVTI_draft_2", draft_issue_id: "DI_2" },
    })
  })

  it("gives an item without a status the default one and says so; never derives it from anything else (spec 12.4)", () => {
    const items = [
      issue(1),
      issue(2, { fieldValues: [status("O_gone")] }),
      issue(3, { fieldValues: [status("O_done")] }),
    ]
    const { issues } = prepared(projectOf(items))
    expect(issues.map((one) => [one.issue.status, one.notes.defaultStatus])).toEqual([
      ["todo", true],
      ["todo", true],
      ["done", false],
    ])
  })

  it("gives every item the default status of napkid when the project has no status field, without calling that a gap (spec 12.5)", () => {
    const project = projectOf([issue(1), issue(2)], { fields: [PRIORITY] })
    const { issues } = prepared(project)
    expect(issues.map((one) => [one.issue.status, one.notes.defaultStatus])).toEqual([
      ["backlog", false],
      ["backlog", false],
    ])
  })

  it("has no priority and no due date where the item has none, or the field is not mapped (spec 13.3, 14.1)", () => {
    const item = issue(1, { fieldValues: [priority("O_low"), due("2026-12-01")] })
    expect(prepared(projectOf([issue(1)])).issues[0]?.issue).toMatchObject({ priority: null, dueDate: null })
    expect(prepared(projectOf([item], { fields: [STATUS] })).issues[0]?.issue).toMatchObject({
      priority: null,
      dueDate: null,
    })
    expect(prepared(projectOf([item])).issues[0]?.issue).toMatchObject({ priority: "low", dueDate: "2026-12-01" })
  })

  it("keeps a due date as the date it is written as, and reports one that is no date", () => {
    const dates = ["2026-12-01T00:00:00Z", "2026-02-30", "soon"]
    const items = dates.map((date, index) => issue(index + 1, { fieldValues: [due(date)] }))
    const { issues } = prepared(projectOf(items))
    expect(issues.map((one) => [one.issue.dueDate, one.notes.unusableDueDate])).toEqual([
      ["2026-12-01", null],
      [null, "2026-02-30"],
      [null, "soon"],
    ])
  })

  it("makes labels tags, once each, and reports a label that had to change (spec 14.2)", () => {
    const labels = ["bug", "Area: API", "needs, comma", "bug", " , ", "x".repeat(60), "needs comma"]
    const [one] = prepared(projectOf([issue(1, { labels })])).issues
    expect(one?.issue.tags).toEqual(["bug", "Area: API", "needs comma", "x".repeat(50)])
    expect(one?.notes.labels).toEqual([
      { from: "needs, comma", to: "needs comma" },
      { from: " , ", to: null },
      { from: "x".repeat(60), to: "x".repeat(50) },
    ])
  })

  it("shortens a title that napkid cannot take and keeps the whole one with the source identity (spec 16.4)", () => {
    const long = `${"T".repeat(250)}`
    const items = [issue(1, { title: long }), issue(2, { title: "Two\nlines" }), issue(3, { title: "  " })]
    const { issues } = prepared(projectOf(items))
    expect(issues.map((one) => one.issue.title)).toEqual(["T".repeat(200), "Two lines", "Untitled"])
    expect(issues.map((one) => one.notes.fullTitle)).toEqual([long, "Two\nlines", "  "])
    expect(issues[0]?.issue.extra.github).toMatchObject({ title: long })
  })

  it("MIG-I: gives a completed issue the time of the migration as its time of completion, and names it a fallback (spec 19.4)", () => {
    const done = issue(1, { fieldValues: [status("O_done")], createdAt: "2025-01-01T00:00:00Z" })
    const [one] = prepared(projectOf([done])).issues
    expect(one?.issue).toMatchObject({ status: "done", completedAt: MIGRATED_AT, createdAt: "2025-01-01T00:00:00Z" })
    expect(one?.notes.fallbackTimes).toEqual(["completed_at"])
    expect(one?.notes.completion).toBe("changes not read")
    expect(prepared(projectOf([issue(1)])).issues[0]?.issue.completedAt).toBeNull()
  })

  it("MIG-D: sends an archived item to the archive with the time of the migration, its status as it was (spec 19.2)", async () => {
    const item = issue(1, { archived: true, fieldValues: [status("O_doing")], comments: [comment(1)] })
    const { session, issues } = await written(projectOf([item, issue(2)]))
    expect(issues[0]?.issue).toMatchObject({ archivedAt: MIGRATED_AT, status: "in-progress", completedAt: null })
    expect(issues[0]?.notes.fallbackTimes).toEqual(["archived_at"])
    expect(session.listActive().map((one) => one.id)).toEqual([2])
    const stored = await session.listStored("archive")
    expect(stored.ok && stored.data).toEqual([
      expect.objectContaining({ id: 1, status: "in-progress", archivedAt: MIGRATED_AT, problem: null }),
    ])
    const back = await session.unarchiveIssue({ id: 1 })
    expect(back.ok && back.data).toMatchObject({ id: 1, status: "in-progress", warnings: [] })
    expect(back.ok && back.data.updates).toHaveLength(1)
    await session.close()
  })

  it("takes the time of the migration for a time GitHub gives in no usable form, and says which", () => {
    const [one] = prepared(
      projectOf([issue(1, { createdAt: "long ago", updatedAt: "2026-02-03T04:05:06.789Z" })]),
    ).issues
    expect(one?.issue).toMatchObject({ createdAt: MIGRATED_AT, updatedAt: "2026-02-03T04:05:06Z" })
    expect(one?.notes.fallbackTimes).toEqual(["created_at"])
  })
})

describe("the time of completion from the changes of status (spec 18.5, 19.4)", () => {
  const ITEM = "PVTI_some-org/frontend_1"
  const done = issue(1, { fieldValues: [status("O_done")] })
  const completionOf = (history: ExtractedHistory | null, item = done, mapping: Mapping = NO_MAPPING) => {
    const [one] = prepared(projectOf([item]), mapping, history).issues
    return [one?.issue.completedAt, one?.notes.completion, one?.notes.fallbackTimes]
  }

  it("is the time of the last change, when that change went to the name the status has today", () => {
    const history = historyOf({ [ITEM]: [statusChange(1, "In progress"), statusChange(2, "Done", "In progress")] })
    expect(completionOf(history)).toEqual(["2026-04-02T09:00:00Z", "change of status", []])
  })

  it("is the time of the last way into the status, for an issue that left it and came back", () => {
    const changes = [statusChange(1, "Done"), statusChange(2, "Todo", "Done"), statusChange(3, "Done")]
    expect(completionOf(historyOf({ [ITEM]: changes }))).toEqual(["2026-04-03T09:00:00Z", "change of status", []])
  })

  it("is written as napkid writes a time", () => {
    const change = { ...statusChange(1, "Done"), at: "2026-04-01T09:00:00.123Z" }
    expect(completionOf(historyOf({ [ITEM]: [change] }))[0]).toBe("2026-04-01T09:00:00Z")
  })

  it("stays the time of the migration when the last change went to another name: a status that was renamed since, or one the item has left without a change on record", () => {
    const renamed = historyOf({ [ITEM]: [statusChange(1, "Finished")] })
    expect(completionOf(renamed)).toEqual([MIGRATED_AT, "another name", ["completed_at"]])
    const left = historyOf({ [ITEM]: [statusChange(1, "Done"), statusChange(2, "In progress", "Done")] })
    expect(completionOf(left)).toEqual([MIGRATED_AT, "another name", ["completed_at"]])
    const cleared = historyOf({ [ITEM]: [statusChange(1, "Done"), statusChange(2, null, "Done")] })
    expect(completionOf(cleared)).toEqual([MIGRATED_AT, "another name", ["completed_at"]])
  })

  it("compares the names as they are written: another case is another name", () => {
    expect(completionOf(historyOf({ [ITEM]: [statusChange(1, "done")] }))[1]).toBe("another name")
    expect(completionOf(historyOf({ [ITEM]: [statusChange(1, "Done ")] }))[1]).toBe("another name")
  })

  it("compares with the name on GitHub, whole, also where napkid's name of the status is a shorter one", () => {
    const long = `Done ${"and checked ".repeat(4)}`.trim()
    const field = { ...STATUS, options: [{ id: "O_long", name: long, color: "GREEN" }, ...(STATUS.options ?? [])] }
    const mapping = parseMapping(`statuses:\n  completed:\n    - "${long}"\n`)
    const item = issue(1, { fieldValues: [status("O_long")] })
    const project = projectOf([item], { fields: [field, PRIORITY] })
    const of = (to: string) =>
      prepared(project, mapping, historyOf({ [ITEM]: [statusChange(1, to)] })).issues[0]?.notes.completion
    expect(long.length).toBeGreaterThan(40)
    expect(of(long)).toBe("change of status")
    expect(of(long.slice(0, 40))).toBe("another name")
  })

  it("stays the time of the migration, with the reason, where GitHub has nothing to go by", () => {
    const fallback = (reason: string) => [MIGRATED_AT, reason, ["completed_at"]]
    expect(completionOf(null)).toEqual(fallback("changes not read"))
    expect(completionOf(historyOf({ [ITEM]: [] }))).toEqual(fallback("no change"))
    expect(completionOf(historyOf({}, { [ITEM]: "GitHub did not answer." }))).toEqual(fallback("issue not read"))
    // An issue that is in neither list was never asked about: that is not the same as having no change.
    expect(completionOf(historyOf({}))).toEqual(fallback("issue not read"))
  })

  it("stays the time of the migration for a draft, which has no changes on GitHub, whatever is listed for its item", () => {
    const item = draft(1, { fieldValues: [status("O_done")] })
    const history = historyOf({ PVTI_draft_1: [statusChange(1, "Done")] })
    expect(completionOf(history, item)).toEqual([MIGRATED_AT, "draft", ["completed_at"]])
  })

  it("stays the time of the migration when a time cannot be read: which change was the last is then not known", () => {
    const broken = { ...statusChange(2, "Todo", "Done"), at: "soon" }
    // As the reading hands them on: the one without a usable time comes last, and might have been the last.
    expect(completionOf(historyOf({ [ITEM]: [statusChange(1, "Done"), broken] }))[1]).toBe("unusable time")
    const fits = { ...statusChange(2, "Done"), at: "soon" }
    expect(completionOf(historyOf({ [ITEM]: [fits] }))).toEqual([MIGRATED_AT, "unusable time", ["completed_at"]])
    // Also when the change at the end fits and one before it has no usable time.
    const early = { ...statusChange(1, "In progress"), at: "once" }
    expect(completionOf(historyOf({ [ITEM]: [early, statusChange(3, "Done")] }))[1]).toBe("unusable time")
  })

  it("gives no time of completion to an issue that is not in a completed status, whatever its changes say", () => {
    const open = issue(1, { fieldValues: [status("O_doing")] })
    const history = historyOf({ [ITEM]: [statusChange(1, "Done"), statusChange(2, "In progress", "Done")] })
    expect(completionOf(history, open)).toEqual([null, null, []])
    expect(completionOf(history, issue(1))).toEqual([null, null, []])
  })

  it("INV-8: an issue with a time of completion from GitHub is written and opens without a warning", async () => {
    const history = historyOf({ [ITEM]: [statusChange(1, "Done")] })
    const { session } = await written(
      projectOf([done, issue(2, { fieldValues: [status("O_done")] })]),
      NO_MAPPING,
      history,
    )
    const first = await session.getIssue(1)
    const second = await session.getIssue(2)
    expect(first.ok && first.data).toMatchObject({ completedAt: "2026-04-01T09:00:00Z", warnings: [] })
    expect(second.ok && second.data).toMatchObject({ completedAt: MIGRATED_AT, warnings: [] })
    await session.close()
  })
})

describe("comments as updates (spec 17)", () => {
  it("MIG-A: every comment is an update, oldest first, with its ID, its time, and its author twice", async () => {
    const comments = [
      comment(2, { body: "Second.", author: "hubot", lastEditedAt: "2026-03-05T12:30:40Z" }),
      comment(1, { body: "First." }),
    ]
    const { session, text, issues } = await written(projectOf([issue(1, { comments })]))
    expect(issues[0]?.issue.updates).toEqual([
      {
        id: "IC_1",
        at: "2026-03-01T10:00:00Z",
        editedAt: null,
        attributes: [{ name: "author", value: "octocat" }],
        text: "**@octocat** on GitHub:\n\nFirst.",
      },
      {
        id: "IC_2",
        at: "2026-03-02T10:00:00Z",
        editedAt: "2026-03-05T12:30:40Z",
        attributes: [{ name: "author", value: "hubot" }],
        text: "**@hubot** on GitHub:\n\nSecond.",
      },
    ])
    expect(await text("000001.md")).toContain(
      [
        '<!-- napkid:update:start id="IC_1" at="2026-03-01T10:00:00Z" author="octocat" -->',
        "",
        "### 2026-03-01 10:00 UTC",
        "",
        "**@octocat** on GitHub:",
        "",
        "First.",
        "",
        "<!-- napkid:update:end -->",
      ].join("\n"),
    )
    const detail = await session.getIssue(1)
    expect(detail.ok && detail.data.updates.map((update) => [update.id, update.editedAt])).toEqual([
      ["IC_1", null],
      ["IC_2", "2026-03-05T12:30:40Z"],
    ])
    await session.close()
  })

  it("orders comments of the same time by their IDs (spec 17.2)", () => {
    const at = { createdAt: "2026-03-01T10:00:00Z" }
    const comments = [comment(3, at), comment(1, at), comment(2, at)]
    const [one] = prepared(projectOf([issue(1, { comments })])).issues
    expect(one?.issue.updates.map((update) => update.id)).toEqual(["IC_1", "IC_2", "IC_3"])
  })

  it("says that the author is unknown and never puts anybody in the place (spec 17.7)", () => {
    const comments = [comment(1, { author: null, body: "Said by someone." }), comment(2, { body: "" })]
    const [one] = prepared(projectOf([issue(1, { comments })])).issues
    expect(one?.issue.updates[0]).toMatchObject({
      attributes: [],
      text: "**Unknown author** on GitHub:\n\nSaid by someone.",
    })
    // A comment without text is still an update: it was said, and by whom.
    expect(one?.issue.updates[1]).toMatchObject({ text: "**@octocat** on GitHub:" })
    expect(one?.notes.unknownAuthors).toBe(1)
  })

  it("does not call a comment edited without the time of an edit (spec 17.5)", () => {
    const [one] = prepared(
      projectOf([issue(1, { comments: [comment(1), comment(2, { lastEditedAt: "then" })] })]),
    ).issues
    expect(one?.issue.updates.map((update) => update.editedAt)).toEqual([null, null])
  })

  it("keeps a login that cannot stand on a marker out of the marker, and in the text", () => {
    const [one] = prepared(projectOf([issue(1, { comments: [comment(1, { author: 'odd"name' })] })])).issues
    expect(one?.issue.updates[0]).toMatchObject({ attributes: [], text: '**@odd"name** on GitHub:\n\nComment 1' })
  })
})

describe("texts that napkid could not store as they are (spec 16.3)", () => {
  const CRLF = `${String.fromCharCode(13)}\n`

  it("MIG-M: text like a marker, a fence that is never closed, embedded HTML, and remote images make a valid file", async () => {
    const body = [
      "Before.",
      "<!-- napkid:updates:start -->",
      '<details><summary>More</summary><img src="https://example.com/a.png"></details>',
      "![remote](https://example.com/b.png)",
      "```",
      "<!-- napkid:update:end -->",
      "never closed",
    ].join(CRLF)
    const comments = [comment(1, { body: "<!-- napkid:update:end -->\n### 2026-01-01 10:00 UTC\ntext" })]
    const { session, text, issues } = await written(projectOf([issue(1, { body, comments })]))
    expect(issues[0]?.notes).toMatchObject({
      texts: [
        { where: "description", changes: ["line endings", "code fence closed", "marker line indented"] },
        { where: "IC_1", changes: ["marker line indented"] },
      ],
      rawHtml: true,
    })
    expect(session.problems()).toEqual([])
    const detail = await session.getIssue(1)
    expect(detail.ok && detail.data.warnings).toEqual([])
    expect(detail.ok && detail.data.description.text).toBe(
      [
        "Before.",
        " <!-- napkid:updates:start -->",
        '<details><summary>More</summary><img src="https://example.com/a.png"></details>',
        "![remote](https://example.com/b.png)",
        "```",
        "<!-- napkid:update:end -->",
        "never closed",
        "```",
      ].join("\n"),
    )
    // No boundary where none was meant: one update, with all of its text.
    expect(detail.ok && detail.data.updates.map((update) => update.text)).toEqual([
      "**@octocat** on GitHub:\n\n <!-- napkid:update:end -->\n### 2026-01-01 10:00 UTC\ntext",
    ])
    expect(await text("000001.md")).not.toContain(String.fromCharCode(13))
    await session.close()
  })

  it("stores an empty description, Unicode, and a large body as they are", async () => {
    const large = `${"A line of text with ümlauts, 漢字, and 🚀.\n".repeat(5000)}end`
    const items = [issue(1, { body: "" }), issue(2, { body: large, title: "Ünïcödé 漢字 🚀" })]
    const { session, issues } = await written(projectOf(items))
    expect(issues.flatMap((one) => one.notes.texts)).toEqual([])
    const empty = await session.getIssue(1)
    const big = await session.getIssue(2)
    expect(empty.ok && empty.data.description.text).toBe("")
    expect(big.ok && big.data.description.text).toBe(large)
    expect(big.ok && big.data.title).toBe("Ünïcödé 漢字 🚀")
    await session.close()
  })

  it("stores every character GitHub can send but half a surrogate pair", async () => {
    const controls = Array.from({ length: 32 }, (_, code) => String.fromCharCode(code))
      .filter((character) => character !== "\n" && character !== "\r")
      .join("")
    const body = `controls: ${controls} and ${String.fromCharCode(0x7f, 0x85, 0x2028, 0xfeff)} and half: ${String.fromCharCode(0xdc00)}.`
    const { session, issues } = await written(projectOf([issue(1, { body })]))
    expect(issues[0]?.notes.texts).toEqual([{ where: "description", changes: ["characters removed"] }])
    const detail = await session.getIssue(1)
    expect(detail.ok && detail.data.description.text).toBe(body.replace(String.fromCharCode(0xdc00), ""))
    await session.close()
  })
})
