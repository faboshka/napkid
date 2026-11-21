import {
  type BulkChangeResult,
  type ConfigIssue,
  type ConfigRevision,
  type ConfigRevisionInfo,
  type ConfigUsage,
  formatTimestamp,
  type IssueSummary,
  isValidTag,
  type MergeTagsRequest,
  MergeTagsRequestSchema,
  normalizeTags,
  type RenameTagRequest,
  RenameTagRequestSchema,
  type RestoreConfigRequest,
  RestoreConfigRequestSchema,
  type TagInfo,
  type UpdateConfigRequest,
  UpdateConfigRequestSchema,
  type UsageCount,
  type WorkspaceConfig,
  type WorkspaceProblem,
} from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import type { RevisionEvent } from "../history/revisions"
import { type IssueDocument, type IssueEdit, type IssueFields, parseIssueFile } from "../issues/issue-file"
import { parseIssueFileName } from "../issues/issue-id"
import { rankBetween, spreadRanks } from "../issues/rank"
import { type FileSystem, isFileSystemError, listIfPresent } from "../persistence/file-system"
import { contentHash } from "../persistence/hash"
import type { PlannedStep } from "../persistence/transaction"
import { type ConfigResult, readConfig } from "./config"
import { editConfig } from "./config-edit"
import {
  configSnapshotSteps,
  listConfigSnapshots,
  type NewConfigSnapshot,
  newestConfigSnapshotHash,
  readConfigSnapshot,
} from "./config-history"
import { readDrafts } from "./drafts"
import type { Environment } from "./environment"
import type { WorkspaceEvent } from "./events"
import type { LoadedIssue } from "./lifecycle"
import { issuePath, WORKSPACE_PATHS } from "./paths"
import { compareIssues } from "./scan"
import { readStoredIssue, storedIssuePath } from "./stored"

/** What the configuration operations need of the session they belong to. */
export interface ConfigurationContext {
  readonly fs: FileSystem
  readonly environment: Environment
  /** The configuration in effect, and the version of `config.yaml` it was read from. */
  config(): WorkspaceConfig
  version(): string
  /** What is wrong with `config.yaml` as it is on disk; empty while the file is the one in effect. */
  blocked(): readonly ConfigIssue[]
  /** Puts a configuration into effect. */
  adopt(config: WorkspaceConfig, version: string): void
  /** Keeps the configuration in effect and remembers why the file on disk cannot replace it. */
  reject(issues: readonly ConfigIssue[]): void
  /** Throws while the session cannot write: it has stopped, or an earlier change waits for a file. */
  assertWritable(): void
  isWritable(): boolean
  /** Brings the configuration and the index in line with what is on disk now. */
  reconcile(): Promise<void>
  /** Reads every active issue again: what they are judged against has changed. */
  rescan(): Promise<void>
  load(id: number): Promise<LoadedIssue>
  activeIssues(): IssueSummary[]
  /** The files in the root that cannot be managed. */
  problems(): readonly WorkspaceProblem[]
  columnOf(status: string, except: number | null): IssueSummary[]
  /** The edit with what a hand-written file still lacks, and with the time of the change when it is one. */
  completed(document: IssueDocument, mtimeMs: number, edit: IssueEdit, touch: boolean): IssueEdit
  edited(document: IssueDocument, edit: IssueEdit): IssueDocument
  /** The steps that write an issue file where it is, with a revision of source `migration`. */
  issueSteps(
    id: number,
    current: LoadedIssue,
    next: Uint8Array,
    events: readonly RevisionEvent[],
    path: string,
  ): Promise<PlannedStep[]>
  commit(operation: string, steps: PlannedStep[], ids: readonly number[], options: { progress: boolean }): Promise<void>
  /** Takes the new content of an active issue into the index and tells the listeners. */
  remember(document: IssueDocument): void
  emit(event: WorkspaceEvent): void
}

export interface Configuration {
  /** Records the configuration as it was found when the workspace opened, if its history lacks it. */
  start(): Promise<null>
  /**
   * Looks at `config.yaml` (spec 7.10). `rescan` says that the issues have to be judged again, and
   * `announce` that the listeners have something new to ask for.
   */
  lookAtFile(): Promise<{ rescan: boolean; announce: boolean }>
  /** The entry of the Problems view while the file on disk cannot be used. */
  problems(): WorkspaceProblem[]
  usage(): Promise<ConfigUsage>
  update(request: UpdateConfigRequest): Promise<BulkChangeResult>
  listRevisions(): Promise<ConfigRevisionInfo[]>
  getRevision(revision: number): Promise<ConfigRevision>
  restore(request: RestoreConfigRequest): Promise<BulkChangeResult>
  listTags(): Promise<TagInfo[]>
  renameTag(request: RenameTagRequest): Promise<BulkChangeResult>
  mergeTags(request: MergeTagsRequest): Promise<BulkChangeResult>
}

interface ConfigFile {
  readonly bytes: Uint8Array
  readonly hash: string
  readonly mtimeMs: number
}

/** What a bulk change looks at in an issue to decide whether it concerns it. */
type Probe = Pick<IssueFields, "status" | "priority" | "tags" | "completedAt">

/** What a bulk change does to one issue (spec 7.7). */
interface IssueChange {
  readonly status?: string
  readonly priority?: string | null
  readonly tags?: readonly string[]
  readonly completedAt?: string | null
  readonly events: readonly RevisionEvent[]
}
type Judge = (issue: Probe) => IssueChange | null

/** An issue file below `.napkid/archive/`, as far as it can be read. */
interface ArchivedFile {
  readonly path: string
  /** The issue, when the file is a usable one. */
  readonly loaded: LoadedIssue | null
  /** What the file says, when that much can be read: also of a file napkid cannot use. */
  readonly fields: IssueFields | null
}

interface Rewrite {
  readonly id: number
  readonly path: string
  readonly active: boolean
  readonly current: LoadedIssue
  readonly next: IssueDocument
  readonly events: readonly RevisionEvent[]
}

const NOTHING: BulkChangeResult = { rewritten: 0 }

function count(number: number, one: string, many: string): string {
  return `${number} ${number === 1 ? one : many}`
}

function quoted(values: readonly string[]): string {
  return values.map((value) => `"${value}"`).join(", ")
}

/**
 * The configuration of an open workspace (spec section 7): changing it, the changes to issue files
 * that go with a change, its history, and what another program did to `config.yaml`.
 */
export function createConfiguration(context: ConfigurationContext): Configuration {
  const { fs, environment } = context
  /** The version of the file that was last looked at. It differs from the one in effect while the file is refused. */
  let seen: string | null = context.version()

  function invalid(message: string, details?: unknown): never {
    throw new CoreError("VALIDATION_ERROR", message, details === undefined ? {} : { details })
  }

  async function readFile(): Promise<ConfigFile | null> {
    try {
      const stat = await fs.stat(WORKSPACE_PATHS.config)
      if (stat?.kind !== "file") {
        return null
      }
      const bytes = await fs.readFile(WORKSPACE_PATHS.config)
      return { bytes, hash: contentHash(bytes), mtimeMs: stat.mtimeMs }
    } catch (error) {
      if (isFileSystemError(error)) {
        return null
      }
      throw error
    }
  }

  /** A version that is not in the history yet: the file as another program, or an older napkid, left it. */
  async function found(file: ConfigFile): Promise<NewConfigSnapshot[]> {
    if ((await newestConfigSnapshotHash(fs)) === file.hash) {
      return []
    }
    return [{ bytes: file.bytes, timestampMs: Math.min(file.mtimeMs, environment.now()), source: "external" }]
  }

  /** Adds the file as it is to the history when it is not there (spec 7.10). The configuration works without it. */
  async function recordFound(file: ConfigFile): Promise<void> {
    if (!context.isWritable()) {
      return
    }
    try {
      const snapshots = await found(file)
      if (snapshots.length > 0) {
        const limit = context.config().configuration_history.max_revisions
        await context.commit(
          "Record the configuration as it was found",
          await configSnapshotSteps(fs, snapshots, limit),
          [],
          {
            progress: false,
          },
        )
      }
    } catch (error) {
      // The next change to the configuration records it first, so nothing is lost by waiting.
      environment.log("warn", `The configuration could not be added to its history: ${String(error)}`)
    }
  }

  async function start(): Promise<null> {
    const file = await readFile()
    if (file !== null && file.hash === context.version()) {
      await recordFound(file)
    }
    return null
  }

  async function lookAtFile(): Promise<{ rescan: boolean; announce: boolean }> {
    const file = await readFile()
    const hash = file?.hash ?? null
    if (hash === seen) {
      return { rescan: false, announce: false }
    }
    seen = hash
    const reading: ConfigResult =
      file === null
        ? { kind: "invalid", issues: [{ path: "", message: "The file is missing or cannot be read." }] }
        : readConfig(file.bytes)
    if (file === null || reading.kind !== "valid") {
      context.reject(
        reading.kind === "newer"
          ? [{ path: "schema_version", message: `It is written in format ${reading.version}, by a newer napkid.` }]
          : reading.kind === "invalid"
            ? reading.issues
            : [],
      )
      return { rescan: false, announce: true }
    }
    const rescan = JSON.stringify(reading.config) !== JSON.stringify(context.config())
    context.adopt(reading.config, reading.hash)
    await recordFound(file)
    return { rescan, announce: true }
  }

  function problems(): WorkspaceProblem[] {
    const issues = context.blocked()
    const first = issues[0]
    if (first === undefined) {
      return []
    }
    const where = first.path === "" ? "" : `${first.path}: `
    const more = issues.length === 1 ? "" : ` And ${count(issues.length - 1, "more fault", "more faults")}.`
    return [
      {
        path: WORKSPACE_PATHS.config,
        code: "config-invalid",
        message:
          "Another program changed the configuration into something napkid cannot use. The last valid " +
          `configuration stays in effect, and it cannot be changed in napkid until the file is put right. ${where}${first.message}${more}`,
      },
    ]
  }

  /** Refuses while the file on disk is not the configuration in effect (spec 7.10). */
  function assertEditable(): void {
    const issues = context.blocked()
    if (issues.length > 0) {
      throw new CoreError(
        "CONFIG_INVALID",
        "config.yaml was changed by another program and is not valid, so the configuration cannot be changed in napkid. Put the file right first.",
        { details: issues },
      )
    }
  }

  /** The file that a change is based on: the one on disk, which must be the one the user saw (INV-1). */
  async function basedOn(seenByUser: string): Promise<ConfigFile> {
    context.assertWritable()
    await context.reconcile()
    assertEditable()
    const file = await readFile()
    if (file === null || file.hash !== seenByUser || file.hash !== context.version()) {
      throw new CoreError(
        "CONFIG_CONFLICT",
        "The configuration was changed in the meantime, by napkid or by another program. Nothing was saved.",
        { details: { version: context.version() } },
      )
    }
    return file
  }

  async function readArchive(): Promise<ArchivedFile[]> {
    const files: ArchivedFile[] = []
    for (const entry of await listIfPresent(fs, WORKSPACE_PATHS.archive)) {
      const name = parseIssueFileName(entry.name)
      if ((name.kind !== "canonical" && name.kind !== "non-canonical") || entry.kind !== "file") {
        continue
      }
      const path = `${WORKSPACE_PATHS.archive}/${entry.name}`
      if (name.kind === "canonical") {
        const reading = await readStoredIssue(fs, "archive", name.id, context.config())
        if (reading.kind === "issue") {
          files.push({ path, loaded: reading, fields: reading.document.fields })
          continue
        }
      }
      // A file napkid cannot use is still looked at: a change that concerns it must not pass it by.
      let fields: IssueFields | null = null
      try {
        const parsed = parseIssueFile(await fs.readFile(path))
        fields = parsed.ok ? parsed.document.fields : null
      } catch (error) {
        if (!isFileSystemError(error)) {
          throw error
        }
      }
      files.push({ path, loaded: null, fields })
    }
    return files
  }

  function countUsage(archive: readonly ArchivedFile[]): ConfigUsage {
    const statuses: Record<string, UsageCount> = {}
    const priorities: Record<string, UsageCount> = {}
    const add = (into: Record<string, UsageCount>, id: string | null, place: keyof UsageCount): void => {
      if (id !== null) {
        const before = into[id] ?? { active: 0, archived: 0 }
        into[id] = { ...before, [place]: before[place] + 1 }
      }
    }
    for (const issue of context.activeIssues()) {
      add(statuses, issue.status, "active")
      add(priorities, issue.priority, "active")
    }
    for (const file of archive) {
      if (file.loaded !== null) {
        add(statuses, file.loaded.document.fields.status, "archived")
        add(priorities, file.loaded.document.fields.priority, "archived")
      }
    }
    return { statuses, priorities }
  }

  /**
   * New ranks for the active issues that a change moves into another column: at the top, in the order
   * they had on the board (spec 8.4). When no rank fits in front of the column, the whole column is
   * given new ranks, and the issues that were in it are rewritten too.
   */
  function ranksFor(moved: ReadonlyMap<number, string>): Map<number, string> {
    const order = new Map(context.config().statuses.options.map((option, position) => [option.id, position]))
    const summaries = new Map(context.activeIssues().map((issue) => [issue.id, issue]))
    const ranks = new Map<number, string>()
    for (const target of new Set(moved.values())) {
      const arriving = [...moved]
        .filter(([, status]) => status === target)
        .flatMap(([id]) => summaries.get(id) ?? [])
        .sort((a, b) => (order.get(a.status) ?? 0) - (order.get(b.status) ?? 0) || compareIssues(a, b))
      const column = context.columnOf(target, null).filter((issue) => !moved.has(issue.id))
      const fitted = new Map<number, string>()
      let upper = column.find((issue) => issue.rank !== null)?.rank ?? null
      for (const issue of arriving.toReversed()) {
        const rank = rankBetween(null, upper)
        if (rank === null) {
          break
        }
        fitted.set(issue.id, rank)
        upper = rank
      }
      if (fitted.size === arriving.length) {
        for (const [id, rank] of fitted) {
          ranks.set(id, rank)
        }
        continue
      }
      const spread = spreadRanks(arriving.length + column.length)
      ;[...arriving, ...column].forEach((issue, position) => {
        const rank = spread[position]
        if (rank !== undefined && rank !== issue.rank) {
          ranks.set(issue.id, rank)
        }
      })
    }
    return ranks
  }

  /**
   * Finds what a bulk change rewrites, and refuses the change as a whole when it cannot be done
   * completely (spec 7.7): a file that it concerns is one napkid cannot manage, or an issue that it
   * rewrites has unsaved text. The trash is not looked at.
   */
  async function plan(judge: Judge, archive: readonly ArchivedFile[], unsaved: readonly number[]): Promise<Rewrite[]> {
    const unmanaged: string[] = []
    for (const problem of context.problems()) {
      if (problem.path.includes("/")) {
        continue
      }
      try {
        const parsed = parseIssueFile(await fs.readFile(problem.path))
        if (parsed.ok && judge(parsed.document.fields) !== null) {
          unmanaged.push(problem.path)
        }
      } catch (error) {
        if (!isFileSystemError(error)) {
          throw error
        }
      }
    }
    for (const file of archive) {
      if (file.loaded === null && file.fields !== null && judge(file.fields) !== null) {
        unmanaged.push(file.path)
      }
    }
    if (unmanaged.length > 0) {
      invalid(
        `This change concerns ${count(unmanaged.length, "file", "files")} that napkid cannot manage: ${unmanaged.join(", ")}. ` +
          "Put them right first, or change them by hand. Nothing was changed.",
        { reason: "problems", paths: unmanaged },
      )
    }

    const changes = new Map<number, { current: LoadedIssue; change: IssueChange }>()
    for (const summary of context.activeIssues()) {
      if (judge(summary) === null) {
        continue
      }
      // What is on disk now decides, as for every change (INV-1).
      const current = await context.load(summary.id)
      const change = judge(current.document.fields)
      if (change !== null) {
        changes.set(summary.id, { current, change })
      }
    }
    const moved = new Map<number, string>()
    for (const [id, { change }] of changes) {
      if (change.status !== undefined) {
        moved.set(id, change.status)
      }
    }
    const ranks = ranksFor(moved)

    const rewrites: Rewrite[] = []
    for (const [id, rank] of ranks) {
      if (!changes.has(id)) {
        // An issue that was in the column before, and gets a new rank with it. Not an update of the issue.
        const current = await context.load(id)
        const from = current.document.fields.rank
        const next = context.edited(
          current.document,
          context.completed(current.document, current.mtimeMs, { rank }, false),
        )
        rewrites.push({
          id,
          path: issuePath(id),
          active: true,
          current,
          next,
          events: [{ type: "rank_changed", from, to: rank }],
        })
      }
    }
    const edit = (change: IssueChange, rank: string | undefined): IssueEdit => ({
      ...(change.status === undefined ? {} : { status: change.status }),
      ...(rank === undefined ? {} : { rank }),
      ...(change.priority === undefined ? {} : { priority: change.priority }),
      ...(change.tags === undefined ? {} : { tags: change.tags }),
      ...(change.completedAt === undefined ? {} : { completedAt: change.completedAt }),
    })
    for (const [id, { current, change }] of changes) {
      const { document, mtimeMs } = current
      const next = context.edited(document, context.completed(document, mtimeMs, edit(change, ranks.get(id)), true))
      rewrites.push({ id, path: issuePath(id), active: true, current, next, events: change.events })
    }
    for (const file of archive) {
      const change = file.loaded === null ? null : judge(file.loaded.document.fields)
      if (file.loaded !== null && change !== null) {
        // The rank of an archived issue is judged when it comes back (spec 8.8).
        const { document, mtimeMs } = file.loaded
        const next = context.edited(document, context.completed(document, mtimeMs, edit(change, undefined), true))
        const id = document.fields.id
        rewrites.push({
          id,
          path: storedIssuePath("archive", id),
          active: false,
          current: file.loaded,
          next,
          events: change.events,
        })
      }
    }

    const waiting = new Set([...unsaved, ...(await readDrafts(fs, environment.log)).map((draft) => draft.issueId)])
    const open = rewrites.map((rewrite) => rewrite.id).filter((id) => waiting.has(id))
    if (open.length > 0) {
      invalid(
        `This change rewrites ${count(open.length, "issue that has", "issues that have")} unsaved text: ${open.map((id) => `#${id}`).join(", ")}. ` +
          "Save or discard it first. Nothing was changed.",
        { reason: "unsaved", issues: open },
      )
    }
    return rewrites.sort((a, b) => Number(b.active) - Number(a.active) || a.id - b.id)
  }

  async function rewriteSteps(rewrites: readonly Rewrite[]): Promise<PlannedStep[]> {
    const steps: PlannedStep[] = []
    for (const rewrite of rewrites) {
      steps.push(
        ...(await context.issueSteps(rewrite.id, rewrite.current, rewrite.next.bytes, rewrite.events, rewrite.path)),
      )
    }
    return steps
  }

  async function usage(): Promise<ConfigUsage> {
    return countUsage(await readArchive())
  }

  /**
   * Puts another configuration into effect: the issue files that it concerns, `config.yaml`, and the
   * snapshot of it, in one transaction (spec 7.7).
   */
  async function apply(change: {
    readonly file: ConfigFile
    readonly next: WorkspaceConfig
    /** The bytes to write, or `null` to change the file in place. */
    readonly bytes: Uint8Array | null
    readonly statusReplacements: Readonly<Record<string, string>>
    readonly priorityReplacements: Readonly<Record<string, string | null>>
    /** A snapshot is restored as it is: what it lacks is the reason to refuse it, not a question. */
    readonly restoring: number | null
    readonly unsaved: readonly number[]
    readonly operation: string
  }): Promise<BulkChangeResult> {
    const { file, next } = change
    const current = context.config()
    let bytes = change.bytes
    if (bytes === null) {
      const edited = editConfig(file.bytes, next)
      if (!edited.ok) {
        throw new CoreError("CONFIG_INVALID", edited.message, { details: [{ path: "", message: edited.message }] })
      }
      bytes = edited.bytes
    }
    // Saving what is already there does nothing (spec 7.7).
    if (contentHash(bytes) === file.hash) {
      return NOTHING
    }

    const statusesAfter = new Map(next.statuses.options.map((option) => [option.id, option]))
    const statusesBefore = new Map(current.statuses.options.map((option) => [option.id, option]))
    const prioritiesAfter = new Set(next.priorities.options.map((option) => option.id))
    const archive = await readArchive()
    const used = countUsage(archive)
    const inUse = (counts: Readonly<Record<string, UsageCount>>, known: (id: string) => boolean): string[] =>
      Object.keys(counts).filter((id) => !known(id))

    if (change.restoring !== null) {
      // Spec 7.8: everything the issues carry has to exist in the snapshot.
      const statuses = inUse(used.statuses, (id) => statusesAfter.has(id))
      const priorities = inUse(used.priorities, (id) => prioritiesAfter.has(id))
      if (statuses.length + priorities.length > 0) {
        const lacking = [
          ...(statuses.length === 0
            ? []
            : [`the ${statuses.length === 1 ? "status" : "statuses"} ${quoted(statuses)}`]),
          ...(priorities.length === 0
            ? []
            : [`the ${priorities.length === 1 ? "priority" : "priorities"} ${quoted(priorities)}`]),
        ]
        invalid(
          `Version ${change.restoring} cannot be restored: issues carry ${lacking.join(" and ")}, which it does not have. Nothing was changed.`,
          { reason: "incompatible", statuses, priorities },
        )
      }
    }
    const deletedStatuses = inUse(used.statuses, (id) => statusesAfter.has(id) || !statusesBefore.has(id))
    const deletedPriorities = inUse(
      used.priorities,
      (id) => prioritiesAfter.has(id) || !current.priorities.options.some((option) => option.id === id),
    )
    const statusFor = new Map<string, string>()
    const priorityFor = new Map<string, string | null>()
    const needed: { statuses: string[]; priorities: string[] } = { statuses: [], priorities: [] }
    for (const id of deletedStatuses) {
      const replacement = change.statusReplacements[id]
      if (replacement !== undefined && statusesAfter.has(replacement)) {
        statusFor.set(id, replacement)
      } else {
        needed.statuses.push(id)
      }
    }
    for (const id of deletedPriorities) {
      const replacement = change.priorityReplacements[id]
      if (replacement === null || (replacement !== undefined && prioritiesAfter.has(replacement))) {
        priorityFor.set(id, replacement)
      } else {
        needed.priorities.push(id)
      }
    }
    if (needed.statuses.length + needed.priorities.length > 0) {
      invalid(
        "Issues carry a status or a priority that this change deletes. Choose what they get instead. Nothing was changed.",
        { reason: "replacement-needed", ...needed },
      )
    }

    const now = formatTimestamp(environment.now())
    const judge: Judge = (issue) => {
      const status = statusFor.get(issue.status) ?? issue.status
      const moved = status !== issue.status
      const from = statusesBefore.get(issue.status)?.category
      const to = statusesAfter.get(status)?.category
      const events: RevisionEvent[] = []
      let completedAt: string | null | undefined
      if (to !== undefined && (moved || (from !== undefined && from !== to))) {
        if (to === "active") {
          completedAt = issue.completedAt === null ? undefined : null
        } else if (issue.completedAt === null || (moved && from === "active")) {
          // Entering a completed status sets the time (spec 8.9). A status that only changes its
          // category keeps a time that is already there (spec 7.7).
          completedAt = now
        }
      }
      if (moved) {
        events.push({ type: "field_changed", field: "status", from: issue.status, to: status })
      } else if (completedAt !== undefined) {
        events.push({ type: "field_changed", field: "completed_at", from: issue.completedAt, to: completedAt })
      }
      const replaced = issue.priority !== null && priorityFor.has(issue.priority)
      const priority = replaced && issue.priority !== null ? (priorityFor.get(issue.priority) ?? null) : undefined
      if (priority !== undefined) {
        events.push({ type: "field_changed", field: "priority", from: issue.priority, to: priority })
      }
      if (events.length === 0) {
        return null
      }
      return {
        ...(moved ? { status } : {}),
        ...(completedAt === undefined ? {} : { completedAt }),
        ...(priority === undefined ? {} : { priority }),
        events,
      }
    }
    const touches =
      statusFor.size + priorityFor.size > 0 ||
      current.statuses.options.some((option) => {
        const after = statusesAfter.get(option.id)
        return after !== undefined && after.category !== option.category
      })
    const rewrites = touches ? await plan(judge, archive, change.unsaved) : []

    const snapshots = [
      ...(await found(file)),
      { bytes, timestampMs: environment.now(), source: "application" } satisfies NewConfigSnapshot,
    ]
    // The issue files come first. Should the change ever be given up half-way (spec 10.5), a status
    // that nothing carries any more is harmless; issues with a status that no longer exists are not.
    const steps: PlannedStep[] = [
      ...(await rewriteSteps(rewrites)),
      { op: "put", target: WORKSPACE_PATHS.config, data: bytes, before: file.hash },
      ...(await configSnapshotSteps(fs, snapshots, next.configuration_history.max_revisions)),
    ]
    const active = rewrites.filter((rewrite) => rewrite.active).map((rewrite) => rewrite.id)
    try {
      await context.commit(change.operation, steps, active, { progress: rewrites.length > 0 })
    } catch (error) {
      if (error instanceof CoreError && error.code === "ISSUE_CONFLICT") {
        throw new CoreError(
          "CONFIG_CONFLICT",
          `${error.message.replace(" Nothing was changed.", "")} Nothing was saved.`,
          {
            details: { version: context.version() },
          },
        )
      }
      throw error
    }
    seen = contentHash(bytes)
    context.adopt(next, seen)
    await context.rescan()
    if (rewrites.some((rewrite) => !rewrite.active)) {
      context.emit({ type: "stored-changed", location: "archive" })
    }
    context.emit({ type: "config-changed" })
    return { rewritten: rewrites.length }
  }

  async function update(input: UpdateConfigRequest): Promise<BulkChangeResult> {
    const parsed = UpdateConfigRequestSchema.safeParse(input)
    if (!parsed.success) {
      const issues = parsed.error.issues
        .filter((issue) => issue.path[0] === "config")
        .map((issue) => ({ path: issue.path.slice(1).join("."), message: issue.message }))
      const first = issues[0]
      if (first !== undefined) {
        throw new CoreError("CONFIG_INVALID", `The configuration is not valid. ${first.message}`, { details: issues })
      }
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    const request = parsed.data
    const file = await basedOn(request.seen)
    return apply({
      file,
      next: request.config,
      bytes: null,
      statusReplacements: request.statusReplacements,
      priorityReplacements: request.priorityReplacements,
      restoring: null,
      unsaved: request.unsaved,
      operation: "Change the configuration",
    })
  }

  async function listRevisions(): Promise<ConfigRevisionInfo[]> {
    const version = context.version()
    return (await listConfigSnapshots(fs)).map(({ contentHash: hash, ...info }) => ({
      ...info,
      current: hash === version && context.blocked().length === 0,
    }))
  }

  async function getRevision(revision: number): Promise<ConfigRevision> {
    const snapshot = Number.isSafeInteger(revision) && revision >= 1 ? await readConfigSnapshot(fs, revision) : null
    if (snapshot === null) {
      invalid(`The configuration has no version ${revision}.`)
    }
    const { contentHash: _hash, ...info } = snapshot.record
    const reading = readConfig(snapshot.bytes)
    return {
      ...info,
      current: contentHash(snapshot.bytes) === context.version() && context.blocked().length === 0,
      // A snapshot that is not valid UTF-8 is still shown, as far as it can be read.
      text: new TextDecoder().decode(snapshot.bytes),
      config: reading.kind === "valid" ? reading.config : null,
    }
  }

  async function restore(input: RestoreConfigRequest): Promise<BulkChangeResult> {
    const parsed = RestoreConfigRequestSchema.safeParse(input)
    if (!parsed.success) {
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    const request = parsed.data
    const file = await basedOn(request.seen)
    const snapshot = await readConfigSnapshot(fs, request.revision)
    if (snapshot === null) {
      invalid(`The configuration has no version ${request.revision}.`)
    }
    if (snapshot.record.damaged) {
      invalid(`Version ${request.revision} is damaged: its content is not what was recorded. It is not restored.`)
    }
    const reading = readConfig(snapshot.bytes)
    if (reading.kind !== "valid") {
      const why = reading.kind === "newer" ? "It was written by a newer napkid." : (reading.issues[0]?.message ?? "")
      invalid(`Version ${request.revision} is not a configuration this napkid can use. ${why}`.trim())
    }
    return apply({
      file,
      next: reading.config,
      bytes: snapshot.bytes,
      statusReplacements: {},
      priorityReplacements: {},
      restoring: request.revision,
      unsaved: request.unsaved,
      operation: `Restore version ${request.revision} of the configuration`,
    })
  }

  function countTags(archive: readonly ArchivedFile[]): Map<string, { active: number; archived: number }> {
    const tags = new Map<string, { active: number; archived: number }>()
    const add = (names: readonly string[], place: "active" | "archived"): void => {
      for (const tag of names) {
        const before = tags.get(tag) ?? { active: 0, archived: 0 }
        tags.set(tag, { ...before, [place]: before[place] + 1 })
      }
    }
    for (const issue of context.activeIssues()) {
      add(issue.tags, "active")
    }
    for (const file of archive) {
      if (file.loaded !== null) {
        add(file.loaded.document.fields.tags, "archived")
      }
    }
    return tags
  }

  async function listTags(): Promise<TagInfo[]> {
    return [...countTags(await readArchive())]
      .map(([tag, counts]) => ({ tag, ...counts }))
      .sort((a, b) => {
        // Without regard to case, so that tags which differ only by case stand together (spec 7.6).
        const [first, second] = [a.tag.toLowerCase(), b.tag.toLowerCase()]
        return first < second ? -1 : first > second ? 1 : a.tag < b.tag ? -1 : 1
      })
  }

  /** Puts one tag in the place of others, in every active and archived issue that carries one of them (spec 7.6). */
  async function replaceTags(
    from: readonly string[],
    to: string,
    unsaved: readonly number[],
    operation: string,
    renaming: boolean,
  ): Promise<BulkChangeResult> {
    context.assertWritable()
    if (context.config().fields.tags.mode === "off") {
      invalid('The field "tags" is switched off in this workspace.')
    }
    const target = to.trim()
    if (!isValidTag(target)) {
      invalid("A tag is 1 to 50 characters with no comma and no line break.")
    }
    const sources = new Set(from.filter((tag) => tag !== target))
    if (sources.size === 0) {
      return NOTHING
    }
    await context.reconcile()
    const archive = await readArchive()
    const known = countTags(archive)
    if (renaming && known.has(target)) {
      invalid(`The tag "${target}" is in use already. To put the two together, merge them.`, {
        reason: "tag-exists",
        tag: target,
      })
    }
    const judge: Judge = (issue) => {
      if (!issue.tags.some((tag) => sources.has(tag))) {
        return null
      }
      const tags = normalizeTags(issue.tags.map((tag) => (sources.has(tag) ? target : tag)))
      return { tags, events: [{ type: "field_changed", field: "tags", from: [...issue.tags], to: tags }] }
    }
    const rewrites = await plan(judge, archive, unsaved)
    if (rewrites.length === 0) {
      return NOTHING
    }
    const active = rewrites.filter((rewrite) => rewrite.active)
    await context.commit(
      operation,
      await rewriteSteps(rewrites),
      active.map((rewrite) => rewrite.id),
      { progress: true },
    )
    for (const rewrite of active) {
      context.remember(rewrite.next)
    }
    if (active.length < rewrites.length) {
      context.emit({ type: "stored-changed", location: "archive" })
    }
    return { rewritten: rewrites.length }
  }

  async function renameTag(input: RenameTagRequest): Promise<BulkChangeResult> {
    const parsed = RenameTagRequestSchema.safeParse(input)
    if (!parsed.success) {
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    const { from, to, unsaved } = parsed.data
    return replaceTags([from], to, unsaved, `Rename the tag "${from}"`, true)
  }

  async function mergeTags(input: MergeTagsRequest): Promise<BulkChangeResult> {
    const parsed = MergeTagsRequestSchema.safeParse(input)
    if (!parsed.success) {
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    const { from, into, unsaved } = parsed.data
    return replaceTags(from, into, unsaved, `Merge tags into "${into.trim()}"`, false)
  }

  return {
    start,
    lookAtFile,
    problems,
    usage,
    update,
    listRevisions,
    getRevision,
    restore,
    listTags,
    renameTag,
    mergeTags,
  }
}
