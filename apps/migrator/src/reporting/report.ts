import type { AttachmentMode, MigratedIssue } from "../attachments/process.ts"
import { referencesIn } from "../attachments/references.ts"
import { STATUS_FIELD } from "../github/history.ts"
import type { ExtractedHistory, ExtractedProject, GitHubSource } from "../github/types.ts"
import type { MappedConfiguration } from "../mapping/configuration.ts"
import type { FieldMapping } from "../mapping/fields.ts"
import type { Completion, FallbackTime } from "../migration/issues.ts"
import type { TextChange } from "../migration/text.ts"

// The report of a migration (migrator spec 26): what was migrated, what was changed so that napkid
// accepts it, and what is missing. It is written as JSON, which holds everything, and as Markdown,
// which a person reads. It names issues by where they come from and holds none of their text.

/** An issue as the report names it: its ID in the workspace, and what it is on GitHub. */
export interface IssueReference {
  readonly id: number
  readonly source: string
}

export interface MigrationReport {
  readonly format: 1
  readonly result: "completed" | "completed with warnings"
  readonly source: {
    readonly project: string
    readonly url: string
    readonly id: string
    readonly owner: string
    readonly number: number
  }
  readonly migrated_at: string
  readonly environment: { readonly migrator: string; readonly workspace_schema: number; readonly gh: string }
  readonly fields: {
    readonly status: {
      readonly field: string | null
      readonly default: string
      readonly statuses: readonly {
        readonly github: string
        readonly id: string
        readonly name: string
        readonly category: string
        readonly color: string
      }[]
    }
    readonly priority: {
      readonly field: string | null
      readonly order: string | null
      readonly priorities: readonly {
        readonly github: string
        readonly id: string
        readonly name: string
        readonly color: string
      }[]
    }
    readonly due_date: { readonly field: string | null }
    readonly not_mapped: readonly { readonly name: string; readonly type: string }[]
  }
  readonly counts: {
    readonly project_items: number
    readonly issues: number
    readonly draft_issues: number
    readonly active: number
    readonly archived: number
    readonly comments: number
    readonly pull_requests_skipped: number
    readonly unreadable: number
    readonly unsupported: number
  }
  readonly attachments: {
    readonly mode: AttachmentMode
    /** How often a description or a comment refers to an upload of GitHub. */
    readonly references: number
    readonly downloaded: number
    /** Uploads that could not be downloaded, each with its address and the reason. Their references stay. */
    readonly failed: readonly (IssueReference & { readonly address: string; readonly reason: string })[]
    /** References that were taken out of the text. */
    readonly removed: number
    /** References that are still the addresses they were. */
    readonly kept: number
    readonly note: string
  }
  readonly history: {
    /** Whether GitHub was asked for the changes of status of the issues. */
    readonly tried: boolean
    /** Changes of status in this project that were read. */
    readonly events: number
    /** Changes on the same timelines that belong to other projects, and were left out. */
    readonly other_projects: number
    /** The issues in a completed status, by where their time of completion comes from. */
    readonly completion: {
      readonly from_github: readonly (IssueReference & { readonly at: string })[]
      readonly from_migration: readonly (IssueReference & { readonly reason: Completion })[]
    }
    /** Issues whose changes could not be read, each with the reason. */
    readonly not_read: readonly (IssueReference & { readonly reason: string })[]
    /** Every change that was read, by issue, the oldest first. A status is null where there was none. */
    readonly changes: readonly (IssueReference & {
      readonly changes: readonly { readonly at: string; readonly from: string | null; readonly to: string | null }[]
    })[]
    readonly note: string
  }
  readonly changes: {
    readonly names: readonly { readonly what: string; readonly from: string; readonly to: string }[]
    readonly titles: readonly IssueReference[]
    readonly labels: readonly (IssueReference & { readonly from: string; readonly to: string | null })[]
    readonly texts: readonly (IssueReference & { readonly where: string; readonly changes: readonly TextChange[] })[]
    readonly raw_html: readonly IssueReference[]
  }
  readonly warnings: {
    readonly messages: readonly string[]
    readonly default_status: readonly IssueReference[]
    readonly fallback_times: Readonly<Record<FallbackTime, readonly IssueReference[]>>
    readonly unusable_due_dates: readonly (IssueReference & { readonly value: string })[]
    readonly unknown_authors: readonly (IssueReference & { readonly comments: number })[]
    readonly skipped: readonly {
      readonly project_item_id: string
      readonly reason: string
      readonly detail: string
      readonly archived: boolean
    }[]
  }
  readonly issues: readonly (IssueReference & { readonly archived: boolean })[]
}

export interface ReportInput {
  readonly project: ExtractedProject
  readonly fields: FieldMapping
  readonly configuration: MappedConfiguration
  readonly issues: readonly MigratedIssue[]
  /** The mode that was asked for, and whether this was a dry run, which fetches nothing. */
  readonly attachments: { readonly mode: AttachmentMode; readonly dryRun: boolean }
  /** What was read of the changes of status; null when GitHub was not asked for them. */
  readonly history: ExtractedHistory | null
  readonly migratedAt: string
  readonly versions: { readonly migrator: string; readonly workspaceSchema: number; readonly gh: string }
}

/** What an issue is on GitHub, in a few characters: `owner/repository#12`, or the ID of a draft. */
export function sourceName(source: GitHubSource): string {
  return source.kind === "issue" ? `${source.repository}#${source.number}` : `draft ${source.draftIssueId}`
}

function attachmentsNote(mode: AttachmentMode, dryRun: boolean, uploads: number): string {
  if (mode === "skip") {
    return "Nothing was downloaded, and every reference to an upload of GitHub was taken out of the text."
  }
  if (mode === "links-only") {
    return "Nothing was downloaded: every reference to an upload of GitHub is kept as it is. napkid shows such an image as its address and does not fetch it."
  }
  if (dryRun) {
    return `A dry run downloads nothing. A migration would ask GitHub for ${plural(uploads, "upload", "uploads")}.`
  }
  return "Uploads of GitHub were downloaded where GitHub hands them out without credentials, and are attachments of their issues now. A reference to an upload that could not be downloaded is kept as it is."
}
const HISTORY_HELD =
  "The workspace holds the current state of every issue and every comment that could be read, as napkid updates. No history was made up: the first revision of each issue records the file as the migration wrote it."

/** What the report says about the past: what was asked of GitHub, what became of it, and what was never asked (spec 18, 26.3). */
function historyNote(fields: FieldMapping, history: ExtractedHistory | null, events: number, issues: number): string {
  if (history === null) {
    const why =
      fields.status === null
        ? "no field of the project gives the workspace its statuses, so a change of status on GitHub says nothing about an issue here"
        : `GitHub records the changes of the field "${STATUS_FIELD}", and the statuses of this workspace come from the field "${fields.status.name}"`
    return `Historical activity was not read: ${why}. ${HISTORY_HELD}`
  }
  return `GitHub was asked for the changes of status of every issue in this project and has ${plural(events, "change", "changes")} on ${plural(issues, "issue", "issues")}. migration-report.json lists them by issue. None is written into the history of an issue: a napkid revision is a complete copy of the file, and GitHub has no such copy of the past. What a change gives is the time of completion, where the last change of an issue went to the status it has now. GitHub need not have every change. ${HISTORY_HELD}`
}

/** Why an issue in a completed status has the time of the migration as its time of completion. */
const WHY_NOT_FROM_GITHUB: Readonly<Record<Exclude<Completion, "change of status">, string>> = {
  "changes not read": "the changes of status were not read",
  draft: "it is a draft issue, which has no changes of status on GitHub",
  "issue not read": "its changes of status could not be read",
  "no change": "GitHub has no change of status for it in this project",
  "another name": "its last change went to another name than its status has today",
  "unusable time": "one of its changes has a time that cannot be used",
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** The addresses of the uploads an issue still refers to. */
function uploadsOf(one: MigratedIssue): string[] {
  return [one.issue.description, ...one.issue.updates.map((update) => update.text)]
    .flatMap(referencesIn)
    .flatMap((found) => (found.kind === "linked image" ? [found.url, found.target] : [found.url]))
}

export function buildReport(input: ReportInput): MigrationReport {
  const { project, fields, configuration, issues, migratedAt, versions, history } = input
  const reference = (one: MigratedIssue): IssueReference => ({ id: one.issue.id, source: sourceName(one.source) })
  const where = (test: (one: MigratedIssue) => boolean) => issues.filter(test).map(reference)
  const sum = (count: (one: MigratedIssue) => number) => issues.reduce((total, one) => total + count(one), 0)
  const failedDownloads = issues.flatMap((one) =>
    one.attachments.failed.map(({ url, reason }) => ({ ...reference(one), address: url, reason })),
  )
  const fallback = (time: FallbackTime) => where((one) => one.notes.fallbackTimes.includes(time))

  const skippedFor = (reason: string) => project.skipped.filter((item) => item.reason === reason).length
  const counts = {
    project_items: project.items.length + project.skipped.length,
    issues: issues.filter((one) => one.source.kind === "issue").length,
    draft_issues: issues.filter((one) => one.source.kind === "draft").length,
    active: issues.filter((one) => one.issue.archivedAt === null).length,
    archived: issues.filter((one) => one.issue.archivedAt !== null).length,
    comments: issues.reduce((sum, one) => sum + one.issue.updates.length, 0),
    pull_requests_skipped: skippedFor("pull-request"),
    unreadable: skippedFor("inaccessible"),
    unsupported: skippedFor("unsupported"),
  }

  const defaultStatus = where((one) => one.notes.defaultStatus)
  const fallbackTimes = {
    created_at: fallback("created_at"),
    updated_at: fallback("updated_at"),
    completed_at: fallback("completed_at"),
    archived_at: fallback("archived_at"),
  }
  const unusableDueDates = issues.flatMap((one) =>
    one.notes.unusableDueDate === null ? [] : [{ ...reference(one), value: one.notes.unusableDueDate }],
  )
  const unknownAuthors = issues.flatMap((one) =>
    one.notes.unknownAuthors === 0 ? [] : [{ ...reference(one), comments: one.notes.unknownAuthors }],
  )
  const changesByIssue = issues.flatMap((one) => {
    const changes = history?.changes.get(one.projectItemId) ?? []
    return changes.length === 0
      ? []
      : [{ ...reference(one), changes: changes.map(({ at, from, to }) => ({ at, from, to })) }]
  })
  const events = changesByIssue.reduce((total, one) => total + one.changes.length, 0)
  const completed = issues.filter((one) => one.notes.completion !== null)
  const fromGitHub = completed.flatMap((one) =>
    one.notes.completion === "change of status" && one.issue.completedAt !== null
      ? [{ ...reference(one), at: one.issue.completedAt }]
      : [],
  )
  const fromMigration = completed.flatMap((one) =>
    one.notes.completion === null || one.notes.completion === "change of status"
      ? []
      : [{ ...reference(one), reason: one.notes.completion }],
  )
  const notRead = issues.flatMap((one) => {
    const reason = history?.unread.get(one.projectItemId)
    return reason === undefined ? [] : [{ ...reference(one), reason }]
  })
  const standard = configuration.config.statuses.options.find(
    (option) => option.id === configuration.config.statuses.default,
  )

  const messages: string[] = [...fields.notes]
  const warn = (count: number, message: (count: number) => string) => {
    if (count > 0) {
      messages.push(message(count))
    }
  }
  warn(
    counts.pull_requests_skipped,
    (n) => `${plural(n, "pull request was", "pull requests were")} skipped: pull requests are not migrated.`,
  )
  warn(
    counts.unreadable,
    (n) => `${plural(n, "item", "items")} could not be read and ${n === 1 ? "was" : "were"} skipped.`,
  )
  warn(
    counts.unsupported,
    (n) =>
      `${plural(n, "item is", "items are")} of a kind that is not supported and ${n === 1 ? "was" : "were"} skipped.`,
  )
  warn(
    defaultStatus.length,
    (n) => `${plural(n, "item", "items")} had no status and got the default status, "${standard?.name ?? ""}".`,
  )
  if (fields.status === null) {
    messages.push(
      `The project has no status field: the workspace has napkid's own statuses, and every issue is in "${standard?.name ?? ""}".`,
    )
  }
  warn(notRead.length, (n) =>
    n === 1
      ? "The changes of status of 1 issue could not be read. The report names it, with the reason."
      : `The changes of status of ${n} issues could not be read. The report names them, each with the reason.`,
  )
  warn(fallbackTimes.completed_at.length, (n) =>
    history === null
      ? `${plural(n, "issue is", "issues are")} in a completed status. When the work was finished was not read from GitHub: the time of the migration stands in as the time of completion.`
      : `${n} of ${plural(completed.length, "issue", "issues")} in a completed status ${n === 1 ? "has" : "have"} the time of the migration as the time of completion: GitHub has no change of status that says when the work was finished. The report gives the reason for each.`,
  )
  warn(
    fallbackTimes.archived_at.length,
    (n) =>
      `${plural(n, "archived issue has", "archived issues have")} the time of the migration as the time of archiving: GitHub records none.`,
  )
  warn(
    fallbackTimes.created_at.length + fallbackTimes.updated_at.length,
    (n) =>
      `${plural(n, "time", "times")} of creation or of the last change came in a form that could not be used: the time of the migration stands in.`,
  )
  warn(
    unusableDueDates.length,
    (n) => `${plural(n, "due date", "due dates")} could not be used and ${n === 1 ? "was" : "were"} left out.`,
  )
  warn(
    unknownAuthors.reduce((sum, one) => sum + one.comments, 0),
    (n) => `${plural(n, "comment has", "comments have")} an author that GitHub no longer knows.`,
  )
  warn(
    failedDownloads.length,
    (n) =>
      `${plural(n, "upload", "uploads")} could not be downloaded. ${n === 1 ? "Its reference is" : "Their references are"} kept as ${n === 1 ? "it is" : "they are"}.`,
  )
  if (configuration.priorityOrder === "as on GitHub") {
    messages.push(
      "The order of the priorities is the order of the options on GitHub, which need not be an order of importance. A mapping file can give one, as priorities.order.",
    )
  }

  return {
    format: 1,
    result: messages.length === 0 ? "completed" : "completed with warnings",
    source: {
      project: project.title,
      url: project.url,
      id: project.id,
      owner: project.owner.login,
      number: project.number,
    },
    migrated_at: migratedAt,
    environment: { migrator: versions.migrator, workspace_schema: versions.workspaceSchema, gh: versions.gh },
    fields: {
      status: {
        field: fields.status?.name ?? null,
        default: configuration.config.statuses.default,
        statuses: configuration.statuses.map(({ githubName, id, name, category, color }) => ({
          github: githubName,
          id,
          name,
          category,
          color,
        })),
      },
      priority: {
        field: fields.priority?.name ?? null,
        order: configuration.priorityOrder,
        priorities: configuration.priorities.map(({ githubName, id, name, color }) => ({
          github: githubName,
          id,
          name,
          color,
        })),
      },
      due_date: { field: fields.dueDate?.name ?? null },
      not_mapped: fields.unmapped.map((field) => ({ name: field.name, type: field.dataType })),
    },
    counts,
    attachments: {
      mode: input.attachments.mode,
      references: sum((one) => one.attachments.references),
      downloaded: sum((one) => one.attachments.downloaded),
      failed: failedDownloads,
      removed: sum((one) => one.attachments.removed),
      kept: sum((one) => one.attachments.kept),
      note: attachmentsNote(
        input.attachments.mode,
        input.attachments.dryRun,
        // Each upload once for each issue that refers to it: what a migration would ask for.
        sum((one) => new Set(uploadsOf(one)).size),
      ),
    },
    history: {
      tried: history !== null,
      events,
      other_projects: history?.ofOtherProjects ?? 0,
      completion: { from_github: fromGitHub, from_migration: fromMigration },
      not_read: notRead,
      changes: changesByIssue,
      note: historyNote(fields, history, events, changesByIssue.length),
    },
    changes: {
      names: configuration.changes.map(({ what, from, to }) => ({ what, from, to })),
      titles: where((one) => one.notes.fullTitle !== null),
      labels: issues.flatMap((one) => one.notes.labels.map((label) => ({ ...reference(one), ...label }))),
      texts: issues.flatMap((one) => one.notes.texts.map((text) => ({ ...reference(one), ...text }))),
      raw_html: where((one) => one.notes.rawHtml),
    },
    warnings: {
      messages,
      default_status: defaultStatus,
      fallback_times: fallbackTimes,
      unusable_due_dates: unusableDueDates,
      unknown_authors: unknownAuthors,
      skipped: project.skipped.map(({ projectItemId, reason, detail, archived }) => ({
        project_item_id: projectItemId,
        reason,
        detail,
        archived,
      })),
    },
    issues: issues.map((one) => ({ ...reference(one), archived: one.issue.archivedAt !== null })),
  }
}

/** How many entries of a list the Markdown report shows; the JSON report has them all. */
const SHOWN = 20

function listed(references: readonly IssueReference[]): string[] {
  const lines = references.slice(0, SHOWN).map((one) => `  - ${String(one.id).padStart(6, "0")} (${one.source})`)
  const more = references.length - SHOWN
  return more > 0 ? [...lines, `  - and ${more} more: all of them are in migration-report.json`] : lines
}

/** The counts of the past, for a person: the changes are listed in the JSON report and counted here. */
function historyLines(history: MigrationReport["history"]): string[] {
  if (!history.tried) {
    return []
  }
  const { from_github: fromGitHub, from_migration: fromMigration } = history.completion
  const reasons = Object.entries(WHY_NOT_FROM_GITHUB).flatMap(([reason, sentence]) => {
    const count = fromMigration.filter((one) => one.reason === reason).length
    return count === 0 ? [] : [`  - with the time of the migration, because ${sentence}: ${count}`]
  })
  return [
    `- Changes of status read: ${history.events}`,
    `- Changes of other projects on the same issues, left out: ${history.other_projects}`,
    `- Issues in a completed status: ${fromGitHub.length + fromMigration.length}`,
    `  - with the time of the change into that status, from GitHub: ${fromGitHub.length}`,
    ...reasons,
    `- Issues whose changes of status could not be read: ${history.not_read.length}`,
    ...history.not_read
      .slice(0, SHOWN)
      .map((one) => `  - ${String(one.id).padStart(6, "0")} (${one.source}): ${one.reason}`),
    ...(history.not_read.length > SHOWN
      ? [`  - and ${history.not_read.length - SHOWN} more: all of them are in migration-report.json`]
      : []),
    "",
  ]
}

/** The report for a person. Line endings are counted here and listed in the JSON report (ADR 0030). */
export function renderReport(report: MigrationReport): string {
  const { counts, fields, changes, warnings } = report
  const lines: string[] = [
    "# napkid migration report",
    "",
    `Source: ${report.source.project} (<${report.source.url}>)`,
    `Migrated at: ${report.migrated_at}`,
    `Written by: napkid-migrate ${report.environment.migrator}, workspace format ${report.environment.workspace_schema}, GitHub CLI ${report.environment.gh}`,
    "",
    "## Result",
    "",
    `Migration ${report.result}.`,
    "",
    `- Project items found: ${counts.project_items}`,
    `- Issues imported: ${counts.issues}`,
    `- Draft issues imported: ${counts.draft_issues}`,
    `- Active issues: ${counts.active}`,
    `- Archived issues: ${counts.archived}`,
    `- Imported comments: ${counts.comments}`,
    `- Skipped pull requests: ${counts.pull_requests_skipped}`,
    `- Items that could not be read: ${counts.unreadable}`,
    `- Items of a kind that is not supported: ${counts.unsupported}`,
    "",
    "## Fields",
    "",
    `- Status: ${fields.status.field === null ? "no field of the project; the workspace has napkid's own statuses" : `"${fields.status.field}"`}`,
    ...fields.status.statuses.map(
      (status) =>
        `  - "${status.github}" is \`${status.id}\`, ${status.category}${status.id === fields.status.default ? ", the default" : ""}`,
    ),
    `- Priority: ${fields.priority.field === null ? "not mapped; the field is switched off" : `"${fields.priority.field}", from the lowest to the highest (${fields.priority.order})`}`,
    ...fields.priority.priorities.map((priority) => `  - "${priority.github}" is \`${priority.id}\``),
    `- Due date: ${fields.due_date.field === null ? "not mapped; the field is switched off" : `"${fields.due_date.field}"`}`,
    `- Fields of the project that were not mapped: ${fields.not_mapped.length === 0 ? "none" : fields.not_mapped.map((field) => `"${field.name}"`).join(", ")}`,
    "",
    "## Changes made for napkid",
    "",
  ]
  const count = (kind: TextChange) => changes.texts.filter((text) => text.changes.includes(kind))
  const rare = (kind: TextChange, sentence: string) => {
    const found = count(kind)
    if (found.length > 0) {
      lines.push(`- ${sentence}: ${found.length}`, ...listed(found))
    }
  }
  const before = lines.length
  for (const change of changes.names) {
    lines.push(`- The ${change.what} "${change.from}" became "${change.to}".`)
  }
  if (changes.titles.length > 0) {
    lines.push(
      `- Titles made to fit; the whole title is kept in the frontmatter of the issue, under \`github\`: ${changes.titles.length}`,
      ...listed(changes.titles),
    )
  }
  for (const label of changes.labels.slice(0, SHOWN)) {
    const became = label.to === null ? "was left out" : `became the tag "${label.to}"`
    lines.push(`- The label "${label.from}" ${became} (${label.source}).`)
  }
  if (changes.labels.length > SHOWN) {
    lines.push(`- and ${changes.labels.length - SHOWN} more labels: all of them are in migration-report.json`)
  }
  const endings = count("line endings").length
  if (endings > 0) {
    lines.push(
      `- Texts whose line endings became LF: ${endings}. They read the same; migration-report.json lists each.`,
    )
  }
  rare("code fence closed", "Texts with a code fence that was never closed, closed at their end")
  rare("marker line indented", "Texts with a line that napkid would read as one of its markers, put behind a space")
  rare("characters removed", "Texts with a character that no file can hold, removed")
  if (changes.raw_html.length > 0) {
    lines.push(`- Issues with raw HTML, which napkid shows as the text it is: ${changes.raw_html.length}`)
  }
  if (lines.length === before) {
    lines.push("Nothing had to be changed.")
  }
  lines.push(
    "",
    "## Attachments",
    "",
    report.attachments.note,
    "",
    `- Mode: ${report.attachments.mode}`,
    `- References to uploads: ${report.attachments.references}`,
    `- Downloaded: ${report.attachments.downloaded}`,
    `- Failed: ${report.attachments.failed.length}`,
    `- References removed: ${report.attachments.removed}`,
    `- References kept as they are: ${report.attachments.kept}`,
    ...report.attachments.failed
      .slice(0, SHOWN)
      .map((one) => `  - ${String(one.id).padStart(6, "0")} (${one.source}): ${one.address}: ${one.reason}`),
    ...(report.attachments.failed.length > SHOWN
      ? [`  - and ${report.attachments.failed.length - SHOWN} more: all of them are in migration-report.json`]
      : []),
    "",
    "## Historical activity",
    "",
    report.history.note,
    "",
    ...historyLines(report.history),
    "## Configuration",
    "",
    "Automatic archiving is switched off, so that issues completed long ago stay on the board. It can be switched on in Settings.",
    "",
    "## Warnings",
    "",
    ...(warnings.messages.length === 0 ? ["None."] : warnings.messages.map((message) => `- ${message}`)),
  )
  if (warnings.skipped.length > 0) {
    lines.push("", "Skipped items:", "")
    for (const item of warnings.skipped.slice(0, SHOWN)) {
      lines.push(`- ${item.project_item_id} (${item.reason}): ${item.detail}`)
    }
    if (warnings.skipped.length > SHOWN) {
      lines.push(`- and ${warnings.skipped.length - SHOWN} more: all of them are in migration-report.json`)
    }
  }
  return `${lines.join("\n")}\n`
}
