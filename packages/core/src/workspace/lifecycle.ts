import {
  type ArchiveCompletedRequest,
  ArchiveCompletedRequestSchema,
  type ArchiveCompletedResult,
  type EmptyTrashResult,
  formatTimestamp,
  type IssueDetail,
  type IssueSummary,
  type ReturnIssueRequest,
  ReturnIssueRequestSchema,
  type StoredIssue,
  type StoredIssueDetail,
  type StoredIssueRequest,
  StoredIssueRequestSchema,
  type StoredLocation,
  StoredLocationSchema,
  type TrashIssueRequest,
  TrashIssueRequestSchema,
  type TrashUsage,
  type WorkspaceConfig,
} from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import { type RevisionEvent, type RevisionSource, revisionCount } from "../history/revisions"
import { attachmentDirectory } from "../issues/attachment-names"
import { isDueForArchive } from "../issues/auto-archive"
import { issueWarnings } from "../issues/classify"
import type { IssueDocument, IssueEdit } from "../issues/issue-file"
import { type Placement, placeInColumn } from "../issues/placement"
import type { FileSystem } from "../persistence/file-system"
import type { PlannedStep } from "../persistence/transaction"
import { attachmentNamesIn } from "./attachments"
import { readDrafts } from "./drafts"
import type { Environment } from "./environment"
import type { WorkspaceEvent } from "./events"
import { issuePath } from "./paths"
import { describeIssue, findDuplicate, summarize } from "./scan"
import {
  attachmentMoveSteps,
  deletionSteps,
  listStoredIssues,
  readStoredIssue,
  storedAttachmentDirectory,
  storedIssuePath,
  trashedIds,
  trashUsage,
} from "./stored"

export interface LoadedIssue {
  readonly document: IssueDocument
  readonly mtimeMs: number
}

/** An issue file that changes its place in the same transaction that changes its content (spec 8.7). */
export interface Relocation {
  readonly from: string
  readonly to: string
  /** What goes with the file, between its move and the revision that records it: the attachment folder. */
  readonly between: readonly PlannedStep[]
}

/** New ranks for other issues of a column, when the one that comes back cannot keep its own (spec 8.4). */
export interface RankChanges {
  readonly ids: readonly number[]
  readonly steps: readonly PlannedStep[]
  /** Brings the index in line once the steps are committed. */
  remember(): void
}

/** What the lifecycle operations need of the session they belong to. */
export interface LifecycleContext {
  readonly fs: FileSystem
  readonly environment: Environment
  /** The configuration in effect now. It can change while the workspace is open (spec 7.7). */
  config(): WorkspaceConfig
  /** Throws while the session cannot write: it has stopped, or an earlier change waits for a file. */
  assertWritable(): void
  isWritable(): boolean
  /** Reads an active issue from disk, as every change does. Throws when it is not a usable one. */
  load(id: number): Promise<LoadedIssue>
  activeIssues(): IssueSummary[]
  columnOf(status: string, except: number | null): IssueSummary[]
  categoryOf(status: string): "active" | "completed" | undefined
  completionFor(document: IssueDocument, status: string): Pick<IssueEdit, "completedAt">
  /** The edit with the time of the change, and with what a hand-written file still lacks (spec 6.7). */
  completed(document: IssueDocument, mtimeMs: number, edit: IssueEdit): IssueEdit
  edited(document: IssueDocument, edit: IssueEdit): IssueDocument
  issueSteps(
    id: number,
    current: LoadedIssue,
    next: Uint8Array,
    events: readonly RevisionEvent[],
    source: RevisionSource,
    relocation: Relocation,
  ): Promise<PlannedStep[]>
  rankChanges(others: ReadonlyMap<number, string>): Promise<RankChanges>
  commit(operation: string, steps: PlannedStep[], ids: readonly number[]): Promise<void>
  /** Takes an issue that came back into the index and tells the listeners. */
  adopt(document: IssueDocument): Promise<IssueDetail>
  /** Takes an issue that left the board out of the index and tells the listeners. */
  forget(id: number): void
  emit(event: WorkspaceEvent): void
}

export interface Lifecycle {
  archive(id: number, source?: RevisionSource): Promise<null>
  unarchive(request: ReturnIssueRequest): Promise<IssueDetail>
  trash(request: TrashIssueRequest): Promise<null>
  restoreFromTrash(request: ReturnIssueRequest): Promise<IssueDetail>
  deletePermanently(id: number): Promise<null>
  emptyTrash(): Promise<EmptyTrashResult>
  list(location: StoredLocation): Promise<StoredIssue[]>
  get(request: StoredIssueRequest): Promise<StoredIssueDetail>
  usage(): Promise<TrashUsage>
  archiveCompleted(request: ArchiveCompletedRequest): Promise<ArchiveCompletedResult>
}

const PLACE_NAMES: Readonly<Record<StoredLocation, string>> = { archive: "the archive", trash: "the trash" }

/**
 * Archive and trash (spec 8.7 to 8.11). Every transition is one transaction: the issue file is written
 * at its new place with its lifecycle times, removed at the old one, its attachment folder moves with
 * it, and a revision records it. The history stays where it is.
 */
export function createLifecycle(context: LifecycleContext): Lifecycle {
  const { fs, environment } = context

  function invalid(message: string, details?: unknown): never {
    throw new CoreError("VALIDATION_ERROR", message, details === undefined ? {} : { details })
  }

  /** An archived or trashed issue as it is on disk, or the reason it cannot be used (spec 8.8, 8.10). */
  async function loadStored(location: StoredLocation, id: number): Promise<LoadedIssue> {
    const reading = await readStoredIssue(fs, location, id, context.config())
    if (reading.kind === "missing") {
      throw new CoreError("ISSUE_NOT_FOUND", `Issue ${id} is not in ${PLACE_NAMES[location]}.`)
    }
    if (reading.kind === "problem") {
      // Reported, and left exactly as it is: nothing in these folders is repaired by the app.
      throw new CoreError(
        "ISSUE_READ_ONLY",
        `Issue ${id} in ${PLACE_NAMES[location]} cannot be used. ${reading.problem.message}`,
        { details: reading.problem },
      )
    }
    return reading
  }

  /** Takes an issue off the board, or from the archive into the trash. */
  async function sendAway(
    id: number,
    from: "board" | "archive",
    to: StoredLocation,
    source: RevisionSource,
  ): Promise<null> {
    context.assertWritable()
    const current = from === "board" ? await context.load(id) : await loadStored(from, id)
    const target = storedIssuePath(to, id)
    if ((await fs.stat(target)) !== null) {
      throw new CoreError(
        "INVALID_PATH",
        `"${target}" already exists, so issue ${id} cannot go to ${PLACE_NAMES[to]}. Nothing was changed.`,
        { details: { path: target } },
      )
    }
    const now = formatTimestamp(environment.now())
    const { document, mtimeMs } = current
    const next = context.edited(
      document,
      context.completed(document, mtimeMs, to === "archive" ? { archivedAt: now } : { trashedAt: now }),
    )
    const steps = await context.issueSteps(
      id,
      current,
      next.bytes,
      [{ type: to === "archive" ? "archived" : "trashed" }],
      source,
      {
        from: from === "board" ? issuePath(id) : storedIssuePath(from, id),
        to: target,
        between: await attachmentMoveSteps(
          fs,
          from === "board" ? attachmentDirectory(id) : storedAttachmentDirectory(from, id),
          storedAttachmentDirectory(to, id),
        ),
      },
    )
    await context.commit(to === "archive" ? `Archive issue ${id}` : `Move issue ${id} to the trash`, steps, [id])
    if (from === "board") {
      context.forget(id)
    } else {
      context.emit({ type: "stored-changed", location: from })
    }
    context.emit({ type: "stored-changed", location: to })
    return null
  }

  /**
   * Brings an issue back to the board. Everything is judged first, and the issue stays where it is
   * until the move can be committed (spec 8.10).
   */
  async function bringBack(input: ReturnIssueRequest, from: StoredLocation): Promise<IssueDetail> {
    const parsed = ReturnIssueRequestSchema.safeParse(input)
    if (!parsed.success) {
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    const request = parsed.data
    const { id } = request
    context.assertWritable()
    const current = await loadStored(from, id)
    const { document, mtimeMs } = current
    const { fields } = document

    const other = await findDuplicate(fs, id, storedIssuePath(from, id))
    if (other !== null) {
      invalid(`Issue ${id} exists more than once: also as "${other}". Nothing was moved, and nothing is overwritten.`)
    }

    // The status is kept through every move. Only one that no longer exists is replaced, by the user.
    const status = context.categoryOf(fields.status) !== undefined ? fields.status : request.status
    if (status === undefined || context.categoryOf(status) === undefined) {
      invalid(
        `The status "${status ?? fields.status}" of issue ${id} is not a status of this workspace. Choose one to bring the issue back with.`,
        { field: "status", value: status ?? fields.status },
      )
    }
    const known = (priority: string | null): boolean =>
      priority === null || context.config().priorities.options.some((option) => option.id === priority)
    // A field that is switched off is not judged and not touched.
    const keepsPriority = context.config().fields.priority.mode === "off" || known(fields.priority)
    const priority = keepsPriority ? fields.priority : request.priority
    if (priority === undefined || !(keepsPriority || known(priority))) {
      invalid(
        `The priority "${priority ?? fields.priority}" of issue ${id} is not a priority of this workspace. Choose one, or none.`,
        { field: "priority", value: priority ?? fields.priority },
      )
    }

    // The rank is kept when it is a rank and nothing in the column has it (spec 8.7); otherwise the top.
    const column = context.columnOf(status, null)
    const keepsRank = fields.rank !== null && !column.some((issue) => issue.rank === fields.rank)
    const placement: Placement | null = keepsRank ? null : placeInColumn(column, 0)

    const now = formatTimestamp(environment.now())
    const edit: IssueEdit = {
      ...(from === "archive"
        ? { archivedAt: null, unarchivedAt: now }
        : { trashedAt: null, archivedAt: null, restoredAt: now }),
      ...(status === fields.status ? {} : { status, ...context.completionFor(document, status) }),
      ...(priority === fields.priority ? {} : { priority }),
      ...(placement === null ? {} : { rank: placement.rank }),
    }
    const events: RevisionEvent[] = [{ type: from === "archive" ? "unarchived" : "restored_from_trash" }]
    if (status !== fields.status) {
      events.push({ type: "field_changed", field: "status", from: fields.status, to: status })
    }
    if (priority !== fields.priority) {
      events.push({ type: "field_changed", field: "priority", from: fields.priority, to: priority })
    }

    const next = context.edited(document, context.completed(document, mtimeMs, edit))
    const others = await context.rankChanges(placement?.others ?? new Map())
    const steps = [
      ...(await context.issueSteps(id, current, next.bytes, events, "application", {
        from: storedIssuePath(from, id),
        to: issuePath(id),
        between: await attachmentMoveSteps(fs, storedAttachmentDirectory(from, id), attachmentDirectory(id)),
      })),
      ...others.steps,
    ]
    await context.commit(from === "archive" ? `Unarchive issue ${id}` : `Restore issue ${id} from the trash`, steps, [
      id,
      ...others.ids,
    ])
    others.remember()
    const detail = await context.adopt(next)
    context.emit({ type: "stored-changed", location: from })
    return detail
  }

  async function trash(input: TrashIssueRequest): Promise<null> {
    const parsed = TrashIssueRequestSchema.safeParse(input)
    if (!parsed.success) {
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    return sendAway(parsed.data.id, parsed.data.from, "trash", "application")
  }

  async function deletePermanently(id: number): Promise<null> {
    context.assertWritable()
    await context.commit(`Delete issue ${id} permanently`, await deletionSteps(fs, id), [])
    context.emit({ type: "stored-changed", location: "trash" })
    return null
  }

  async function emptyTrash(): Promise<EmptyTrashResult> {
    context.assertWritable()
    const ids = await trashedIds(fs)
    if (ids.length === 0) {
      return { deleted: 0 }
    }
    // One transaction for all of it: after a crash the trash is emptied completely or not at all.
    const steps: PlannedStep[] = []
    for (const id of ids) {
      steps.push(...(await deletionSteps(fs, id)))
    }
    await context.commit("Empty the trash", steps, [])
    context.emit({ type: "stored-changed", location: "trash" })
    return { deleted: ids.length }
  }

  async function get(input: StoredIssueRequest): Promise<StoredIssueDetail> {
    const parsed = StoredIssueRequestSchema.safeParse(input)
    if (!parsed.success) {
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    const { id, location } = parsed.data
    const { document, mtimeMs } = await loadStored(location, id)
    const summary = {
      ...summarize(document, mtimeMs, context.config()),
      warnings: issueWarnings(document, context.config(), location),
    }
    return {
      location,
      issue: describeIssue(document, summary),
      attachments: [...(await attachmentNamesIn(fs, storedAttachmentDirectory(location, id)))].sort((a, b) =>
        a.localeCompare(b),
      ),
      revisions: await revisionCount(fs, id),
    }
  }

  async function archiveCompleted(input: ArchiveCompletedRequest): Promise<ArchiveCompletedResult> {
    const parsed = ArchiveCompletedRequestSchema.safeParse(input)
    if (!parsed.success) {
      invalid(parsed.error.issues[0]?.message ?? "The request is not valid.")
    }
    const archived: number[] = []
    // Nothing happens on its own while the session cannot write: the user has to deal with that first.
    const config = context.config()
    if (!config.archiving.automatic.enabled || !context.isWritable()) {
      return { archived }
    }
    const now = environment.now()
    // Unsaved text keeps an issue on the board: what the window holds, and what a crash left on disk.
    const unsaved = new Set(parsed.data.unsaved)
    for (const draft of await readDrafts(fs, environment.log)) {
      unsaved.add(draft.issueId)
    }
    const candidates = context
      .activeIssues()
      // From the index alone: an issue is never due before the threshold has passed since its completion.
      .filter((issue) => isDueForArchive({ ...issue, unarchivedAt: null, restoredAt: null }, config, now))
      .map((issue) => issue.id)
      .sort((a, b) => a - b)
    for (const id of candidates) {
      if (unsaved.has(id)) {
        continue
      }
      try {
        const { document } = await context.load(id)
        if (isDueForArchive(document.fields, config, now)) {
          await sendAway(id, "board", "archive", "automatic")
          archived.push(id)
        }
      } catch (error) {
        if (!context.isWritable()) {
          throw error
        }
        // One issue that cannot be archived does not hold up the others. It is tried again next time.
        environment.log(
          "warn",
          `Issue ${id} could not be archived automatically: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    return { archived }
  }

  return {
    archive: (id, source = "application") => sendAway(id, "board", "archive", source),
    unarchive: (request) => bringBack(request, "archive"),
    trash,
    restoreFromTrash: (request) => bringBack(request, "trash"),
    deletePermanently,
    emptyTrash,
    async list(location) {
      const parsed = StoredLocationSchema.safeParse(location)
      if (!parsed.success) {
        invalid("The place is not the archive or the trash.")
      }
      return listStoredIssues(fs, parsed.data, context.config())
    },
    get,
    usage: () => trashUsage(fs),
    archiveCompleted,
  }
}
