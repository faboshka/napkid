import { cp, mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createNodeFileSystem, type FileSystem, FileSystemError } from "@napkid/core"
import { createFaultFileSystem } from "@napkid/core/testing"
import { afterEach, describe, expect, it } from "vitest"
import manifest from "../package.json" with { type: "json" }
import { MigratorError } from "./errors.ts"
import { isReadOnlyInvocation } from "./github/gh.ts"
import { USAGE } from "./main.ts"
import type { FakeItem } from "./test-support/fake-github.ts"
import {
  FIELDS,
  fakeIssue,
  fakeProject,
  filesIn,
  openWritten,
  readText,
  removeFolders,
  runArguments,
  runMigration,
  workFolder,
} from "./test-support/migration.ts"
import { output as ghOutput } from "./test-support/runner.ts"
import { MIGRATOR_VERSION } from "./version.ts"

afterEach(removeFolders)

const MIGRATED_AT = "2026-12-01T08:00:00Z"

const comment = (number: number, more: object = {}) => ({
  id: `IC_${number}`,
  body: `Comment ${number}`,
  createdAt: `2026-03-0${number}T10:00:00Z`,
  author: "octocat",
  ...more,
})

const DRAFT: FakeItem = {
  id: "PVTI_draft",
  values: [{ kind: "single-select", fieldId: "F_status", optionId: "O_todo" }],
  content: { kind: "draft", id: "DI_1", title: "A draft", body: "Draft text.", creator: "octocat" },
}
const PULL_REQUEST: FakeItem = {
  id: "PVTI_pr",
  content: { kind: "pull-request", id: "PR_9", repository: "some-org/frontend", number: 9 },
}

describe("napkid-migrate github", () => {
  it("MIG-A: turns a project into a workspace that opens: statuses, priorities, issues, labels, descriptions, comments", async () => {
    const project = fakeProject([
      fakeIssue(1, {
        title: "Add the export",
        body: "What it **does**.",
        labels: ["bug", "area: api"],
        status: "O_doing",
        priority: "O_p0",
        due: "2026-12-24",
        comments: [comment(1), comment(2, { author: "hubot", lastEditedAt: "2026-03-05T12:30:40Z" })],
      }),
      fakeIssue(2, { status: "O_done" }),
      DRAFT,
      PULL_REQUEST,
    ])
    const { code, out, err, output } = await runMigration(project)
    expect(err).toEqual([])
    expect(code).toBe(0)
    expect(out).toEqual([
      "napkid GitHub migrator",
      "",
      "Checking GitHub CLI...",
      "Authentication verified.",
      "",
      "Reading the project...",
      "Project: Project Alpha",
      "Found 4 project items.",
      "",
      "Resolving fields...",
      "  Status: Status",
      "  Priority: Priority",
      "  Due date: Target date",
      "",
      "Reading the history...",
      "  0 changes of status",
      "  0 of 1 completed issue has its time of completion from GitHub",
      "",
      "Writing workspace...",
      "Validating workspace...",
      "Writing migration report...",
      "",
      "Migration completed with warnings.",
      "",
      `Workspace: ${output}`,
      "",
      "Active issues:   3",
      "Archived issues: 0",
      "Updates:         2",
      "Attachments:     0",
      "Skipped items:   1",
      "Warnings:        2",
      "  - 1 pull request was skipped: pull requests are not migrated.",
      "  - 1 of 1 issue in a completed status has the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.",
    ])
    expect(await filesIn(output)).toEqual([
      ".napkid/.gitignore",
      ".napkid/config-history/000001.json",
      ".napkid/config-history/000001.yaml",
      ".napkid/config.yaml",
      ".napkid/history/000001/000001.json",
      ".napkid/history/000001/000001.md",
      ".napkid/history/000002/000001.json",
      ".napkid/history/000002/000001.md",
      ".napkid/history/000003/000001.json",
      ".napkid/history/000003/000001.md",
      ".napkid/import/migration-report.json",
      ".napkid/import/migration-report.md",
      ".napkid/state.json",
      "000001.md",
      "000002.md",
      "000003.md",
    ])

    const session = await openWritten(output)
    expect(session.problems()).toEqual([])
    expect(session.config()).toMatchObject({
      workspace: { name: "Project Alpha" },
      statuses: {
        default: "todo",
        options: [
          { id: "todo", name: "Todo", category: "active", color: "#8893A4" },
          { id: "in-progress", name: "In progress", category: "active", color: "#D6A13C" },
          { id: "done", name: "Done", category: "completed", color: "#399C75" },
        ],
      },
      priorities: { options: [{ id: "p1" }, { id: "p0" }] },
      archiving: { automatic: { enabled: false } },
    })
    expect(session.listActive().map(({ id, title, status, warnings }) => ({ id, title, status, warnings }))).toEqual([
      // Created at the same moment, the three get their IDs in the order of the IDs of their items.
      { id: 1, title: "A draft", status: "todo", warnings: [] },
      { id: 2, title: "Add the export", status: "in-progress", warnings: [] },
      { id: 3, title: "Issue 2", status: "done", warnings: [] },
    ])
    const first = await session.getIssue(2)
    expect(first.ok && first.data).toMatchObject({
      priority: "p0",
      dueDate: "2026-12-24",
      tags: ["bug", "area: api"],
      createdAt: "2026-01-02T03:04:05Z",
      updatedAt: "2026-02-03T04:05:06Z",
      completedAt: null,
      description: { text: "What it **does**." },
    })
    expect(first.ok && first.data.updates.map(({ id, at, editedAt, text }) => ({ id, at, editedAt, text }))).toEqual([
      { id: "IC_1", at: "2026-03-01T10:00:00Z", editedAt: null, text: "**@octocat** on GitHub:\n\nComment 1" },
      {
        id: "IC_2",
        at: "2026-03-02T10:00:00Z",
        editedAt: "2026-03-05T12:30:40Z",
        text: "**@hubot** on GitHub:\n\nComment 2",
      },
    ])
    const done = await session.getIssue(3)
    expect(done.ok && done.data.completedAt).toBe(MIGRATED_AT)
    await session.close()

    // The source identity, as a key that napkid keeps and never reads (spec 15.2).
    expect(await readText(output, "000002.md")).toContain(
      [
        "github:",
        '  repository: "some-org/frontend"',
        "  issue_number: 1",
        '  issue_node_id: "I_some-org/frontend_1"',
        '  project_item_id: "PVTI_some-org/frontend_1"',
        '  url: "https://github.com/some-org/frontend/issues/1"',
        '  author: "octocat"',
        "---",
      ].join("\n"),
    )
    expect(await readText(output, "000001.md")).toContain(
      ["github:", '  project_item_id: "PVTI_draft"', '  draft_issue_id: "DI_1"', '  author: "octocat"', "---"].join(
        "\n",
      ),
    )
  })

  it("MIG read-only: starts gh for nothing but its version, its session, and queries (spec 28.5)", async () => {
    const { code, github } = await runMigration(fakeProject([fakeIssue(1, { comments: [comment(1)] }), DRAFT]))
    expect(code).toBe(0)
    expect(github.calls.length).toBeGreaterThan(4)
    for (const args of github.calls) {
      expect(isReadOnlyInvocation(args)).toBe(true)
    }
  })

  it("MIG-B: imports frontend#42 and backend#42 as two issues with IDs of their own", async () => {
    const project = fakeProject([
      fakeIssue(42, { repository: "some-org/frontend", title: "Frontend" }),
      fakeIssue(42, { repository: "some-org/backend", title: "Backend" }),
    ])
    const { code, output } = await runMigration(project)
    expect(code).toBe(0)
    const session = await openWritten(output)
    expect(session.listActive().map(({ id, title }) => [id, title])).toEqual([
      [1, "Backend"],
      [2, "Frontend"],
    ])
    await session.close()
    expect(await readText(output, "000001.md")).toContain('repository: "some-org/backend"\n  issue_number: 42')
    expect(await readText(output, "000002.md")).toContain('repository: "some-org/frontend"\n  issue_number: 42')
  })

  it("MIG-D: puts an archived item into the archive, from where it can be unarchived with its updates", async () => {
    const project = fakeProject([
      fakeIssue(1, { archived: true, status: "O_doing", comments: [comment(1)] }),
      fakeIssue(2, { status: "O_todo" }),
    ])
    const { code, out, output } = await runMigration(project)
    expect(code).toBe(0)
    expect(out).toContain("Archived issues: 1")
    expect(await filesIn(output)).toContain(".napkid/archive/000001.md")
    const session = await openWritten(output)
    expect(session.listActive().map((issue) => issue.id)).toEqual([2])
    const stored = await session.listStored("archive")
    expect(stored.ok && stored.data).toEqual([
      expect.objectContaining({ id: 1, status: "in-progress", archivedAt: MIGRATED_AT, problem: null }),
    ])
    const back = await session.unarchiveIssue({ id: 1 })
    expect(back.ok && back.data).toMatchObject({ status: "in-progress", archivedAt: null, warnings: [] })
    expect(back.ok && back.data.updates.map((update) => update.id)).toEqual(["IC_1"])
    await session.close()
  })

  it("MIG-F: migrates the current state when GitHub shows no change of status, says what is missing, and makes no history up", async () => {
    const { code, output, github } = await runMigration(
      fakeProject([fakeIssue(1, { status: "O_done", comments: [comment(1)] })]),
    )
    expect(code).toBe(0)
    // GitHub was asked, and had nothing.
    expect(github.requests.filter((request) => request.name === "ProjectHistory")).toHaveLength(1)
    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.history).toEqual({
      tried: true,
      events: 0,
      other_projects: 0,
      completion: {
        from_github: [],
        from_migration: [{ id: 1, source: "some-org/frontend#1", reason: "no change" }],
      },
      not_read: [],
      changes: [],
      note: expect.stringContaining("and has 0 changes on 0 issues."),
    })
    expect(report.warnings.fallback_times.completed_at).toEqual([{ id: 1, source: "some-org/frontend#1" }])
    const text = await readText(output, ".napkid/import/migration-report.md")
    expect(text).toContain("## Historical activity\n\nGitHub was asked for the changes of status of every issue")
    expect(text).toContain("because GitHub has no change of status for it in this project: 1\n")
    expect(text).toContain("No history was made up: the first revision of each issue records the file")

    const session = await openWritten(output)
    const issue = await session.getIssue(1)
    expect(issue.ok && issue.data).toMatchObject({ status: "done", completedAt: MIGRATED_AT, warnings: [] })
    expect(issue.ok && issue.data.updates.map((update) => update.id)).toEqual(["IC_1"])
    await session.close()
    // One revision, of today, that says the file was found: nothing dated back, nothing invented.
    expect(await readdir(join(output, ".napkid", "history", "000001"))).toEqual(["000001.json", "000001.md"])
    expect(JSON.parse(await readText(output, ".napkid/history/000001/000001.json"))).toMatchObject({
      revision: 1,
      timestamp: MIGRATED_AT,
      source: "external",
      events: [{ type: "issue_created" }],
    })
  })

  it("MIG-H: reads every page of items and of comments, and makes no issue and no update twice", async () => {
    const many = Array.from({ length: 7 }, (_, index) => comment(index + 1))
    const items = [fakeIssue(1, { comments: many }), ...[2, 3, 4, 5, 6, 7].map((number) => fakeIssue(number))]
    const { code, output, github } = await runMigration(fakeProject(items), { github: { pageSize: 3 } })
    expect(code).toBe(0)
    expect(github.requests.filter((request) => request.name === "ProjectItems")).toHaveLength(3)
    expect(github.requests.filter((request) => request.name === "IssueComments")).toHaveLength(2)
    const session = await openWritten(output)
    expect(
      session
        .listActive()
        .map((issue) => issue.id)
        .sort(),
    ).toEqual([1, 2, 3, 4, 5, 6, 7])
    const first = await session.getIssue(1)
    expect(first.ok && first.data.updates.map((update) => update.id)).toEqual(many.map((one) => one.id))
    await session.close()
  })

  it("MIG-I: leaves an issue completed long ago on the board when the workspace is opened", async () => {
    const { code, output } = await runMigration(fakeProject([fakeIssue(1, { status: "O_done" })]))
    expect(code).toBe(0)
    const session = await openWritten(output)
    const archived = await session.archiveCompleted({ unsaved: [] })
    expect(archived.ok && archived.data).toEqual({ archived: [] })
    expect(session.listActive().map(({ id, status }) => [id, status])).toEqual([[1, "done"]])
    await session.close()
  })

  it("MIG-L: gives a new issue an unused ID, and lets an imported one be edited with its source identity kept", async () => {
    const project = fakeProject([fakeIssue(1, { comments: [comment(1)] }), fakeIssue(2, { archived: true })])
    const { code, output } = await runMigration(project)
    expect(code).toBe(0)
    const session = await openWritten(output)
    // Issue 2 is in the archive: its ID is taken all the same.
    const created = await session.createIssue({ title: "Made in napkid" })
    expect(created.ok && created.data.id).toBe(3)
    const before = await session.getIssue(1)
    if (!before.ok) {
      throw new Error(before.error.message)
    }
    const renamed = await session.applyChange(1, { type: "set-title", value: "Renamed here", seen: before.data.title })
    expect(renamed.ok && renamed.data.title).toBe("Renamed here")
    const said = await session.applyChange(1, { type: "add-update", text: "Said in napkid." })
    expect(said.ok && said.data.updates).toHaveLength(2)
    await session.close()
    const file = await readText(output, "000001.md")
    expect(file).toContain('title: "Renamed here"')
    expect(file).toContain('github:\n  repository: "some-org/frontend"\n  issue_number: 1\n')
    expect(file).toContain('<!-- napkid:update:start id="IC_1" at="2026-03-01T10:00:00Z" author="octocat" -->')
    expect(await readText(output, "000003.md")).not.toContain("github:")
  })

  it("MIG-K: the workspace, copied elsewhere, opens and can be edited with nothing of the migrator and nothing of GitHub", async () => {
    const project = fakeProject([
      fakeIssue(1, { status: "O_doing", comments: [comment(1)] }),
      fakeIssue(2, { archived: true }),
    ])
    const { code, output } = await runMigration(project)
    expect(code).toBe(0)
    const elsewhere = join(await workFolder(), "copied")
    await cp(output, elsewhere, { recursive: true })
    await rm(output, { recursive: true })
    // Opened through the core alone, which starts no program and has no network (INV-11, INV-12).
    const session = await openWritten(elsewhere)
    expect(session.problems()).toEqual([])
    const first = await session.getIssue(1)
    expect(first.ok && first.data.updates.map((update) => update.text)).toEqual([
      "**@octocat** on GitHub:\n\nComment 1",
    ])
    const revisions = await session.listRevisions(1)
    expect(revisions.ok && revisions.data).toHaveLength(1)
    const moved = await session.applyChange(1, { type: "set-status", value: "done", seen: "in-progress" })
    expect(moved.ok && moved.data.status).toBe("done")
    const archive = await session.listStored("archive")
    expect(archive.ok && archive.data.map((issue) => issue.id)).toEqual([2])
    await session.close()
  })

  it("migrates the project of a user, and one that has no fields to map", async () => {
    const project = fakeProject([fakeIssue(1, { labels: ["x"] })], {
      ownerType: "user",
      owner: "octocat",
      number: 3,
      fields: [FIELDS.title],
    })
    const { code, out, output } = await runMigration(project)
    expect(code).toBe(0)
    expect(out).toContain("  Status: none; napkid's own statuses are used")
    expect(out).toContain("  Priority: not mapped")
    const session = await openWritten(output)
    expect(session.config()).toMatchObject({
      statuses: { default: "backlog" },
      fields: { priority: { mode: "off" }, due_date: { mode: "off" }, tags: { mode: "optional" } },
    })
    expect(session.listActive().map(({ status, tags }) => [status, tags])).toEqual([["backlog", ["x"]]])
    await session.close()
  })

  it("takes what a mapping file says: other fields, completed statuses, the default, the order of priorities", async () => {
    const stage = {
      id: "F_stage",
      name: "Stage",
      dataType: "SINGLE_SELECT",
      options: [
        { id: "S_next", name: "Up next", color: "BLUE" },
        { id: "S_shipped", name: "Shipped", color: "PINK" },
      ],
    }
    const item: FakeItem = {
      ...fakeIssue(1),
      values: [{ kind: "single-select", fieldId: "F_stage", optionId: "S_shipped" }],
    }
    const project = fakeProject([item], { fields: [FIELDS.status, FIELDS.priority, stage] })
    const mapping = "fields:\n  status: Stage\nstatuses:\n  completed: [Shipped]\npriorities:\n  order: [P0, P1]\n"
    const { code, out, output, github } = await runMigration(project, {
      args: ["--config", "mapping.yaml"],
      files: { "mapping.yaml": mapping },
    })
    expect(code).toBe(0)
    const session = await openWritten(output)
    expect(session.config()).toMatchObject({
      statuses: {
        default: "up-next",
        options: [
          { id: "up-next", category: "active", color: "#5086D8" },
          { id: "shipped", category: "completed", color: "#D16BA5" },
        ],
      },
      priorities: { options: [{ id: "p0" }, { id: "p1" }] },
    })
    expect(session.listActive().map(({ status, completedAt }) => [status, completedAt])).toEqual([
      ["shipped", MIGRATED_AT],
    ])
    await session.close()
    // GitHub records the changes of its field Status, which is not the one the statuses come from.
    expect(github.requests.map((request) => request.name)).not.toContain("ProjectHistory")
    expect(out).not.toContain("Reading the history...")
    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.history).toMatchObject({
      tried: false,
      note: expect.stringContaining('the statuses of this workspace come from the field "Stage"'),
    })
    // The file belongs to the migrator: nothing of it is in the workspace (spec 11.4).
    expect(await filesIn(output)).not.toContain("mapping.yaml")
  })
})

describe("napkid-migrate github: historical activity (spec 18, 19.4)", () => {
  const moved = (day: number, to: string, more: object = {}) => ({
    id: `SC_${day}`,
    at: `2026-04-0${day}T09:00:00Z`,
    from: "Todo",
    to,
    ...more,
  })
  const PAST = fakeProject([
    fakeIssue(1, {
      status: "O_done",
      statusChanges: [moved(1, "In progress"), moved(2, "Done", { from: "In progress" })],
    }),
    fakeIssue(2, { status: "O_done" }),
    fakeIssue(3, { status: "O_done", archived: true, statusChanges: [moved(3, "Done")] }),
    fakeIssue(4, { status: "O_doing", statusChanges: [moved(4, "Done"), moved(5, "In progress", { from: "Done" })] }),
    fakeIssue(5, { status: "O_done", statusChanges: [moved(6, "Done", { project: "PVT_other" })] }),
    { ...DRAFT, values: [{ kind: "single-select", fieldId: "F_status", optionId: "O_done" }] },
  ])

  it("gives an issue the time of its change into the status it has now, and writes no change into its history (spec 18.5)", async () => {
    const { code, out, output } = await runMigration(PAST)
    expect(code).toBe(0)
    expect(out.slice(out.indexOf("Reading the history..."), out.indexOf("Writing workspace..."))).toEqual([
      "Reading the history...",
      "  5 changes of status",
      "  2 of 5 completed issues have their time of completion from GitHub",
      "",
    ])
    expect(out).toContain(
      "  - 3 of 5 issues in a completed status have the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.",
    )

    const session = await openWritten(output)
    expect(session.problems()).toEqual([])
    const times = session
      .listActive()
      .map(({ id, status, completedAt, warnings }) => [id, status, completedAt, warnings])
    expect(times.sort()).toEqual([
      // The draft: it has no changes on GitHub.
      [1, "done", MIGRATED_AT, []],
      [2, "done", "2026-04-02T09:00:00Z", []],
      [3, "done", MIGRATED_AT, []],
      // In a status that is not completed: no time, whatever it once was.
      [5, "in-progress", null, []],
      // Its only change belongs to another project (spec 18.3).
      [6, "done", MIGRATED_AT, []],
    ])
    const stored = await session.listStored("archive")
    expect(stored.ok && stored.data).toEqual([expect.objectContaining({ id: 4, status: "done", problem: null })])
    // napkid's own history is as it is for every imported issue: one revision, of the migration.
    const revisions = await session.listRevisions(2)
    expect(revisions.ok && revisions.data).toHaveLength(1)
    await session.close()
    expect(await readText(output, "000002.md")).toContain('completed_at: "2026-04-02T09:00:00Z"')
    expect(await readText(output, ".napkid/archive/000004.md")).toContain('completed_at: "2026-04-03T09:00:00Z"')
    expect(await readdir(join(output, ".napkid", "history", "000002"))).toEqual(["000001.json", "000001.md"])
    expect(JSON.parse(await readText(output, ".napkid/history/000002/000001.json"))).toMatchObject({
      revision: 1,
      timestamp: MIGRATED_AT,
      source: "external",
      events: [{ type: "issue_created" }],
    })

    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.history).toMatchObject({
      tried: true,
      events: 5,
      other_projects: 1,
      completion: {
        from_github: [
          { id: 2, source: "some-org/frontend#1", at: "2026-04-02T09:00:00Z" },
          { id: 4, source: "some-org/frontend#3", at: "2026-04-03T09:00:00Z" },
        ],
        from_migration: [
          { id: 1, source: "draft DI_1", reason: "draft" },
          { id: 3, source: "some-org/frontend#2", reason: "no change" },
          { id: 6, source: "some-org/frontend#5", reason: "no change" },
        ],
      },
      not_read: [],
    })
    expect(report.history.changes.map((one: { id: number; changes: unknown[] }) => [one.id, one.changes])).toEqual([
      [
        2,
        [
          { at: "2026-04-01T09:00:00Z", from: "Todo", to: "In progress" },
          { at: "2026-04-02T09:00:00Z", from: "In progress", to: "Done" },
        ],
      ],
      [4, [{ at: "2026-04-03T09:00:00Z", from: "Todo", to: "Done" }]],
      [
        5,
        [
          { at: "2026-04-04T09:00:00Z", from: "Todo", to: "Done" },
          { at: "2026-04-05T09:00:00Z", from: "Done", to: "In progress" },
        ],
      ],
    ])
    expect(report.warnings.fallback_times.completed_at.map((one: { id: number }) => one.id)).toEqual([1, 3, 6])
  })

  it("MIG-H: reads the changes of every issue over pages of items and of a long timeline", async () => {
    const long = [
      moved(1, "In progress"),
      moved(2, "Todo"),
      moved(3, "In progress"),
      moved(4, "Todo"),
      moved(5, "Done"),
    ]
    const items = [fakeIssue(1, { status: "O_done", statusChanges: long }), fakeIssue(2), fakeIssue(3)]
    const { code, output, github } = await runMigration(fakeProject(items), { github: { pageSize: 2 } })
    expect(code).toBe(0)
    expect(github.requests.filter((request) => request.name === "ProjectHistory")).toHaveLength(2)
    expect(github.requests.filter((request) => request.name === "IssueStatusChanges")).toHaveLength(2)
    const session = await openWritten(output)
    const first = await session.getIssue(1)
    expect(first.ok && first.data.completedAt).toBe("2026-04-05T09:00:00Z")
    await session.close()
  })

  it("migrates all the same when GitHub does not answer for the history, and names every issue it could not ask about (spec 8.6, 24.2)", async () => {
    const { code, out, err, output } = await runMigration(PAST, {
      github: {
        respond: (request) =>
          request.name === "ProjectHistory" ? ghOutput("", 1, "gh: Bad Gateway (HTTP 502)\n") : null,
      },
    })
    expect(err).toEqual([])
    expect(code).toBe(0)
    expect(out.slice(out.indexOf("Reading the history..."), out.indexOf("Writing workspace..."))).toEqual([
      "Reading the history...",
      "  0 changes of status",
      "  5 issues unavailable",
      "  0 of 5 completed issues have their time of completion from GitHub",
      "",
    ])
    expect(out).toContain(
      "  - The changes of status of 5 issues could not be read. The report names them, each with the reason.",
    )
    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    const reason = "GitHub could not be reached or did not answer (ProjectHistory)."
    expect(report.history.not_read).toHaveLength(5)
    expect(report.history.not_read[0]).toEqual({ id: 2, source: "some-org/frontend#1", reason })
    expect(report.history.completion.from_github).toEqual([])
    expect(report.history.completion.from_migration.map((one: { reason: string }) => one.reason)).toEqual([
      "draft",
      "issue not read",
      "issue not read",
      "issue not read",
      "issue not read",
    ])
    const session = await openWritten(output)
    expect(session.problems()).toEqual([])
    expect(session.listActive().every((issue) => issue.warnings.length === 0)).toBe(true)
    await session.close()
  })

  it("names one issue whose history GitHub answers with an error, and reads the others (spec 8.6)", async () => {
    const { code, out, output } = await runMigration(PAST, {
      github: { withoutHistory: { "PVTI_some-org/frontend_1": "Something went wrong." } },
    })
    expect(code).toBe(0)
    expect(out).toContain("  3 changes of status")
    expect(out).toContain("  1 issue unavailable")
    expect(out).toContain(
      "  - The changes of status of 1 issue could not be read. The report names it, with the reason.",
    )
    const text = await readText(output, ".napkid/import/migration-report.md")
    expect(text).toContain(
      "- Issues whose changes of status could not be read: 1\n  - 000002 (some-org/frontend#1): Something went wrong.\n",
    )
    const session = await openWritten(output)
    const first = await session.getIssue(2)
    expect(first.ok && first.data.completedAt).toBe(MIGRATED_AT)
    await session.close()
    expect(await readText(output, ".napkid/archive/000004.md")).toContain('completed_at: "2026-04-03T09:00:00Z"')
  })

  it("a dry run asks for the history too, and says of the times what a migration says (spec 6.6)", async () => {
    const real = await runMigration(PAST)
    const dry = await runMigration(PAST, { args: ["--dry-run"] })
    expect(dry.code).toBe(0)
    expect(dry.github.requests.filter((request) => request.name === "ProjectHistory")).toHaveLength(1)
    const warnings = (out: readonly string[]) => out.filter((line) => line.startsWith("  - "))
    expect(warnings(dry.out)).toEqual(warnings(real.out))
    expect(warnings(dry.out)).toEqual([
      "  - 3 of 5 issues in a completed status have the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.",
      "  - 1 archived issue has the time of the migration as the time of archiving: GitHub records none.",
    ])
    expect(dry.out).toContain("  5 changes of status")
    // A dry run writes no report: how many issues get a time from GitHub is said here or nowhere.
    expect(dry.out).toContain("  2 of 5 completed issues have their time of completion from GitHub")
    expect(await readdir(dry.parent)).toEqual([])
  })

  it("ends with 130 and creates nothing when the run is cancelled while the history is read (spec 22.4)", async () => {
    const controller = new AbortController()
    const { code, err, out, parent } = await runMigration(PAST, {
      signal: controller.signal,
      onRequest: (name) => {
        if (name === "ProjectHistory") {
          controller.abort()
        }
      },
    })
    expect(code).toBe(130)
    expect(err).toEqual(["CANCELLED: Cancelled."])
    expect(out).not.toContain("Writing workspace...")
    expect(await readdir(parent)).toEqual([])
  })

  it("ends a dry run with 130 too, and does not say what would be migrated, when it is cancelled while the history is read", async () => {
    const controller = new AbortController()
    const { code, err, out } = await runMigration(PAST, {
      args: ["--dry-run"],
      signal: controller.signal,
      onRequest: (name) => {
        if (name === "ProjectHistory") {
          controller.abort()
        }
      },
    })
    expect(code).toBe(130)
    expect(err).toEqual(["CANCELLED: Cancelled."])
    expect(out).not.toContain("Dry run: nothing was written.")
  })

  it("says one change as one", async () => {
    const { code, out } = await runMigration(
      fakeProject([fakeIssue(1, { status: "O_done", statusChanges: [moved(1, "Done")] })]),
      { args: ["--dry-run"] },
    )
    expect(code).toBe(0)
    expect(out).toContain("  1 change of status")
    expect(out).toContain("  1 of 1 completed issue has its time of completion from GitHub")
    expect(out).toContain("Warnings:        0")
  })

  it("ends with 130 as well when the GitHub CLI is ended with the run, in the middle of the question", async () => {
    const controller = new AbortController()
    const { code, err, parent } = await runMigration(PAST, {
      signal: controller.signal,
      wrapRunner: (runner) => async (args, options) => {
        if (args.join(" ").includes("query ProjectHistory")) {
          controller.abort()
          throw new MigratorError("GH_CANCELLED", "The request to the GitHub CLI was cancelled.")
        }
        return runner(args, options)
      },
    })
    expect(code).toBe(130)
    expect(err).toEqual(["CANCELLED: The request to the GitHub CLI was cancelled."])
    expect(await readdir(parent)).toEqual([])
  })
})

describe("napkid-migrate github --dry-run (spec 6.6)", () => {
  it("reads and maps everything, says what would be migrated, and creates nothing", async () => {
    const project = fakeProject([
      fakeIssue(1, { status: "O_doing", comments: [comment(1)] }),
      fakeIssue(2, { archived: true }),
      PULL_REQUEST,
    ])
    const { code, out, err, output, parent } = await runMigration(project, { args: ["--dry-run"] })
    expect(code).toBe(0)
    expect(err).toEqual([])
    expect(out.slice(out.indexOf("Dry run: nothing was written."))).toEqual([
      "Dry run: nothing was written.",
      "",
      `Would create: ${output}`,
      "",
      "Active issues:   1",
      "Archived issues: 1",
      "Updates:         1",
      "Attachments:     0",
      "Skipped items:   1",
      "Warnings:        3",
      "  - 1 pull request was skipped: pull requests are not migrated.",
      '  - 1 item had no status and got the default status, "Todo".',
      "  - 1 archived issue has the time of the migration as the time of archiving: GitHub records none.",
      "",
      "Every count was read in full from GitHub; none is an estimate.",
    ])
    expect(out).not.toContain("Writing workspace...")
    expect(await readdir(parent)).toEqual([])
  })

  it("stops where a real run stops: at an output that exists, before GitHub is asked anything", async () => {
    const parent = await workFolder()
    const { code, err, started } = await runArguments(["github", "--project", URL, "--output", parent, "--dry-run"])
    expect(code).toBe(1)
    expect(err[0]).toMatch(/^OUTPUT_UNUSABLE: Something is already at /)
    expect(started).toBe(false)
  })

  it("MIG-E: stops at several plausible status fields, names them, and creates no workspace", async () => {
    const select = (name: string) => ({
      id: `F_${name}`,
      name,
      dataType: "SINGLE_SELECT",
      options: [{ id: `${name}_1`, name: "Todo", color: "GRAY" }],
    })
    const project = fakeProject([fakeIssue(1)], { fields: [select("Dev status"), select("QA status")] })
    for (const args of [[], ["--dry-run"]]) {
      const { code, err, parent } = await runMigration(project, { args })
      expect(code).toBe(1)
      expect(err).toEqual([
        'MAPPING_NEEDED: Several fields of the project could be its status: "Dev status", "QA status". Name the one that is meant in a mapping file, as fields.status.',
      ])
      expect(await readdir(parent)).toEqual([])
    }
  })
})

const URL = "https://github.com/orgs/some-org/projects/12"

describe("napkid-migrate: the destination (spec 2.3, 6.5, 22)", () => {
  const project = fakeProject([fakeIssue(1), fakeIssue(2, { archived: true })])

  /** Runs against a path that was prepared, and expects everything around it to be as it was. */
  async function refusedAt(prepare: (output: string, parent: string) => Promise<unknown>) {
    const parent = await workFolder()
    const output = join(parent, "taken")
    await prepare(output, parent)
    const before = await filesIn(parent)
    const { code, err, started } = await runArguments(["github", "--project", URL, "--output", output])
    expect(await filesIn(parent)).toEqual(before)
    // Checked before anything is asked of GitHub (spec 6.5).
    expect(started).toBe(false)
    return { code, err, output, parent }
  }

  it("MIG-C: refuses an output folder that exists and is empty, and leaves it as it is", async () => {
    const { code, err, output } = await refusedAt((path) => mkdir(path))
    expect(code).toBe(1)
    expect(err).toEqual([
      `OUTPUT_UNUSABLE: Something is already at ${output}. The migrator creates the folder of a new workspace itself and never writes into one that exists.`,
    ])
    expect(await readdir(output)).toEqual([])
  })

  it("refuses a folder with content, a file, and a link at the path, also a link that leads nowhere", async () => {
    const cases: ((output: string, parent: string) => Promise<unknown>)[] = [
      async (output) => {
        await mkdir(output)
        await writeFile(join(output, "notes.txt"), "mine")
      },
      (output) => writeFile(output, "a file"),
      async (output, parent) => {
        await mkdir(join(parent, "elsewhere"))
        // A junction on Windows, where a symbolic link needs a privilege; a symbolic link elsewhere.
        await symlink(join(parent, "elsewhere"), output, "junction")
      },
      (output, parent) => symlink(join(parent, "nowhere"), output, "junction"),
    ]
    for (const prepare of cases) {
      const { code, err } = await refusedAt(prepare)
      expect(code).toBe(1)
      expect(err[0]).toMatch(/^OUTPUT_UNUSABLE: Something is already at /)
    }
  })

  it("refuses an output whose parent folder is not there, and creates no chain of folders", async () => {
    const parent = await workFolder()
    const output = join(parent, "missing", "workspace")
    const { code, err, started } = await runArguments(["github", "--project", URL, "--output", output])
    expect(code).toBe(1)
    expect(err).toEqual([
      `OUTPUT_UNUSABLE: ${join(parent, "missing")} is not a folder. The folder that the new workspace goes into must exist.`,
    ])
    expect(started).toBe(false)
    expect(await readdir(parent)).toEqual([])
  })

  it("fails and touches nothing when something appears at the path while the project is read (spec 22.1)", async () => {
    const { code, err, output } = await runMigration(project, {
      onRequest: async (name, path) => {
        if (name === "ProjectItems") {
          await mkdir(path)
          await writeFile(join(path, "theirs.txt"), "theirs")
        }
      },
    })
    expect(code).toBe(1)
    expect(err).toEqual([
      `OUTPUT_UNUSABLE: Something appeared at ${output} while the project was read. Nothing was written.`,
    ])
    expect(await filesIn(output)).toEqual(["theirs.txt"])
    expect(await readText(output, "theirs.txt")).toBe("theirs")
  })

  it("MIG-J: a write that fails during generation leaves no folder behind, and everything beside it as it was", async () => {
    for (const failing of [
      "000001.md",
      ".napkid/history/000001/000001.json",
      ".napkid/archive/000002.md",
      ".napkid/state.json",
    ]) {
      const failingFolder = (path: string): FileSystem =>
        createFaultFileSystem(createNodeFileSystem(path), {
          failures: [{ operation: "createExclusive", path: failing, reason: "disk-full" }],
        })
      const { code, err, out, parent } = await runMigration(project, {
        openFolder: failingFolder,
        prepare: (folder) => writeFile(join(folder, "beside.txt"), "untouched"),
      })
      expect(code, failing).toBe(1)
      expect(err, failing).toEqual([
        `WRITE_FAILED: The workspace could not be written. No space left on the disk: ${failing} What was written has been removed.`,
      ])
      expect(out.at(-1)).toBe("Writing workspace...")
      expect(await filesIn(parent), failing).toEqual(["beside.txt"])
      expect(await readText(parent, "beside.txt")).toBe("untouched")
    }
  })

  it("removes a workspace that was written and does not open as it should (spec 23)", async () => {
    // A disk that keeps something else than it was given: the first revision is then not the file.
    const lying = (path: string): FileSystem => {
      const real = createNodeFileSystem(path)
      return {
        ...real,
        createExclusive: (file, data) =>
          real.createExclusive(
            file,
            file === ".napkid/history/000001/000001.md" ? data.slice(0, data.length - 1) : data,
          ),
      }
    }
    const { code, err, out, parent } = await runMigration(project, { openFolder: lying })
    expect(code).toBe(1)
    expect(err).toEqual([
      "WORKSPACE_INVALID: The workspace was written and does not open as it should: issue 1 does not have a first revision that is its file. What was written has been removed.",
    ])
    expect(out.at(-1)).toBe("Validating workspace...")
    expect(await readdir(parent)).toEqual([])
  })

  it("leaves in place what it did not write, and says that the folder is no workspace (spec 22.3)", async () => {
    const intruded = (path: string): FileSystem => {
      const real = createNodeFileSystem(path)
      return {
        ...real,
        createExclusive: async (file, data) => {
          if (file === ".napkid/state.json") {
            // Another program puts a file into the folder while the workspace is written.
            await writeFile(join(path, "theirs.txt"), "theirs")
            await writeFile(join(path, ".napkid", "also-theirs.txt"), "theirs")
            throw new Error("the disk went away")
          }
          return real.createExclusive(file, data)
        },
      }
    }
    const { code, err, output } = await runMigration(project, { openFolder: intruded })
    expect(code).toBe(1)
    expect(err).toEqual([
      `WRITE_FAILED: The workspace could not be written. Something went wrong inside napkid. Nothing was changed by this operation. Not everything in ${output} could be removed; it is not a workspace.`,
    ])
    expect(await filesIn(output)).toEqual([".napkid/also-theirs.txt", "theirs.txt"])
  })

  it("removes the whole workspace when the report cannot be written: without it the migration is not done (spec 21.7)", async () => {
    const failing = (path: string): FileSystem =>
      createFaultFileSystem(createNodeFileSystem(path), {
        failures: [{ operation: "createExclusive", path: ".napkid/import/migration-report.json", reason: "disk-full" }],
      })
    const { code, err, out, parent } = await runMigration(project, { openFolder: failing })
    expect(code).toBe(1)
    expect(err).toEqual([
      "WRITE_FAILED: The workspace could not be written: No space left on the disk: .napkid/import/migration-report.json. What was written has been removed.",
    ])
    expect(out.at(-1)).toBe("Writing migration report...")
    expect(await readdir(parent)).toEqual([])
  })

  it("says so when what it wrote cannot be removed again, and never calls the folder a workspace", async () => {
    const stuck = (path: string): FileSystem => {
      const real = createNodeFileSystem(path)
      return createFaultFileSystem(real, {
        failures: [
          { operation: "createExclusive", path: ".napkid/state.json", reason: "disk-full" },
          { operation: "remove", path: "000001.md", reason: "busy" },
        ],
      })
    }
    const { code, err, output } = await runMigration(project, { openFolder: stuck })
    expect(code).toBe(1)
    expect(err).toEqual([
      `WRITE_FAILED: The workspace could not be written. No space left on the disk: .napkid/state.json Not everything in ${output} could be removed; it is not a workspace.`,
    ])
    expect(await filesIn(output)).toContain("000001.md")
    expect(await filesIn(output)).not.toContain(".napkid/config.yaml")
  })

  it("ends with 130 and removes what it wrote when the run is cancelled while it writes (spec 22.4)", async () => {
    const controller = new AbortController()
    const cancelling = (path: string): FileSystem => {
      const real = createNodeFileSystem(path)
      return {
        ...real,
        createExclusive: (file, data) => {
          if (file === ".napkid/state.json") {
            controller.abort()
          }
          return real.createExclusive(file, data)
        },
      }
    }
    const { code, err, out, parent } = await runMigration(project, {
      openFolder: cancelling,
      signal: controller.signal,
    })
    expect(code).toBe(130)
    expect(err).toEqual(["CANCELLED: Cancelled. What was written has been removed."])
    expect(out.at(-1)).toBe("Writing workspace...")
    expect(await readdir(parent)).toEqual([])
  })

  it("ends with 130 when the run was cancelled, also when what it was doing failed for a reason of its own", async () => {
    // Ctrl+C reaches gh too, which then ends by itself: the failure that comes back is not called a cancellation.
    const controller = new AbortController()
    const failing = (path: string): FileSystem => {
      const real = createNodeFileSystem(path)
      return {
        ...real,
        createExclusive: (file, data) => {
          if (file === ".napkid/state.json") {
            controller.abort()
            throw new FileSystemError("disk-full", file)
          }
          return real.createExclusive(file, data)
        },
      }
    }
    const { code, err, parent } = await runMigration(project, { openFolder: failing, signal: controller.signal })
    expect(code).toBe(130)
    expect(err).toEqual([
      "CANCELLED: The workspace could not be written. No space left on the disk: .napkid/state.json What was written has been removed.",
    ])
    expect(await readdir(parent)).toEqual([])
  })

  it("ends with 130 and creates nothing when the run is cancelled while the project is read", async () => {
    const controller = new AbortController()
    const { code, err, parent } = await runMigration(project, {
      signal: controller.signal,
      onRequest: (name) => {
        if (name === "ProjectFields") {
          controller.abort()
        }
      },
    })
    expect(code).toBe(130)
    expect(err).toEqual(["CANCELLED: Cancelled."])
    expect(await readdir(parent)).toEqual([])
  })
})

describe("napkid-migrate: waiting for GitHub (spec 8.5, 22.4)", () => {
  const project = fakeProject([fakeIssue(1, { status: "O_done" })])
  const limited = ghOutput("", 1, "gh: API rate limit exceeded for user ID 1. (HTTP 403)\n")
  const WAITING = "  Waiting 60 seconds before asking GitHub again..."

  it("says a wait that GitHub asks for, waits, and goes on", async () => {
    const pauses: number[] = []
    const { code, out, github } = await runMigration(project, {
      github: { respond: (request, count) => (request.name === "ProjectItems" && count === 1 ? limited : null) },
      sleep: async (milliseconds) => {
        pauses.push(milliseconds)
      },
    })
    expect(code).toBe(0)
    expect(pauses).toEqual([60_000])
    expect(out.slice(out.indexOf("Reading the project..."), out.indexOf("Resolving fields..."))).toEqual([
      "Reading the project...",
      WAITING,
      "Project: Project Alpha",
      "Found 1 project items.",
      "",
    ])
    expect(github.requests.filter((request) => request.name === "ProjectItems")).toHaveLength(2)
  })

  it("says it for the history as well, and nothing of the short pause after a failure that passes", async () => {
    const pauses: number[] = []
    const gone = ghOutput("", 1, "gh: Bad Gateway (HTTP 502)\n")
    const { code, out } = await runMigration(project, {
      github: {
        respond: (request, count) =>
          count > 1
            ? null
            : request.name === "ProjectHistory"
              ? limited
              : request.name === "ProjectItems"
                ? gone
                : null,
      },
      sleep: async (milliseconds) => {
        pauses.push(milliseconds)
      },
    })
    expect(code).toBe(0)
    expect(pauses).toEqual([1_000, 60_000])
    expect(out.filter((line) => line.includes("Waiting"))).toEqual([WAITING])
    expect(out.slice(out.indexOf("Reading the history..."), out.indexOf("Writing workspace..."))).toEqual([
      "Reading the history...",
      WAITING,
      "  0 changes of status",
      "  0 of 1 completed issue has its time of completion from GitHub",
      "",
    ])
  })

  it("ends with 130 when the run is cancelled during a wait, and asks GitHub nothing more", async () => {
    for (const asked of ["ProjectItems", "ProjectHistory"]) {
      const controller = new AbortController()
      const { code, err, parent, github } = await runMigration(project, {
        signal: controller.signal,
        github: { respond: (request) => (request.name === asked ? limited : null) },
        // The pause ends when the run is ended: that is what the pause of the program does.
        sleep: async () => {
          controller.abort()
        },
      })
      expect(code).toBe(130)
      expect(err).toEqual(["CANCELLED: Cancelled."])
      expect(github.requests.filter((request) => request.name === asked)).toHaveLength(1)
      expect(await readdir(parent)).toEqual([])
    }
  })
})

describe("napkid-migrate --verbose (spec 25)", () => {
  it("says every page that was read, every issue with where it goes, and every item that was skipped", async () => {
    const project = fakeProject([fakeIssue(1, { status: "O_doing" }), fakeIssue(2, { archived: true }), PULL_REQUEST])
    const quiet = await runMigration(project, { github: { pageSize: 2 } })
    const verbose = await runMigration(project, { github: { pageSize: 2 }, args: ["--verbose"] })
    expect(verbose.code).toBe(0)
    const more = verbose.out.filter((line) => !quiet.out.includes(line) && !line.startsWith("Workspace: "))
    expect(more).toEqual([
      "  2 / 3 items read",
      "  3 / 3 items read",
      "  2 / 2 issues asked",
      "  000001  in-progress  some-org/frontend#1",
      "  000002  archive  some-org/frontend#2",
      "  skipped  pull-request  PVTI_pr",
    ])
    // No issue is in a completed status: there is nothing to say about times of completion.
    expect(
      quiet.out.slice(quiet.out.indexOf("Reading the history..."), quiet.out.indexOf("Writing workspace...")),
    ).toEqual(["Reading the history...", "  0 changes of status", ""])
    // Nothing of an issue but where it is and what it is on GitHub: no title, no text.
    expect(verbose.out.join("\n")).not.toContain("Issue 1")
    expect(verbose.out.join("\n")).not.toContain("Body of")
  })
})

describe("napkid-migrate: its arguments (spec 6.3, 24.5)", () => {
  it("shows its usage and its version, and needs nothing for either", async () => {
    expect(await runArguments(["--help"])).toMatchObject({ code: 0, out: [USAGE], err: [], started: false })
    expect(await runArguments(["github", "--help"])).toMatchObject({ code: 0, out: [USAGE] })
    expect(await runArguments(["--version"])).toMatchObject({
      code: 0,
      out: [`napkid-migrate ${MIGRATOR_VERSION} (writes workspace format 1)`],
      err: [],
    })
    expect(MIGRATOR_VERSION).toBe(manifest.version)
  })

  it("ends with 2 for arguments it cannot use, says why, and starts nothing", async () => {
    const output = join(await workFolder(), "new")
    const cases: [string[], string][] = [
      [[], 'ARGUMENTS_INVALID: Say what to migrate from, as the first word: "github".'],
      [
        ["gitlab", "--project", URL, "--output", output],
        'ARGUMENTS_INVALID: Say what to migrate from, as the first word: "github".',
      ],
      [
        ["github", "extra", "--project", URL, "--output", output],
        'ARGUMENTS_INVALID: Say what to migrate from, as the first word: "github".',
      ],
      [["github", "--project", URL], "ARGUMENTS_INVALID: --project and --output are both needed."],
      [["github", "--output", output], "ARGUMENTS_INVALID: --project and --output are both needed."],
      [["github", "--project", URL, "--output", ""], "ARGUMENTS_INVALID: A path that is given must not be empty."],
      [
        ["github", "--project", URL, "--output", output, "--gh", " "],
        "ARGUMENTS_INVALID: A path that is given must not be empty.",
      ],
      [
        ["github", "--project", URL, "--output", output, "--attachments", "all"],
        'ARGUMENTS_INVALID: --attachments is one of download, links-only, skip; "all" is none of them.',
      ],
      [
        ["github", "--project", URL, "--output", output, "--attachments="],
        'ARGUMENTS_INVALID: --attachments is one of download, links-only, skip; "" is none of them.',
      ],
    ]
    for (const [args, message] of cases) {
      const { code, err, started } = await runArguments(args)
      expect(code, args.join(" ")).toBe(2)
      expect(err, args.join(" ")).toEqual([message, "", "Run napkid-migrate --help for the arguments."])
      expect(started).toBe(false)
    }
    const unknown = await runArguments(["github", "--project", URL, "--output", output, "--force"])
    expect(unknown.code).toBe(2)
    expect(unknown.err[0]).toMatch(/^ARGUMENTS_INVALID: .*--force/)
    const missing = await runArguments(["github", "--project"])
    expect(missing.code).toBe(2)
  })

  it("does not dress up a failure it does not know as one it does", async () => {
    const project = fakeProject([fakeIssue(1)])
    const broken = runMigration(project, {
      wrapRunner: () => async () => {
        throw new TypeError("a defect of the program")
      },
    })
    await expect(broken).rejects.toThrow("a defect of the program")
  })

  it("ends with 2 for an address that is no project, and for a mapping file that cannot be read or is not one", async () => {
    const output = join(await workFolder(), "new")
    const address = await runArguments(["github", "--project", "https://example.com/x", "--output", output])
    expect(address.code).toBe(2)
    expect(address.err[0]).toMatch(/^PROJECT_URL_INVALID: /)

    const unread = await runArguments(["github", "--project", URL, "--output", output, "--config", "nowhere.yaml"])
    expect(unread).toMatchObject({ code: 2, started: false })
    expect(unread.err[0]).toBe("ARGUMENTS_INVALID: The mapping file nowhere.yaml cannot be read.")

    const files = { "bad.yaml": "feilds: {}\n" }
    const bad = await runArguments(["github", "--project", URL, "--output", output, "--config", "bad.yaml"], files)
    expect(bad).toMatchObject({ code: 2, started: false })
    expect(bad.err).toEqual([
      'MAPPING_INVALID: The mapping file is not valid. Unknown: feilds. Unrecognized key: "feilds"',
    ])
  })

  it("ends with 1 when gh is not signed in or the project cannot be read, and with 2 when a mapping names what the project does not have", async () => {
    const project = fakeProject([fakeIssue(1)])
    const signedOut = await runMigration(project, {
      wrapRunner: (runner) => async (args, options) =>
        args[0] === "auth" ? ghOutput("", 1, "You are not logged into any GitHub hosts.") : runner(args, options),
    })
    expect(signedOut.code).toBe(1)
    expect(signedOut.err).toEqual([
      "GH_NOT_AUTHENTICATED: The GitHub CLI is not signed in to github.com. Run: gh auth login --hostname github.com",
    ])
    expect(await readdir(signedOut.parent)).toEqual([])

    const elsewhere = await runMigration(project, { url: "https://github.com/orgs/another-org/projects/12" })
    expect(elsewhere.code).toBe(1)
    expect(elsewhere.err[0]).toMatch(/^PROJECT_NOT_FOUND: /)
    expect(await readdir(elsewhere.parent)).toEqual([])

    const files = { "mapping.yaml": "fields:\n  status: Phase\n" }
    const named = await runMigration(project, { args: ["--config", "mapping.yaml"], files })
    expect(named.code).toBe(2)
    expect(named.err).toEqual([
      'MAPPING_INVALID: The mapping file names "Phase" as the status field (fields.status), and the project has no field of that name.',
    ])
    expect(await readdir(named.parent)).toEqual([])
  })
})
