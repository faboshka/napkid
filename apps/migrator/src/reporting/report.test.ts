import { afterEach, describe, expect, it } from "vitest"
import { type AttachmentMode, withoutDownloads } from "../attachments/process.ts"
import { recordsChangesOf } from "../github/history.ts"
import type { ExtractedHistory, ExtractedProject } from "../github/types.ts"
import { mapConfiguration } from "../mapping/configuration.ts"
import { resolveFields } from "../mapping/fields.ts"
import { type Mapping, NO_MAPPING, parseMapping } from "../mapping/mapping-file.ts"
import { prepareIssues } from "../migration/issues.ts"
import {
  comment,
  DUE,
  draft,
  due,
  historyOf,
  issue,
  MIGRATED_AT,
  noChanges,
  PRIORITY,
  priority,
  projectOf,
  STATUS,
  status,
  statusChange,
} from "../test-support/extracted.ts"
import { fakeIssue, fakeProject, filesIn, readText, removeFolders, runMigration } from "../test-support/migration.ts"
import { buildReport, renderReport, sourceName } from "./report.ts"

afterEach(removeFolders)

function reportOf(
  project: ExtractedProject,
  mapping: Mapping = NO_MAPPING,
  mode: AttachmentMode = "links-only",
  read?: ExtractedHistory,
) {
  const fields = resolveFields(project.fields, mapping)
  const configuration = mapConfiguration(project.title, fields, mapping)
  // As a migration does it: GitHub is asked for the changes of the field it records them for.
  const history = recordsChangesOf(fields.status) ? (read ?? noChanges(project)) : null
  const prepared = prepareIssues(project, fields, configuration, MIGRATED_AT, history)
  const issues = withoutDownloads(prepared, mode === "skip" ? "skip" : "links-only")
  return buildReport({
    project,
    fields,
    configuration,
    issues,
    attachments: { mode, dryRun: mode === "download" },
    history,
    migratedAt: MIGRATED_AT,
    versions: { migrator: "9.9.9", workspaceSchema: 1, gh: "2.99.0" },
  })
}

const CRLF = `${String.fromCharCode(13)}\n`
const SIZE = { id: "F_size", name: "Size", dataType: "NUMBER", options: null }

const BUSY = projectOf(
  [
    issue(1, {
      title: `${"Long ".repeat(50)}title`,
      body: `Secret body${CRLF}<details>concealed</details>${CRLF}\`\`\`${CRLF}unfinished code`,
      labels: ["bug", "needs, comma"],
      fieldValues: [status("O_done"), priority("O_high"), due("2026-12-01")],
      comments: [
        comment(1, { author: null, body: "Secret comment" }),
        comment(2, { body: `Secret${CRLF}lines${CRLF}<!-- napkid:update:end -->` }),
      ],
    }),
    issue(2, { archived: true, fieldValues: [due("soon")] }, "some-org/backend"),
    draft(3, { createdAt: "long ago" }),
  ],
  {
    fields: [STATUS, PRIORITY, DUE, SIZE],
    skipped: [
      {
        projectItemId: "PVTI_pr",
        archived: false,
        reason: "pull-request",
        detail: "https://github.com/some-org/frontend/pull/9",
      },
      {
        projectItemId: "PVTI_hidden",
        archived: true,
        reason: "inaccessible",
        detail: "GitHub does not show this item.",
      },
      { projectItemId: "PVTI_new", archived: false, reason: "unsupported", detail: "Discussion" },
    ],
  },
)

describe("the migration report (spec 26)", () => {
  it("names an issue by where it comes from", () => {
    expect(sourceName(issue(7).source)).toBe("some-org/frontend#7")
    expect(sourceName(draft(3).source)).toBe("draft DI_3")
  })

  it("holds the source, the versions, the mappings, and the counts (spec 26.3)", () => {
    const report = reportOf(BUSY)
    expect(report).toMatchObject({
      format: 1,
      result: "completed with warnings",
      source: {
        project: "Project Alpha",
        url: "https://github.com/orgs/some-org/projects/12",
        id: "PVT_1",
        owner: "some-org",
        number: 12,
      },
      migrated_at: MIGRATED_AT,
      environment: { migrator: "9.9.9", workspace_schema: 1, gh: "2.99.0" },
      fields: {
        status: {
          field: "Status",
          default: "todo",
          statuses: [
            { github: "Todo", id: "todo", name: "Todo", category: "active", color: "#8893A4" },
            { github: "In progress", id: "in-progress", name: "In progress", category: "active", color: "#D6A13C" },
            { github: "Done", id: "done", name: "Done", category: "completed", color: "#399C75" },
          ],
        },
        priority: {
          field: "Priority",
          order: "recognized",
          priorities: [
            { github: "Low", id: "low", name: "Low", color: "#5086D8" },
            { github: "High", id: "high", name: "High", color: "#D35D5D" },
          ],
        },
        due_date: { field: "Target date" },
        not_mapped: [{ name: "Size", type: "NUMBER" }],
      },
      counts: {
        project_items: 6,
        issues: 2,
        draft_issues: 1,
        active: 2,
        archived: 1,
        comments: 2,
        pull_requests_skipped: 1,
        unreadable: 1,
        unsupported: 1,
      },
      attachments: { mode: "links-only", references: 0, downloaded: 0, failed: [], removed: 0, kept: 0 },
      history: { tried: true, events: 0, other_projects: 0, not_read: [], changes: [] },
    })
    // The draft has no usable time and so the time of the migration: it sorts last.
    expect(report.issues).toEqual([
      { id: 1, source: "some-org/frontend#1", archived: false },
      { id: 2, source: "some-org/backend#2", archived: true },
      { id: 3, source: "draft DI_3", archived: false },
    ])
  })

  it("lists every change that was made for napkid, with the issue it concerns (spec 16.3, 26.3)", () => {
    const { changes } = reportOf(BUSY)
    expect(changes).toEqual({
      names: [],
      titles: [{ id: 1, source: "some-org/frontend#1" }],
      labels: [{ id: 1, source: "some-org/frontend#1", from: "needs, comma", to: "needs comma" }],
      texts: [
        { id: 1, source: "some-org/frontend#1", where: "description", changes: ["line endings", "code fence closed"] },
        { id: 1, source: "some-org/frontend#1", where: "IC_2", changes: ["line endings", "marker line indented"] },
      ],
      raw_html: [{ id: 1, source: "some-org/frontend#1" }],
    })
  })

  it("says what is missing or was filled in, apart for each kind (spec 24.4, 26.3)", () => {
    const { warnings } = reportOf(BUSY)
    expect(warnings).toEqual({
      messages: [
        "1 pull request was skipped: pull requests are not migrated.",
        "1 item could not be read and was skipped.",
        "1 item is of a kind that is not supported and was skipped.",
        '2 items had no status and got the default status, "Todo".',
        "1 of 1 issue in a completed status has the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.",
        "1 archived issue has the time of the migration as the time of archiving: GitHub records none.",
        "1 time of creation or of the last change came in a form that could not be used: the time of the migration stands in.",
        "1 due date could not be used and was left out.",
        "1 comment has an author that GitHub no longer knows.",
      ],
      default_status: [
        { id: 2, source: "some-org/backend#2" },
        { id: 3, source: "draft DI_3" },
      ],
      fallback_times: {
        created_at: [{ id: 3, source: "draft DI_3" }],
        updated_at: [],
        completed_at: [{ id: 1, source: "some-org/frontend#1" }],
        archived_at: [{ id: 2, source: "some-org/backend#2" }],
      },
      unusable_due_dates: [{ id: 2, source: "some-org/backend#2", value: "soon" }],
      unknown_authors: [{ id: 1, source: "some-org/frontend#1", comments: 1 }],
      skipped: [
        {
          project_item_id: "PVTI_pr",
          reason: "pull-request",
          detail: "https://github.com/some-org/frontend/pull/9",
          archived: false,
        },
        {
          project_item_id: "PVTI_hidden",
          reason: "inaccessible",
          detail: "GitHub does not show this item.",
          archived: true,
        },
        { project_item_id: "PVTI_new", reason: "unsupported", detail: "Discussion", archived: false },
      ],
    })
  })

  it("has no warning for a migration that had nothing to fill in or leave out", () => {
    const report = reportOf(projectOf([issue(1, { fieldValues: [status("O_todo")] })]))
    expect(report.result).toBe("completed")
    expect(report.warnings.messages).toEqual([])
    expect(renderReport(report)).toContain("## Warnings\n\nNone.\n")
    expect(renderReport(report)).toContain("## Changes made for napkid\n\nNothing had to be changed.\n")
  })

  it("says plurals as plurals", () => {
    const items = [1, 2].map((number) => issue(number, { archived: true, fieldValues: [status("O_done")] }))
    const skipped = ["a", "b"].map((id) => ({
      projectItemId: id,
      archived: false,
      reason: "pull-request" as const,
      detail: "x",
    }))
    expect(reportOf(projectOf(items, { skipped })).warnings.messages).toEqual([
      "2 pull requests were skipped: pull requests are not migrated.",
      "2 of 2 issues in a completed status have the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.",
      "2 archived issues have the time of the migration as the time of archiving: GitHub records none.",
    ])
  })

  it("says what discovery left open, and what the order of the priorities is worth (spec 10.3, 13.2)", () => {
    const now = {
      ...PRIORITY,
      options: [
        { id: "O_high", name: "Now", color: "RED" },
        { id: "O_low", name: "Later", color: "BLUE" },
      ],
    }
    const second = { ...DUE, id: "F_due2", name: "Due date" }
    const { warnings, fields } = reportOf(projectOf([], { fields: [now, DUE, second] }))
    expect(fields.status).toMatchObject({ field: null, default: "backlog", statuses: [] })
    expect(warnings.messages).toEqual([
      'Several fields could be the due date: "Target date", "Due date". None was mapped. Name the one that is meant in a mapping file, as fields.due_date.',
      'The project has no status field: the workspace has napkid\'s own statuses, and every issue is in "Backlog".',
      "The order of the priorities is the order of the options on GitHub, which need not be an order of importance. A mapping file can give one, as priorities.order.",
    ])
  })

  it("renders as Markdown for a person: counts for what is common, lists for what is rare", () => {
    expect(renderReport(reportOf(BUSY))).toBe(
      [
        "# napkid migration report",
        "",
        "Source: Project Alpha (<https://github.com/orgs/some-org/projects/12>)",
        `Migrated at: ${MIGRATED_AT}`,
        "Written by: napkid-migrate 9.9.9, workspace format 1, GitHub CLI 2.99.0",
        "",
        "## Result",
        "",
        "Migration completed with warnings.",
        "",
        "- Project items found: 6",
        "- Issues imported: 2",
        "- Draft issues imported: 1",
        "- Active issues: 2",
        "- Archived issues: 1",
        "- Imported comments: 2",
        "- Skipped pull requests: 1",
        "- Items that could not be read: 1",
        "- Items of a kind that is not supported: 1",
        "",
        "## Fields",
        "",
        '- Status: "Status"',
        '  - "Todo" is `todo`, active, the default',
        '  - "In progress" is `in-progress`, active',
        '  - "Done" is `done`, completed',
        '- Priority: "Priority", from the lowest to the highest (recognized)',
        '  - "Low" is `low`',
        '  - "High" is `high`',
        '- Due date: "Target date"',
        '- Fields of the project that were not mapped: "Size"',
        "",
        "## Changes made for napkid",
        "",
        "- Titles made to fit; the whole title is kept in the frontmatter of the issue, under `github`: 1",
        "  - 000001 (some-org/frontend#1)",
        '- The label "needs, comma" became the tag "needs comma" (some-org/frontend#1).',
        "- Texts whose line endings became LF: 2. They read the same; migration-report.json lists each.",
        "- Texts with a code fence that was never closed, closed at their end: 1",
        "  - 000001 (some-org/frontend#1)",
        "- Texts with a line that napkid would read as one of its markers, put behind a space: 1",
        "  - 000001 (some-org/frontend#1)",
        "- Issues with raw HTML, which napkid shows as the text it is: 1",
        "",
        "## Attachments",
        "",
        "Nothing was downloaded: every reference to an upload of GitHub is kept as it is. napkid shows such an image as its address and does not fetch it.",
        "",
        "- Mode: links-only",
        "- References to uploads: 0",
        "- Downloaded: 0",
        "- Failed: 0",
        "- References removed: 0",
        "- References kept as they are: 0",
        "",
        "## Historical activity",
        "",
        "GitHub was asked for the changes of status of every issue in this project and has 0 changes on 0 issues. migration-report.json lists them by issue. None is written into the history of an issue: a napkid revision is a complete copy of the file, and GitHub has no such copy of the past. What a change gives is the time of completion, where the last change of an issue went to the status it has now. GitHub need not have every change. The workspace holds the current state of every issue and every comment that could be read, as napkid updates. No history was made up: the first revision of each issue records the file as the migration wrote it.",
        "",
        "- Changes of status read: 0",
        "- Changes of other projects on the same issues, left out: 0",
        "- Issues in a completed status: 1",
        "  - with the time of the change into that status, from GitHub: 0",
        "  - with the time of the migration, because GitHub has no change of status for it in this project: 1",
        "- Issues whose changes of status could not be read: 0",
        "",
        "## Configuration",
        "",
        "Automatic archiving is switched off, so that issues completed long ago stay on the board. It can be switched on in Settings.",
        "",
        "## Warnings",
        "",
        "- 1 pull request was skipped: pull requests are not migrated.",
        "- 1 item could not be read and was skipped.",
        "- 1 item is of a kind that is not supported and was skipped.",
        '- 2 items had no status and got the default status, "Todo".',
        "- 1 of 1 issue in a completed status has the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.",
        "- 1 archived issue has the time of the migration as the time of archiving: GitHub records none.",
        "- 1 time of creation or of the last change came in a form that could not be used: the time of the migration stands in.",
        "- 1 due date could not be used and was left out.",
        "- 1 comment has an author that GitHub no longer knows.",
        "",
        "Skipped items:",
        "",
        "- PVTI_pr (pull-request): https://github.com/some-org/frontend/pull/9",
        "- PVTI_hidden (inaccessible): GitHub does not show this item.",
        "- PVTI_new (unsupported): Discussion",
        "",
      ].join("\n"),
    )
  })

  it("shows the first twenty of a long list and says where the rest is", () => {
    const items = Array.from({ length: 25 }, (_, index) =>
      issue(
        1,
        { labels: ["a, b"], body: "```\nopen", fieldValues: [status("O_todo")] },
        `some-org/repo-${String(index).padStart(2, "0")}`,
      ),
    )
    const skipped = Array.from({ length: 22 }, (_, index) => ({
      projectItemId: `PVTI_${index}`,
      archived: false,
      reason: "pull-request" as const,
      detail: "x",
    }))
    const markdown = renderReport(reportOf(projectOf(items, { skipped })))
    expect(markdown).toContain("closed at their end: 25\n  - 000001 (some-org/repo-00#1)\n")
    expect(markdown).toContain(
      "  - 000020 (some-org/repo-19#1)\n  - and 5 more: all of them are in migration-report.json\n",
    )
    expect(markdown).not.toContain("000021")
    expect(markdown).toContain("- and 5 more labels: all of them are in migration-report.json\n")
    expect(markdown).toContain("- PVTI_19 (pull-request): x\n- and 2 more: all of them are in migration-report.json\n")
  })

  it("names changes of names, also of the workspace itself", () => {
    const long = {
      ...STATUS,
      options: [{ id: "O_todo", name: "A status with a name that is longer than napkid allows", color: "TEAL" }],
    }
    const report = reportOf(projectOf([], { fields: [long], title: "Two\nlines" }))
    expect(renderReport(report)).toContain(
      [
        '- The workspace name "Two\nlines" became "Two lines".',
        '- The status name "A status with a name that is longer than napkid allows" became "A status with a name that is longer than".',
        '- The color "TEAL" became "#8893A4".',
      ].join("\n"),
    )
  })
})

describe("the migration report: historical activity (spec 18.5, 24.4, 26.3)", () => {
  const item = (number: number) => `PVTI_some-org/frontend_${number}`
  const source = (number: number) => `some-org/frontend#${number}`
  const done = (number: number) => issue(number, { fieldValues: [status("O_done")] })
  const PAST = projectOf([
    done(1),
    done(2),
    done(3),
    done(4),
    issue(5, { fieldValues: [status("O_todo")] }),
    draft(6, { fieldValues: [status("O_done")] }),
  ])
  const READ = historyOf(
    {
      [item(1)]: [statusChange(1, "In progress"), statusChange(2, "Done", "In progress")],
      [item(2)]: [statusChange(3, "Finished")],
      [item(3)]: [],
      [item(5)]: [statusChange(4, "Todo", null)],
    },
    { [item(4)]: "GitHub did not answer." },
    7,
  )

  it("lists every change by its issue, and says for each completed issue where its time comes from", () => {
    const { history } = reportOf(PAST, NO_MAPPING, "links-only", READ)
    expect(history).toEqual({
      tried: true,
      events: 4,
      other_projects: 7,
      completion: {
        from_github: [{ id: 1, source: source(1), at: "2026-04-02T09:00:00Z" }],
        from_migration: [
          { id: 2, source: source(2), reason: "another name" },
          { id: 3, source: source(3), reason: "no change" },
          { id: 4, source: source(4), reason: "issue not read" },
          { id: 6, source: "draft DI_6", reason: "draft" },
        ],
      },
      not_read: [{ id: 4, source: source(4), reason: "GitHub did not answer." }],
      changes: [
        {
          id: 1,
          source: source(1),
          changes: [
            { at: "2026-04-01T09:00:00Z", from: "Todo", to: "In progress" },
            { at: "2026-04-02T09:00:00Z", from: "In progress", to: "Done" },
          ],
        },
        { id: 2, source: source(2), changes: [{ at: "2026-04-03T09:00:00Z", from: "Todo", to: "Finished" }] },
        { id: 5, source: source(5), changes: [{ at: "2026-04-04T09:00:00Z", from: null, to: "Todo" }] },
      ],
      note: expect.stringMatching(
        /^GitHub was asked for the changes of status of every issue in this project and has 4 changes on 3 issues\. .* No history was made up: /,
      ),
    })
  })

  it("warns of what could not be read and of every time that is the migration's, and of nothing else", () => {
    const report = reportOf(PAST, NO_MAPPING, "links-only", READ)
    expect(report.warnings.messages).toEqual([
      "The changes of status of 1 issue could not be read. The report names it, with the reason.",
      "4 of 5 issues in a completed status have the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.",
    ])
    expect(report.warnings.fallback_times.completed_at.map((one) => one.id)).toEqual([2, 3, 4, 6])

    const unread = historyOf(
      { [item(1)]: [statusChange(1, "Done")] },
      { [item(2)]: "a", [item(3)]: "b", [item(4)]: "c" },
    )
    expect(reportOf(PAST, NO_MAPPING, "links-only", unread).warnings.messages[0]).toBe(
      "The changes of status of 3 issues could not be read. The report names them, each with the reason.",
    )

    const whole = projectOf([done(1), issue(2, { fieldValues: [status("O_todo")] })])
    const all = reportOf(
      whole,
      NO_MAPPING,
      "links-only",
      historyOf({ [item(1)]: [statusChange(1, "Done")], [item(2)]: [] }),
    )
    expect(all.result).toBe("completed")
    expect(all.history.completion).toEqual({
      from_github: [{ id: 1, source: source(1), at: "2026-04-01T09:00:00Z" }],
      from_migration: [],
    })
    expect(all.history.note).toContain("has 1 change on 1 issue.")
  })

  it("renders the counts for a person, with a line for each reason that occurs", () => {
    const text = renderReport(reportOf(PAST, NO_MAPPING, "links-only", READ))
    const section = text.slice(text.indexOf("## Historical activity"), text.indexOf("## Configuration"))
    expect(section.split("\n").slice(3)).toEqual([
      "",
      "- Changes of status read: 4",
      "- Changes of other projects on the same issues, left out: 7",
      "- Issues in a completed status: 5",
      "  - with the time of the change into that status, from GitHub: 1",
      "  - with the time of the migration, because it is a draft issue, which has no changes of status on GitHub: 1",
      "  - with the time of the migration, because its changes of status could not be read: 1",
      "  - with the time of the migration, because GitHub has no change of status for it in this project: 1",
      "  - with the time of the migration, because its last change went to another name than its status has today: 1",
      "- Issues whose changes of status could not be read: 1",
      "  - 000004 (some-org/frontend#4): GitHub did not answer.",
      "",
      "",
    ])
    const broken = historyOf({ [item(1)]: [{ ...statusChange(1, "Done"), at: "soon" }] })
    expect(renderReport(reportOf(projectOf([done(1)]), NO_MAPPING, "links-only", broken))).toContain(
      "  - with the time of the migration, because one of its changes has a time that cannot be used: 1\n",
    )
  })

  it("shows the first twenty issues that could not be read and says where the rest is", () => {
    const many = Array.from({ length: 23 }, (_, index) =>
      issue(1, {}, `some-org/repo-${String(index).padStart(2, "0")}`),
    )
    const unread = Object.fromEntries(many.map((one) => [one.projectItemId, "GitHub did not answer."]))
    const text = renderReport(reportOf(projectOf(many), NO_MAPPING, "links-only", historyOf({}, unread)))
    expect(text).toContain(
      "- Issues whose changes of status could not be read: 23\n  - 000001 (some-org/repo-00#1): GitHub did not answer.\n",
    )
    expect(text).toContain(
      "  - 000020 (some-org/repo-19#1): GitHub did not answer.\n  - and 3 more: all of them are in migration-report.json\n",
    )
    expect(text).not.toContain("000021 (some-org/repo-20#1): GitHub did not answer.")
  })

  it("says that GitHub was not asked, and why, where its changes of status are those of another field", () => {
    const stage = { ...STATUS, id: "F_stage", name: "Stage" }
    const other = parseMapping("fields:\n  status: Stage\n")
    const staged = issue(1, { fieldValues: [{ kind: "single-select", fieldId: "F_stage", optionId: "O_done" }] })
    const report = reportOf(projectOf([staged], { fields: [STATUS, stage] }), other)
    expect(report.history).toEqual({
      tried: false,
      events: 0,
      other_projects: 0,
      completion: { from_github: [], from_migration: [{ id: 1, source: source(1), reason: "changes not read" }] },
      not_read: [],
      changes: [],
      note: 'Historical activity was not read: GitHub records the changes of the field "Status", and the statuses of this workspace come from the field "Stage". The workspace holds the current state of every issue and every comment that could be read, as napkid updates. No history was made up: the first revision of each issue records the file as the migration wrote it.',
    })
    expect(report.warnings.messages).toEqual([
      "1 issue is in a completed status. When the work was finished was not read from GitHub: the time of the migration stands in as the time of completion.",
    ])
    expect(renderReport(report)).toContain(`## Historical activity\n\n${report.history.note}\n\n## Configuration\n`)

    const none = reportOf(projectOf([issue(1)], { fields: [PRIORITY] }))
    expect(none.history).toMatchObject({
      tried: false,
      note: expect.stringMatching(
        /^Historical activity was not read: no field of the project gives the workspace its statuses, so a change of status on GitHub says nothing about an issue here\. The workspace holds /,
      ),
    })
  })
})

describe("the migration report: privacy and portability (spec 26.5, INV-12)", () => {
  it("holds no title and no text of an issue or a comment, and no login", () => {
    const written = JSON.stringify(reportOf(BUSY)) + renderReport(reportOf(BUSY))
    for (const secret of ["Secret", "concealed", "Long Long", "octocat", "unfinished code"]) {
      expect(written, secret).not.toContain(secret)
    }
  })

  it("is written into .napkid/import as two files that hold no path of the machine, and the workspace opens with them there", async () => {
    const project = fakeProject([fakeIssue(1, { status: "O_done" }), fakeIssue(2, { archived: true })])
    const { code, output, parent } = await runMigration(project)
    expect(code).toBe(0)
    expect((await filesIn(output)).filter((path) => path.startsWith(".napkid/import/"))).toEqual([
      ".napkid/import/migration-report.json",
      ".napkid/import/migration-report.md",
    ])
    const json = await readText(output, ".napkid/import/migration-report.json")
    const markdown = await readText(output, ".napkid/import/migration-report.md")
    expect(json.endsWith("}\n")).toBe(true)
    expect(JSON.parse(json)).toMatchObject({
      format: 1,
      result: "completed with warnings",
      migrated_at: MIGRATED_AT,
      environment: { workspace_schema: 1, gh: "0.0.0" },
      counts: { project_items: 2, active: 1, archived: 1 },
    })
    expect(markdown).toContain("# napkid migration report\n")
    for (const path of await filesIn(output)) {
      const content = await readText(output, path)
      expect(content, path).not.toContain(parent)
      expect(content, path).not.toContain(output)
    }
  })
})
