import {
  type ArchiveCompletedRequest,
  type ArchiveCompletedResult,
  type Attachment,
  type BulkChangeResult,
  type ConfigIssue,
  type ConfigRevision,
  type ConfigRevisionInfo,
  type ConfigUsage,
  type CreateIssueInput,
  CreateIssueInputSchema,
  type DiscardDraftRequest,
  DiscardDraftRequestSchema,
  type EmergencyDraft,
  type EmptyTrashResult,
  err,
  formatTimestamp,
  type IpcResult,
  type IssueChange,
  IssueChangeSchema,
  type IssueDetail,
  type IssueSummary,
  isValidTitle,
  type MergeTagsRequest,
  type MoveTarget,
  MoveTargetSchema,
  ok,
  type RenameTagRequest,
  type RestoreConfigRequest,
  type RestoreRevisionRequest,
  RestoreRevisionRequestSchema,
  type ReturnIssueRequest,
  type Revision,
  type RevisionInfo,
  type SaveDraftRequest,
  SaveDraftRequestSchema,
  type StoredIssue,
  type StoredIssueDetail,
  type StoredIssueRequest,
  type StoredLocation,
  type TagInfo,
  type TrashIssueRequest,
  type TrashUsage,
  type UpdateConfigRequest,
  type WorkspaceConfig,
  type WorkspaceProblem,
} from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import {
  listRevisions,
  newestRevision,
  type RevisionEvent,
  type RevisionSource,
  readHead,
  readRevision,
  renderRevisionMetadata,
} from "../history/revisions"
import {
  attachmentDirectory,
  attachmentFileName,
  attachmentReference,
  inlineImageType,
  referencedAttachments,
} from "../issues/attachment-names"
import { statusProblem } from "../issues/classify"
import { editIssueFile, type IssueDocument, type IssueEdit, parseIssueFile, renderNewIssue } from "../issues/issue-file"
import { parseIssueFileName } from "../issues/issue-id"
import { type Placement, placeInColumn } from "../issues/placement"
import { normalizeRegionContent } from "../markdown/body"
import { rankBetween } from "../issues/rank"
import { type FileSystem, FileSystemError, isFileSystemError, toCoreError } from "../persistence/file-system"
import { writeFileDurable } from "../persistence/durable-write"
import { contentHash } from "../persistence/hash"
import {
  applyJournal,
  finishTransaction,
  type Journal,
  type PendingTransaction,
  type PlannedStep,
  runTransaction,
  TransactionConflict,
} from "../persistence/transaction"
import { attachmentNames, attachmentNamesIn, takenAttachmentNames, withAttachmentWarning } from "./attachments"
import { createConfiguration } from "./configuration"
import { readDrafts, removeDraft, writeDraft } from "./drafts"
import type { Environment } from "./environment"
import type { WorkspaceEvent } from "./events"
import { createLifecycle, type LoadedIssue, type Relocation } from "./lifecycle"
import { LOCK_REFRESH_INTERVAL_MS, type WorkspaceLock } from "./lock"
import { issuePath, revisionPaths, WORKSPACE_PATHS } from "./paths"
import {
  compareIssues,
  describeIssue,
  duplicateProblem,
  findDuplicate,
  type IndexedIssue,
  readIssueFile,
  scanActiveIssues,
  summarize,
  withDuplicateRanks,
} from "./scan"
import { highestSeenId, readState, renderState, type WorkspaceState } from "./state"
import { storedAttachmentDirectory, storedLocationOf } from "./stored"

export type { WorkspaceEvent } from "./events"

/**
 * An open workspace (spec 4.4, 10.2). Everything that changes it goes through this object, one
 * operation at a time. Methods that can fail return the result envelope of the IPC contract instead of
 * throwing, so every caller has to look at the outcome.
 */
export interface WorkspaceSession {
  readonly workspaceId: string
  /** The configuration in effect. It changes when it is saved, and when another program changes the file. */
  config(): WorkspaceConfig
  /** The version of `config.yaml` that the configuration in effect was read from. */
  configVersion(): string
  /**
   * What is wrong with `config.yaml` as another program left it (spec 7.10). While there is something,
   * the last valid configuration stays in effect and cannot be changed here.
   */
  configIssues(): ConfigIssue[]
  /** The active issues, column by column in board order. From memory; reads nothing (INV-3). */
  listActive(): IssueSummary[]
  /** The files in the root that cannot be managed (spec 6.8), and `config.yaml` while it cannot be used. */
  problems(): WorkspaceProblem[]
  getIssue(id: number): Promise<IpcResult<IssueDetail>>
  createIssue(input: CreateIssueInput): Promise<IpcResult<IssueDetail>>
  applyChange(id: number, change: IssueChange): Promise<IpcResult<IssueDetail>>
  /** Puts an issue between two others in a column, changing its status if the column is another one (spec 8.4). */
  moveIssue(id: number, target: MoveTarget): Promise<IpcResult<IssueSummary>>
  /** Gives a status to a file whose only fault is a status the configuration does not have (spec 6.8). */
  chooseStatus(id: number, status: string): Promise<IpcResult<IssueDetail>>
  /** Compares the root with the index and brings the index up to date (spec 11.3). Changes no file. */
  refresh(): Promise<IpcResult<null>>
  /**
   * The emergency drafts on disk (spec 10.7). A draft that holds exactly what its issue file already says
   * has nothing to recover and is removed here.
   */
  listDrafts(): Promise<IpcResult<EmergencyDraft[]>>
  /** The revisions of an active issue, oldest first, from their metadata (spec 9.4). Reads no snapshot. */
  listRevisions(id: number): Promise<IpcResult<RevisionInfo[]>>
  /** One revision with its snapshot, the hash of which is verified (spec 9.2). */
  getRevision(id: number, revision: number): Promise<IpcResult<Revision>>
  /** Sets the issue back to what a revision holds, as a new revision (spec 9.6). */
  restoreRevision(request: RestoreRevisionRequest): Promise<IpcResult<IssueDetail>>
  /** The files in the attachment directory of an active issue, by name (spec 8.6). */
  listAttachments(id: number): Promise<IpcResult<Attachment[]>>
  /**
   * Adds a file to the attachments of an issue under a name that is safe everywhere and not taken. No
   * existing attachment is ever replaced. The issue file is not touched: the reference is the user's
   * to save.
   */
  importAttachment(
    id: number,
    file: { readonly name: string; readonly data: Uint8Array },
  ): Promise<IpcResult<Attachment>>
  /** Removes an attachment file. This cannot be undone: attachments have no history. */
  deleteAttachment(id: number, name: string): Promise<IpcResult<null>>
  /**
   * The content of an attachment that is shown inline, for the preview (spec 14.4). Also for an
   * issue in the archive or in the trash, whose read-only view shows the same images.
   */
  readAttachment(id: number, name: string): Promise<IpcResult<{ data: Uint8Array; contentType: string }>>
  /** Moves an active issue into the archive, with its attachment folder (spec 8.8). */
  archiveIssue(id: number): Promise<IpcResult<null>>
  /** Brings an archived issue back to the board. Validated first; see `restoreFromTrash`. */
  unarchiveIssue(request: ReturnIssueRequest): Promise<IpcResult<IssueDetail>>
  /** Moves an issue into the trash, from the board or from the archive (spec 8.10). */
  trashIssue(request: TrashIssueRequest): Promise<IpcResult<null>>
  /**
   * Brings a trashed issue back to the board. Nothing moves until everything is in order: a status
   * or a priority that no longer exists is answered with `VALIDATION_ERROR` and the field in the
   * details, and the request is made again with a replacement (spec 8.10).
   */
  restoreFromTrash(request: ReturnIssueRequest): Promise<IpcResult<IssueDetail>>
  /** Removes a trashed issue with its attachments, its history, and its drafts (spec 8.11). */
  deletePermanently(id: number): Promise<IpcResult<null>>
  emptyTrash(): Promise<IpcResult<EmptyTrashResult>>
  /** The archived or the trashed issues, read from their files now (spec 5.1). */
  listStored(location: StoredLocation): Promise<IpcResult<StoredIssue[]>>
  getStored(request: StoredIssueRequest): Promise<IpcResult<StoredIssueDetail>>
  trashUsage(): Promise<IpcResult<TrashUsage>>
  /**
   * Archives the completed issues whose waiting period is over (spec 8.9), each as an ordinary
   * archive operation with the source `automatic`. Issues named as unsaved, and issues with an
   * emergency draft on disk, stay on the board.
   */
  archiveCompleted(request: ArchiveCompletedRequest): Promise<IpcResult<ArchiveCompletedResult>>
  /** How often each status and priority is carried by an active or archived issue (spec 7.7). */
  configUsage(): Promise<IpcResult<ConfigUsage>>
  /**
   * Saves a configuration (spec 7.7). The issue files that the change concerns, `config.yaml`, and the
   * snapshot of it are one transaction. Trashed issues are never touched.
   */
  updateConfig(request: UpdateConfigRequest): Promise<IpcResult<BulkChangeResult>>
  /** The versions of the configuration, oldest first (spec 7.8). */
  listConfigRevisions(): Promise<IpcResult<ConfigRevisionInfo[]>>
  getConfigRevision(revision: number): Promise<IpcResult<ConfigRevision>>
  /** Makes a version the configuration again, when every issue can live with it (spec 7.8). */
  restoreConfigRevision(request: RestoreConfigRequest): Promise<IpcResult<BulkChangeResult>>
  /** The tags of the active and the archived issues (spec 7.6). */
  listTags(): Promise<IpcResult<TagInfo[]>>
  renameTag(request: RenameTagRequest): Promise<IpcResult<BulkChangeResult>>
  mergeTags(request: MergeTagsRequest): Promise<IpcResult<BulkChangeResult>>
  /** Keeps unsaved text against a crash. Changes no issue file and creates no revision. */
  saveDraft(request: SaveDraftRequest): Promise<IpcResult<null>>
  discardDraft(request: DiscardDraftRequest): Promise<IpcResult<null>>
  /** The committed operation that is waiting for a blocked file, if there is one (spec 10.4). */
  pendingOperation(): PendingTransaction | null
  retryPendingOperation(): Promise<IpcResult<null>>
  on(listener: (event: WorkspaceEvent) => void): () => void
  /** Releases the lock. Waits for the operation in progress. */
  close(): Promise<void>
}

export interface SessionParts {
  readonly fs: FileSystem
  readonly environment: Environment
  readonly lock: WorkspaceLock
  readonly config: WorkspaceConfig
  /** The hash of the bytes of `config.yaml` that `config` was read from. */
  readonly configVersion: string
  readonly state: WorkspaceState
  readonly issues: readonly IndexedIssue[]
  readonly problems: readonly WorkspaceProblem[]
}

/** Hints from the watcher are collected for this long before the root is looked at (spec 11.2). */
export const WATCH_DEBOUNCE_MS = 200

type FieldChange = Extract<IssueChange, { seen: unknown }>

const FIELD_NAMES = {
  "set-title": "title",
  "set-status": "status",
  "set-priority": "priority",
  "set-due-date": "due_date",
  "set-tags": "tags",
} as const

type StopCode = "WORKSPACE_LOCK_LOST" | "WORKSPACE_RECOVERY_REQUIRED" | "WORKSPACE_NOT_FOUND"
type Draft = { -readonly [K in keyof IssueEdit]: IssueEdit[K] }

/** One issue file on its way from what is on disk to what the operation wants there. */
interface Rewrite {
  readonly id: number
  readonly current: LoadedIssue
  readonly next: IssueDocument
  readonly events: readonly RevisionEvent[]
}

function sameValue(a: string | readonly string[] | null, b: string | readonly string[] | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Why a step of a committed change could not run, naming the file the step is about. The call that
 * failed may have named another path, such as the prepared copy that was to be moved into place.
 */
function blockedBy(error: FileSystemError, path: string): string {
  return new FileSystemError(error.reason, path).message
}

/** Turns whatever an operation threw into the failure envelope. Unknown errors keep their details out of it. */
export function failure(error: unknown, log: Environment["log"]): IpcResult<never> {
  const known = error instanceof FileSystemError ? toCoreError(error) : error
  if (known instanceof CoreError) {
    return err(known.code, known.message, known.details)
  }
  log("error", error instanceof Error ? (error.stack ?? error.message) : String(error))
  return err("INTERNAL_ERROR", "Something went wrong inside napkid. Nothing was changed by this operation.")
}

/**
 * `started` settles when the session has done what it does on its own right after opening. Nothing
 * else runs before that, and it never rejects.
 */
export function createSession(parts: SessionParts): { session: WorkspaceSession; started: Promise<unknown> } {
  const { fs, environment, lock } = parts
  let config = parts.config
  let configVersion = parts.configVersion
  let configIssues: readonly ConfigIssue[] = []
  const index = new Map<number, IndexedIssue>(parts.issues.map((issue) => [issue.summary.id, issue]))
  let problems = [...parts.problems]
  let nextId = parts.state.nextId
  let pending: {
    transaction: PendingTransaction
    journal: Journal
    ids: readonly number[]
    /** The lists that the change, once it is through, will have changed. */
    stored: readonly StoredLocation[]
  } | null = null
  let stopped: CoreError | null = null
  let closed = false
  let tail: Promise<unknown> = Promise.resolve()
  let cancelReconcile: (() => void) | null = null
  /** The names in the attachment directory of the issues that were read in this session. */
  const attachmentCache = new Map<number, ReadonlySet<string>>()
  const listeners = new Set<(event: WorkspaceEvent) => void>()

  function emit(event: WorkspaceEvent): void {
    for (const listener of listeners) {
      listener(event)
    }
  }

  /** Runs operations strictly one after the other (spec 4.4). */
  function enqueue<T>(operation: () => Promise<T>): Promise<IpcResult<T>> {
    const run = tail.then(async (): Promise<IpcResult<T>> => {
      try {
        if (closed) {
          throw new CoreError("WORKSPACE_NOT_FOUND", "This workspace has been closed.")
        }
        return ok(await operation())
      } catch (error) {
        return failure(error, environment.log)
      }
    })
    tail = run
    return run
  }

  function halt(error: CoreError, code: StopCode): void {
    stopped = error
    stopRefreshing()
    stopWatching()
    emit({ type: "closed", code })
  }

  function stop(error: CoreError, code: StopCode): never {
    halt(error, code)
    throw error
  }

  function assertWritable(): void {
    if (stopped !== null) {
      throw stopped
    }
    if (pending !== null) {
      throw new CoreError(
        "OPERATION_PENDING",
        `An earlier change is still waiting for "${pending.transaction.path}". Try that one again first.`,
        { details: pending.transaction },
      )
    }
  }

  /** Whether the folder of the workspace is not there any more. A look that fails says nothing. */
  async function folderIsGone(): Promise<boolean> {
    try {
      return (await fs.stat("")) === null
    } catch {
      return false
    }
  }

  function gone(): CoreError {
    return new CoreError(
      "WORKSPACE_NOT_FOUND",
      "The folder of this workspace is gone or cannot be reached. It has been closed here.",
    )
  }

  /**
   * The lock is not ours any more (spec 10.8). When it is missing because the whole folder is missing,
   * nobody took it, and saying that another napkid did would send the user looking for one.
   */
  async function lockLost(error: CoreError): Promise<{ error: CoreError; code: StopCode }> {
    return (await folderIsGone())
      ? { error: gone(), code: "WORKSPACE_NOT_FOUND" }
      : { error, code: "WORKSPACE_LOCK_LOST" }
  }

  const stopRefreshing = environment.repeat(LOCK_REFRESH_INTERVAL_MS, () => {
    lock.refresh().catch(async (error: unknown) => {
      if (error instanceof CoreError && error.code === "WORKSPACE_LOCK_LOST" && stopped === null) {
        const lost = await lockLost(error)
        if (stopped === null) {
          halt(lost.error, lost.code)
        }
      } else if (stopped === null) {
        environment.log("warn", `The workspace lock could not be refreshed: ${String(error)}`)
      }
    })
  })

  function summaries(): IssueSummary[] {
    return [...index.values()].map((entry) => entry.summary)
  }

  function columnOf(status: string, except: number | null): IssueSummary[] {
    return summaries()
      .filter((issue) => issue.status === status && issue.id !== except)
      .sort(compareIssues)
  }

  /** The summary with the Warning that only its neighbors can cause: a rank shared within the column. */
  function decorated(summary: IssueSummary): IssueSummary {
    return withDuplicateRanks([...columnOf(summary.status, summary.id), summary]).at(-1) as IssueSummary
  }

  /** The summary of a document, with the Warning for attachments that its text names and the folder lacks. */
  function summaryOf(document: IssueDocument, mtimeMs: number): IssueSummary {
    const names = attachmentCache.get(document.fields.id) ?? new Set<string>()
    return withAttachmentWarning(summarize(document, mtimeMs, config), referencedAttachments(document), names)
  }

  function forgetProblems(path: string): void {
    if (problems.some((entry) => entry.path === path)) {
      problems = problems.filter((entry) => entry.path !== path)
      emit({ type: "problems-changed" })
    }
  }

  /** Reads an issue file again and brings the index and the problem list in line with it. */
  async function load(
    id: number,
    options: { allowUnknownStatus?: boolean } = {},
  ): Promise<{ document: IssueDocument; mtimeMs: number }> {
    const path = issuePath(id)
    let reading = await readIssueFile(fs, path, id, config, options)
    if (reading.kind === "issue") {
      // A second file for the same ID makes both unmanageable, however sound this one is (spec 6.8).
      const other = await findDuplicate(fs, id, path)
      if (other !== null) {
        reading = { kind: "problem", problem: duplicateProblem(path, id, other) }
      }
    }
    if (reading.kind === "issue") {
      // With an unknown status the file stays a Problem until the new status is committed.
      if (statusProblem(reading.document.fields, config) === null) {
        forgetProblems(path)
      }
      attachmentCache.set(id, await attachmentNames(fs, id))
      return reading
    }
    if (index.delete(id)) {
      emit({ type: "issue-removed", id })
    }
    if (reading.kind === "missing") {
      throw new CoreError("ISSUE_NOT_FOUND", `Issue ${id} does not exist among the active issues.`)
    }
    const found = reading.problem
    if (!problems.some((entry) => entry.path === path && entry.code === found.code)) {
      problems = [...problems.filter((entry) => entry.path !== path), found]
      emit({ type: "problems-changed" })
    }
    throw new CoreError("ISSUE_READ_ONLY", `Issue ${id} cannot be changed in napkid. ${found.message}`, {
      details: found,
    })
  }

  function remember(document: IssueDocument, mtimeMs: number): IssueDetail {
    const summary = summaryOf(document, mtimeMs)
    const before = index.get(summary.id)
    // The time on disk is not known here, so the next reconciliation reads the file once more and
    // finds the content it already has (spec 11.4).
    index.set(summary.id, {
      summary,
      size: document.bytes.byteLength,
      mtimeMs: Number.NaN,
      checkedAt: 0,
      references: referencedAttachments(document),
    })
    if (before === undefined) {
      emit({ type: "issue-added", id: summary.id, version: summary.version })
    } else if (before.summary.version !== summary.version) {
      emit({ type: "issue-changed", id: summary.id, version: summary.version })
    }
    return describeIssue(document, decorated(summary))
  }

  function categoryOf(status: string): "active" | "completed" | undefined {
    return config.statuses.options.find((option) => option.id === status)?.category
  }

  function invalid(message: string): never {
    throw new CoreError("VALIDATION_ERROR", message)
  }

  function checkFieldValue(field: "priority" | "due_date" | "tags", empty: boolean, creating: boolean): void {
    const mode = config.fields[field].mode
    if (mode === "off" && !empty) {
      invalid(`The field "${field}" is switched off in this workspace.`)
    }
    if (mode === "required" && empty) {
      invalid(creating ? `A value for "${field}" is required.` : `"${field}" is required and cannot be cleared.`)
    }
  }

  function checkPriority(priority: string | null): void {
    if (priority !== null && !config.priorities.options.some((option) => option.id === priority)) {
      invalid(`"${priority}" is not a priority of this workspace.`)
    }
  }

  async function commit(
    operation: string,
    steps: PlannedStep[],
    ids: readonly number[],
    options: { readonly progress?: boolean } = {},
  ): Promise<void> {
    let outcome: Awaited<ReturnType<typeof runTransaction>>
    // One event for every hundredth of the way is enough for a progress bar.
    let reported = -1
    const onProgress = (done: number, total: number): void => {
      const hundredths = total === 0 ? 100 : Math.floor((done * 100) / total)
      if (hundredths !== reported) {
        reported = hundredths
        emit({ type: "bulk-progress", done, total })
      }
    }
    try {
      outcome = await runTransaction(
        {
          fs,
          id: environment.randomId(),
          now: environment.now(),
          ...(options.progress === true ? { onProgress } : {}),
          beforeCommit: async () => {
            try {
              await lock.verify()
            } catch (error) {
              if (error instanceof CoreError && error.code === "WORKSPACE_LOCK_LOST") {
                const lost = await lockLost(error)
                stop(lost.error, lost.code)
              }
              throw error
            }
          },
        },
        { operation, steps },
      )
    } catch (error) {
      if (error instanceof TransactionConflict) {
        throw new CoreError(
          "ISSUE_CONFLICT",
          `"${error.path}" was changed by another program just now. Nothing was changed.`,
          { details: { path: error.path } },
        )
      }
      throw error
    }
    if (outcome.status === "applied") {
      return
    }
    const transaction: PendingTransaction = {
      id: outcome.journal.id,
      operation,
      reason: outcome.status === "blocked" ? "blocked" : "unexpected-state",
      path: outcome.path,
      message: outcome.status === "blocked" ? blockedBy(outcome.error, outcome.path) : outcome.reason,
      paths: steps.map((step) => (step.op === "put" ? step.target : step.op === "move" ? step.to : step.path)),
      preservedIn: `${WORKSPACE_PATHS.transactions}/${outcome.journal.id}`,
    }
    if (outcome.status === "blocked") {
      const touches = (directory: string): boolean =>
        steps.some((step) =>
          (step.op === "put" ? [step.target] : step.op === "move" ? [step.from, step.to] : [step.path]).some((path) =>
            path.startsWith(`${directory}/`),
          ),
        )
      const stored = (["archive", "trash"] as const).filter((location) => touches(WORKSPACE_PATHS[location]))
      pending = { transaction, journal: outcome.journal, ids, stored }
      emit({ type: "pending-changed" })
      throw new CoreError(
        "OPERATION_PENDING",
        `The change is recorded but could not be completed: ${blockedBy(outcome.error, outcome.path)}. Try again when the file is free.`,
        { details: transaction },
      )
    }
    stop(
      new CoreError(
        "WORKSPACE_RECOVERY_REQUIRED",
        `"${outcome.path}" changed while a change was being written. Open the workspace again to resolve it.`,
        { details: transaction },
      ),
      "WORKSPACE_RECOVERY_REQUIRED",
    )
  }

  /** The steps that write a new version of an issue with its revision, after recording an external edit (spec 9.3). */
  async function issueSteps(
    id: number,
    current: { bytes: Uint8Array; version: string; mtimeMs: number } | null,
    next: Uint8Array,
    events: readonly RevisionEvent[],
    source: RevisionSource,
    /** Where the file goes when it moves, or where it is when that is not among the active issues. */
    where?: Relocation | { readonly path: string },
  ): Promise<PlannedStep[]> {
    const steps: PlannedStep[] = []
    const head = await readHead(fs, id)
    let number = (head?.revision ?? 0) + 1
    const revision = (bytes: Uint8Array, timestampMs: number, from: RevisionSource, what: readonly RevisionEvent[]) => {
      const paths = revisionPaths(id, number)
      const metadata = renderRevisionMetadata({ number, timestampMs, source: from, events: what, snapshot: bytes })
      number += 1
      return [
        { op: "put", target: paths.snapshot, data: bytes, before: null },
        { op: "put", target: paths.metadata, data: metadata, before: null },
      ] satisfies PlannedStep[]
    }
    if (current !== null && (head === null || contentHash(head.bytes) !== current.version)) {
      const first: RevisionEvent = head === null ? { type: "issue_created" } : { type: "external_change" }
      steps.push(...revision(current.bytes, Math.min(current.mtimeMs, environment.now()), "external", [first]))
    }
    // The issue file comes before its revision: it is the path other programs may touch, so a surprise
    // there stops the transaction before anything about it is added to the history.
    if (where === undefined || "path" in where || current === null) {
      const target = where !== undefined && "path" in where ? where.path : issuePath(id)
      steps.push({ op: "put", target, data: next, before: current?.version ?? null })
    } else {
      const relocation = where
      // The new file is in place before the old one goes, so the issue is never without a file. A
      // step of a journal must not undo an earlier one, which rules out moving the file and then
      // writing over it: applied a second time after a crash, the move would not know its result.
      steps.push({ op: "put", target: relocation.to, data: next, before: null })
      steps.push({ op: "remove", path: relocation.from, entry: { kind: "file", hash: current.version } })
      steps.push(...relocation.between)
    }
    steps.push(...revision(next, environment.now(), source, events))
    return steps
  }

  function conflict(id: number, detail: IssueDetail, what: string): never {
    throw new CoreError("ISSUE_CONFLICT", `${what} of issue ${id} was changed in the meantime. Nothing was saved.`, {
      details: { current: detail },
    })
  }

  function isMissing(document: IssueDocument, key: "rank" | "created_at" | "updated_at"): boolean {
    const value = {
      rank: document.fields.rank,
      created_at: document.fields.createdAt,
      updated_at: document.fields.updatedAt,
    }
    // A value that is present but not valid is the user's to fix (spec 6.8); only an absent one is written.
    return (
      value[key] === null &&
      !document.warnings.some((warning) => warning.field === key && !warning.code.endsWith("missing"))
    )
  }

  /**
   * What a hand-written file lacks and gets with the first change (spec 6.7). A change that only moves
   * the issue within its column does not count as an update, so it leaves `updated_at` at the time the
   * file already stood for.
   */
  function completed(document: IssueDocument, mtimeMs: number, edit: Draft, touch: boolean): Draft {
    const result: Draft = { ...edit }
    if (isMissing(document, "created_at")) {
      result.createdAt = formatTimestamp(mtimeMs)
    }
    if (touch) {
      result.updatedAt = formatTimestamp(environment.now())
    } else if (isMissing(document, "updated_at")) {
      result.updatedAt = formatTimestamp(mtimeMs)
    }
    return result
  }

  function edited(document: IssueDocument, edit: IssueEdit): IssueDocument {
    const result = editIssueFile(document, edit)
    if (!result.ok) {
      throw new CoreError("INVALID_MARKDOWN", result.message)
    }
    return result.document
  }

  /** The other issues of a column that a rebalance gives new ranks (spec 8.4). */
  async function rankRewrites(others: ReadonlyMap<number, string>): Promise<Rewrite[]> {
    const rewrites: Rewrite[] = []
    for (const [id, rank] of others) {
      const current = await load(id)
      const from = current.document.fields.rank
      const next = edited(current.document, completed(current.document, current.mtimeMs, { rank }, false))
      rewrites.push({ id, current, next, events: [{ type: "rank_changed", from, to: rank }] })
    }
    return rewrites
  }

  function rewriteSteps(rewrite: Rewrite): Promise<PlannedStep[]> {
    const { document, mtimeMs } = rewrite.current
    const current = { bytes: document.bytes, version: document.version, mtimeMs }
    return issueSteps(rewrite.id, current, rewrite.next.bytes, rewrite.events, "application")
  }

  async function commitRewrites(operation: string, rewrites: readonly Rewrite[]): Promise<void> {
    const steps: PlannedStep[] = []
    for (const rewrite of rewrites) {
      steps.push(...(await rewriteSteps(rewrite)))
    }
    await commit(
      operation,
      steps,
      rewrites.map((rewrite) => rewrite.id),
    )
    for (const rewrite of rewrites) {
      forgetProblems(issuePath(rewrite.id))
      remember(rewrite.next, environment.now())
    }
  }

  /** The completion time that goes with a status (spec 8.9), as an edit: a time, `null` to remove, or nothing. */
  function completionFor(document: IssueDocument, status: string): Pick<Draft, "completedAt"> {
    const { fields } = document
    const from = categoryOf(fields.status)
    const to = categoryOf(status)
    if (to === "active") {
      return fields.completedAt === null ? {} : { completedAt: null }
    }
    if (from === "completed" || (from === undefined && fields.completedAt !== null)) {
      return {}
    }
    return { completedAt: formatTimestamp(environment.now()) }
  }

  /**
   * The text an update had before it was deleted: from the newest revision in which it is not deleted
   * (spec 8.5). `null` when no revision holds it.
   */
  async function textBeforeDeletion(id: number, updateId: string): Promise<string | null> {
    for (let revision = await newestRevision(fs, id); revision >= 1; revision -= 1) {
      const bytes = await fs.readFile(revisionPaths(id, revision).snapshot).catch((error: unknown) => {
        if (isFileSystemError(error, "not-found")) {
          return null
        }
        throw error
      })
      const parsed = bytes === null ? null : parseIssueFile(bytes)
      const update = parsed?.ok === true ? parsed.document.body.updates.find((other) => other.id === updateId) : null
      if (update != null && update.deletedAt === null) {
        return update.text
      }
    }
    return null
  }

  async function change(
    id: number,
    input: IssueChange,
    options: { allowUnknownStatus?: boolean } = {},
  ): Promise<IssueDetail> {
    const parsedChange = IssueChangeSchema.safeParse(input)
    if (!parsedChange.success) {
      invalid(parsedChange.error.issues[0]?.message ?? "The change is not valid.")
    }
    const request = parsedChange.data
    assertWritable()
    const current = await load(id, options)
    const { document, mtimeMs } = current
    const { fields } = document
    const detail = (): IssueDetail => describeIssue(document, decorated(summaryOf(document, mtimeMs)))
    let edit: Draft = {}
    let placement: Placement | null = null
    const events: RevisionEvent[] = []

    if (request.type === "set-description") {
      const unchanged = editIssueFile(document, { description: request.text })
      if (unchanged.ok && !unchanged.changed) {
        return detail()
      }
      if (request.baseHash !== document.body.description.hash) {
        conflict(id, detail(), "The description")
      }
      edit.description = request.text
      events.push({ type: "description_changed" })
    } else if (request.type === "add-update") {
      if (normalizeRegionContent(request.text) === "") {
        invalid("An update needs some text.")
      }
      const updateId = environment.randomId()
      edit.update = { kind: "add", id: updateId, at: formatTimestamp(environment.now()), text: request.text }
      events.push({ type: "update_added", update_id: updateId })
    } else if (
      request.type === "edit-update" ||
      request.type === "delete-update" ||
      request.type === "restore-update"
    ) {
      const found = document.body.updates.find((update) => update.id === request.updateId)
      // Gone, or not the text the user saw: both are a conflict (spec 8.1).
      if (found === undefined || found.hash !== request.seenHash) {
        conflict(id, detail(), "An update")
      }
      const now = formatTimestamp(environment.now())
      if (request.type === "edit-update") {
        if (found.deletedAt !== null) {
          invalid("A deleted update cannot be edited. Restore it first.")
        }
        const text = normalizeRegionContent(request.text)
        if (text === "") {
          invalid("An update needs some text. To remove it, delete it.")
        }
        if (text === found.text) {
          return detail()
        }
        edit.update = { kind: "edit", id: found.id, text, editedAt: now }
        events.push({ type: "update_edited", update_id: found.id })
      } else if (request.type === "delete-update") {
        if (found.deletedAt !== null) {
          return detail()
        }
        edit.update = { kind: "delete", id: found.id, deletedAt: now }
        events.push({ type: "update_deleted", update_id: found.id })
      } else {
        if (found.deletedAt === null) {
          return detail()
        }
        const text = await textBeforeDeletion(id, found.id)
        if (text === null) {
          invalid("The text of this update is not in the history of the issue, so it cannot be restored.")
        }
        edit.update = { kind: "restore", id: found.id, text }
        events.push({ type: "update_restored", update_id: found.id })
      }
    } else {
      const values: Record<FieldChange["type"], string | readonly string[] | null> = {
        "set-title": fields.title,
        "set-status": fields.status,
        "set-priority": fields.priority,
        "set-due-date": fields.dueDate,
        "set-tags": fields.tags,
      }
      const before = values[request.type]
      if (sameValue(before, request.value)) {
        return detail()
      }
      if (!sameValue(before, request.seen)) {
        conflict(id, detail(), `The field "${FIELD_NAMES[request.type]}"`)
      }
      switch (request.type) {
        case "set-title":
          edit.title = request.value
          break
        case "set-status":
          if (categoryOf(request.value) === undefined) {
            invalid(`"${request.value}" is not a status of this workspace.`)
          }
          // A status chosen in the issue view has no neighbors to go between: top of the column.
          placement = placeInColumn(columnOf(request.value, id), 0)
          edit = { status: request.value, rank: placement.rank, ...completionFor(document, request.value) }
          break
        case "set-priority":
          checkFieldValue("priority", request.value === null, false)
          checkPriority(request.value)
          edit.priority = request.value
          break
        case "set-due-date":
          checkFieldValue("due_date", request.value === null, false)
          edit.dueDate = request.value
          break
        case "set-tags":
          checkFieldValue("tags", request.value.length === 0, false)
          edit.tags = request.value
          break
      }
      events.push({ type: "field_changed", field: FIELD_NAMES[request.type], from: before, to: request.value })
    }

    if (edit.rank === undefined && isMissing(document, "rank")) {
      // In front of the ranked issues of its column. Only when no rank fits there is the column rebalanced.
      const column = columnOf(fields.status, id)
      const firstRanked = column.find((issue) => issue.rank !== null)
      const rank = rankBetween(null, firstRanked?.rank ?? null)
      placement = rank === null ? placeInColumn(column, 0) : { rank, others: new Map() }
      edit.rank = placement.rank
    }

    const next = edited(document, completed(document, mtimeMs, edit, true))
    const rewrites = [{ id, current, next, events }, ...(await rankRewrites(placement?.others ?? new Map()))]
    try {
      await commitRewrites(`Change issue ${id}`, rewrites)
    } catch (error) {
      if (error instanceof CoreError && error.code === "ISSUE_CONFLICT") {
        const fresh = await load(id, options)
        conflict(id, describeIssue(fresh.document, decorated(summaryOf(fresh.document, fresh.mtimeMs))), "The file")
      }
      throw error
    }
    // The text is saved now, so its emergency draft has done its job (spec 10.7). If the removal fails
    // the draft is found to hold nothing new the next time the drafts are listed.
    const saved: DiscardDraftRequest | null =
      request.type === "set-description"
        ? { issueId: id, type: "description" }
        : request.type === "add-update"
          ? { issueId: id, type: "update", updateId: null }
          : request.type === "edit-update" || request.type === "delete-update"
            ? { issueId: id, type: "update", updateId: request.updateId }
            : null
    if (saved !== null) {
      await removeDraft(fs, saved).catch((error: unknown) => {
        environment.log("warn", `A draft of issue ${id} could not be removed: ${String(error)}`)
      })
    }
    return describeIssue(next, decorated(summaryOf(next, environment.now())))
  }

  async function revisionsOf(id: number): Promise<RevisionInfo[]> {
    await load(id)
    return (await listRevisions(fs, id)).map(({ contentHash: _hash, ...info }) => info)
  }

  async function revision(id: number, number: number): Promise<Revision> {
    await load(id)
    const found = await readRevision(fs, id, number)
    if (found === null) {
      invalid(`Issue ${id} has no revision ${number}.`)
    }
    const { contentHash: _hash, ...info } = found.record
    const parsed = parseIssueFile(found.bytes)
    return {
      ...info,
      // A snapshot that is not valid UTF-8 is still shown, as far as it can be read.
      markdown: new TextDecoder().decode(found.bytes),
      issue: parsed.ok
        ? {
            title: parsed.document.fields.title,
            status: parsed.document.fields.status,
            priority: parsed.document.fields.priority,
            dueDate: parsed.document.fields.dueDate,
            tags: [...parsed.document.fields.tags],
            description: parsed.document.body.description.text,
            updates: describeIssue(parsed.document, summarize(parsed.document, 0, config)).updates,
          }
        : null,
    }
  }

  async function restore(input: RestoreRevisionRequest): Promise<IssueDetail> {
    const parsedRequest = RestoreRevisionRequestSchema.safeParse(input)
    if (!parsedRequest.success) {
      invalid(parsedRequest.error.issues[0]?.message ?? "The request is not valid.")
    }
    const request = parsedRequest.data
    const { id } = request
    assertWritable()
    const current = await load(id)
    const { document, mtimeMs } = current
    const { fields } = document
    const detail = (): IssueDetail => describeIssue(document, decorated(summaryOf(document, mtimeMs)))
    // The user decided on the issue as they saw it. If it is another one now, they decide again (INV-1).
    if (document.version !== request.seenVersion) {
      conflict(id, detail(), "The issue")
    }
    const found = await readRevision(fs, id, request.revision)
    if (found === null) {
      invalid(`Issue ${id} has no revision ${request.revision}.`)
    }
    if (found.record.damaged) {
      invalid(`Revision ${request.revision} is damaged: its content is not what was recorded. It is not restored.`)
    }
    const snapshot = parseIssueFile(found.bytes)
    if (!snapshot.ok) {
      invalid(`Revision ${request.revision} cannot be read as an issue. ${snapshot.problem.message}`)
    }
    const then = snapshot.document.fields
    const off = (field: "priority" | "due_date" | "tags"): boolean => config.fields[field].mode === "off"

    const status = request.status ?? then.status
    if (categoryOf(status) === undefined) {
      throw new CoreError(
        "VALIDATION_ERROR",
        `The status "${status}" of that revision is not a status of this workspace. Choose one to restore with.`,
        { details: { field: "status", value: status } },
      )
    }
    const priority = request.priority !== undefined ? request.priority : then.priority
    if (!off("priority") && priority !== null && !config.priorities.options.some((option) => option.id === priority)) {
      throw new CoreError(
        "VALIDATION_ERROR",
        `The priority "${priority}" of that revision is not a priority of this workspace. Choose one, or none.`,
        { details: { field: "priority", value: priority } },
      )
    }

    let placement: Placement | null = null
    // What a restore brings back (spec 9.6). A field that is switched off is left as it is.
    const edit: Draft = {
      ...(isValidTitle(then.title) ? { title: then.title } : {}),
      ...(off("priority") ? {} : { priority }),
      ...(off("due_date") ? {} : { dueDate: then.dueDate }),
      ...(off("tags") ? {} : { tags: then.tags }),
      description: snapshot.document.body.description.text,
      updatesFrom: snapshot.document,
    }
    // Nothing differs: nothing to write, and no revision (spec 8.1).
    const probe = editIssueFile(document, status === fields.status ? edit : { ...edit, status })
    if (probe.ok && !probe.changed) {
      return detail()
    }
    if (status !== fields.status) {
      // Like every change of status: to the top of the column, with the completion time that goes with it.
      placement = placeInColumn(columnOf(status, id), 0)
      Object.assign(edit, { status, rank: placement.rank, ...completionFor(document, status) })
    } else if (isMissing(document, "rank")) {
      const column = columnOf(fields.status, id)
      const rank = rankBetween(null, column.find((issue) => issue.rank !== null)?.rank ?? null)
      placement = rank === null ? placeInColumn(column, 0) : { rank, others: new Map() }
      edit.rank = placement.rank
    }
    const next = edited(document, completed(document, mtimeMs, edit, true))
    const events: RevisionEvent[] = [{ type: "revision_restored", revision: request.revision }]
    const rewrites = [{ id, current, next, events }, ...(await rankRewrites(placement?.others ?? new Map()))]
    try {
      await commitRewrites(`Restore revision ${request.revision} of issue ${id}`, rewrites)
    } catch (error) {
      if (error instanceof CoreError && error.code === "ISSUE_CONFLICT") {
        const fresh = await load(id)
        conflict(id, describeIssue(fresh.document, decorated(summaryOf(fresh.document, fresh.mtimeMs))), "The file")
      }
      throw error
    }
    return describeIssue(next, decorated(summaryOf(next, environment.now())))
  }

  async function move(id: number, input: MoveTarget): Promise<IssueSummary> {
    const parsedTarget = MoveTargetSchema.safeParse(input)
    if (!parsedTarget.success) {
      invalid(parsedTarget.error.issues[0]?.message ?? "The move is not valid.")
    }
    const target = parsedTarget.data
    assertWritable()
    const current = await load(id)
    const { document, mtimeMs } = current
    const { fields } = document
    const here = (): IssueSummary => decorated(summaryOf(document, mtimeMs))
    if (fields.status !== target.seen.status || fields.rank !== target.seen.rank) {
      conflict(id, describeIssue(document, here()), "The position")
    }
    if (categoryOf(target.status) === undefined) {
      invalid(`"${target.status}" is not a status of this workspace.`)
    }

    const column = columnOf(target.status, id)
    const at = (neighbor: number | null): number => {
      const position = neighbor === null ? -1 : column.findIndex((issue) => issue.id === neighbor)
      if (neighbor !== null && position === -1) {
        conflict(id, describeIssue(document, here()), `The column around issue ${neighbor}, a neighbor`)
      }
      return position
    }
    const previous = at(target.previousId)
    const next = at(target.nextId)
    if (previous !== -1 && next !== -1 && next < previous) {
      conflict(id, describeIssue(document, here()), "The order of the column")
    }
    const position = previous !== -1 ? previous + 1 : Math.max(next, 0)

    if (target.status === fields.status) {
      // Dropped where it already is: nothing to write (spec 8.1).
      const own = [...column, summaryOf(document, mtimeMs)].sort(compareIssues)
      if (own.findIndex((issue) => issue.id === id) === position) {
        return here()
      }
    }

    const placement = placeInColumn(column, position)
    const sameColumn = target.status === fields.status
    const edit: Draft = sameColumn
      ? { rank: placement.rank }
      : { status: target.status, rank: placement.rank, ...completionFor(document, target.status) }
    const events: RevisionEvent[] = sameColumn
      ? [{ type: "rank_changed", from: fields.rank, to: placement.rank }]
      : [{ type: "field_changed", field: "status", from: fields.status, to: target.status }]
    // A reorder within a column is not an update of the issue (spec 8.4).
    const moved = edited(document, completed(document, mtimeMs, edit, !sameColumn))
    const rewrites = [{ id, current, next: moved, events }, ...(await rankRewrites(placement.others))]
    await commitRewrites(`Move issue ${id}`, rewrites)
    return decorated(summaryOf(moved, environment.now()))
  }

  async function create(input: CreateIssueInput): Promise<IssueDetail> {
    const parsedInput = CreateIssueInputSchema.safeParse(input)
    if (!parsedInput.success) {
      invalid(parsedInput.error.issues[0]?.message ?? "The issue is not valid.")
    }
    const request = parsedInput.data
    assertWritable()
    const status = request.status ?? config.statuses.default
    const category = categoryOf(status)
    if (category === undefined) {
      invalid(`"${status}" is not a status of this workspace.`)
    }
    const off = (field: "priority" | "due_date" | "tags"): boolean => config.fields[field].mode === "off"
    const priority =
      request.priority === undefined ? (off("priority") ? null : config.priorities.default) : request.priority
    const dueDate = request.dueDate ?? null
    const tags = request.tags ?? []
    checkFieldValue("priority", priority === null, true)
    checkFieldValue("due_date", dueDate === null, true)
    checkFieldValue("tags", tags.length === 0, true)
    checkPriority(priority)

    // The stored state is read again on purpose: the transaction is based on the bytes that are on disk.
    // So are the names in the workspace: a file that another program put anywhere in it, also in the
    // archive or the trash, takes its ID out of circulation (INV-8).
    const stored = await readState(fs)
    const id = Math.max(nextId, stored?.state.nextId ?? 1, (await highestSeenId(fs)) + 1)
    const now = environment.now()
    // A new issue goes to the top of its column (spec 8.2).
    const placement = placeInColumn(columnOf(status, null), 0)
    const rendered = renderNewIssue({
      id,
      title: request.title,
      status,
      rank: placement.rank,
      priority,
      dueDate,
      tags,
      createdAt: formatTimestamp(now),
      completedAt: category === "completed" ? formatTimestamp(now) : null,
      description: request.description ?? "",
    })
    if (!rendered.ok) {
      throw new CoreError("INVALID_MARKDOWN", rendered.message)
    }
    const stateBefore = await fs.readFile(WORKSPACE_PATHS.state).catch((error: unknown) => {
      if (isFileSystemError(error, "not-found")) {
        return null
      }
      throw error
    })
    const others = await rankRewrites(placement.others)
    // The ID is consumed first: after a crash the counter can be ahead of the files, never behind (INV-8).
    const steps: PlannedStep[] = [
      {
        op: "put",
        target: WORKSPACE_PATHS.state,
        data: renderState({ workspaceId: parts.state.workspaceId, nextId: id + 1 }),
        before: stateBefore === null ? null : contentHash(stateBefore),
      },
      ...(await issueSteps(id, null, rendered.document.bytes, [{ type: "issue_created" }], "application")),
    ]
    for (const other of others) {
      const { document, mtimeMs } = other.current
      const current = { bytes: document.bytes, version: document.version, mtimeMs }
      steps.push(...(await issueSteps(other.id, current, other.next.bytes, other.events, "application")))
    }
    await commit(`Create issue ${id}`, steps, [id, ...others.map((other) => other.id)])
    nextId = id + 1
    for (const other of others) {
      remember(other.next, now)
    }
    return remember(rendered.document, now)
  }

  /**
   * Compares the root with the index. A file whose size and time are those of `known` is not read
   * again; with nothing known, every file is read and judged anew.
   */
  async function look(known: ReadonlyMap<number, IndexedIssue>): Promise<void> {
    const scan = await scanActiveIssues(fs, config, environment.now(), known)
    const seen = new Set<number>()
    for (const entry of scan.issues) {
      const { id, version } = entry.summary
      const before = index.get(id)
      seen.add(id)
      index.set(id, entry)
      if (before === undefined) {
        emit({ type: "issue-added", id, version })
      } else if (before.summary.version !== version) {
        emit({ type: "issue-changed", id, version })
      } else if (missingAttachments(before.summary) !== missingAttachments(entry.summary)) {
        // The issue file is the same, but a file it refers to came or went.
        emit({ type: "attachments-changed", id })
      }
    }
    for (const id of [...index.keys()]) {
      if (!seen.has(id)) {
        index.delete(id)
        emit({ type: "issue-removed", id })
      }
    }
    if (JSON.stringify(scan.problems) !== JSON.stringify(problems)) {
      problems = [...scan.problems]
      emit({ type: "problems-changed" })
    }
    // A file that another program created takes its ID out of circulation (spec 6.7).
    nextId = Math.max(nextId, scan.highestId + 1)
  }

  /** Brings the configuration and the index in line with the disk (spec 7.10, 11.3). */
  async function reconcile(): Promise<null> {
    // A folder that is gone is not an empty workspace: it is said, and nothing is made of it (INV-13).
    if (await folderIsGone()) {
      stop(gone(), "WORKSPACE_NOT_FOUND")
    }
    const file = await configuration.lookAtFile()
    // Another configuration judges every issue differently, also the ones whose files did not change.
    await look(file.rescan ? new Map() : index)
    if (file.announce) {
      emit({ type: "config-changed" })
    }
    return null
  }

  function describeAttachment(id: number, name: string, size: number, references: readonly string[]): Attachment {
    return {
      name,
      size,
      image: inlineImageType(name) !== null,
      referenced: references.includes(name),
      reference: attachmentReference(id, name),
    }
  }

  async function attachments(id: number): Promise<Attachment[]> {
    const { document } = await load(id)
    const references = referencedAttachments(document)
    const listed: Attachment[] = []
    for (const name of [...(attachmentCache.get(id) ?? [])].sort((a, b) => a.localeCompare(b))) {
      const stat = await fs.stat(`${attachmentDirectory(id)}/${name}`)
      if (stat?.kind === "file") {
        listed.push(describeAttachment(id, name, stat.size, references))
      }
    }
    return listed
  }

  /** What an issue says about attachments its text names and its folder lacks. */
  const missingAttachments = (summary: IssueSummary): string =>
    summary.warnings.find((warning) => warning.code === "attachment-missing")?.message ?? ""

  /** After the attachment directory changed: the Warning of the issue is judged again and everyone is told. */
  async function attachmentsChanged(id: number): Promise<void> {
    const { document, mtimeMs } = await load(id)
    const entry = index.get(id)
    if (entry !== undefined) {
      index.set(id, { ...entry, summary: decorated(summaryOf(document, mtimeMs)) })
    }
    emit({ type: "attachments-changed", id })
  }

  async function importAttachment(id: number, file: { name: string; data: Uint8Array }): Promise<Attachment> {
    assertWritable()
    const { document } = await load(id)
    const directory = attachmentDirectory(id)
    const name = attachmentFileName(file.name, await takenAttachmentNames(fs, id))
    const target = `${directory}/${name}`
    await fs.makeDir(directory)
    // The name was chosen against what is there. Anything that appeared since is not replaced.
    if ((await fs.stat(target)) !== null) {
      throw new CoreError("FILE_BUSY", `"${target}" appeared while the file was being added. Nothing was replaced.`)
    }
    await writeFileDurable(fs, target, file.data, { token: environment.randomId() })
    await attachmentsChanged(id)
    return describeAttachment(id, name, file.data.byteLength, referencedAttachments(document))
  }

  async function deleteAttachment(id: number, name: string): Promise<null> {
    assertWritable()
    await load(id)
    // Only a file that the listing shows can be named: never a path, a folder, or a link.
    if (!(attachmentCache.get(id)?.has(name) ?? false)) {
      throw new CoreError("VALIDATION_ERROR", `Issue ${id} has no attachment "${name}".`)
    }
    await fs.remove(`${attachmentDirectory(id)}/${name}`)
    await attachmentsChanged(id)
    return null
  }

  async function readAttachment(id: number, name: string): Promise<{ data: Uint8Array; contentType: string }> {
    const contentType = inlineImageType(name)
    // An ID is in one place only, so the place of the issue says where its attachments are.
    const location = index.has(id) ? null : await storedLocationOf(fs, id)
    let directory = attachmentDirectory(id)
    let names: ReadonlySet<string>
    if (location === null) {
      await load(id)
      names = attachmentCache.get(id) ?? new Set()
    } else {
      directory = storedAttachmentDirectory(location, id)
      names = await attachmentNamesIn(fs, directory)
    }
    if (contentType === null || !names.has(name)) {
      throw new CoreError("VALIDATION_ERROR", `Issue ${id} has no attachment "${name}" that can be shown.`)
    }
    return { data: await fs.readFile(`${directory}/${name}`), contentType }
  }

  async function drafts(): Promise<EmergencyDraft[]> {
    const kept: EmergencyDraft[] = []
    for (const draft of await readDrafts(fs, environment.log)) {
      const reading = await readIssueFile(fs, issuePath(draft.issueId), draft.issueId, config, {
        allowUnknownStatus: true,
      })
      // A crash between a save and the removal of its draft leaves a draft with the saved text.
      let nothingNew = false
      if (reading.kind === "issue" && draft.type === "description") {
        const same = editIssueFile(reading.document, { description: draft.text })
        nothingNew = same.ok && !same.changed
      } else if (reading.kind === "issue" && draft.type === "update") {
        const text = normalizeRegionContent(draft.text)
        const updates = reading.document.body.updates
        // For an update that was being written: it is saved if an update with exactly its text exists.
        nothingNew = updates.some(
          (update) => (draft.updateId === null || update.id === draft.updateId) && update.text === text,
        )
      }
      if (nothingNew) {
        await removeDraft(fs, draft)
      } else {
        kept.push(draft)
      }
    }
    return kept
  }

  async function saveDraft(input: SaveDraftRequest): Promise<null> {
    const parsedDraft = SaveDraftRequestSchema.safeParse(input)
    if (!parsedDraft.success) {
      invalid(parsedDraft.error.issues[0]?.message ?? "The draft is not valid.")
    }
    // A draft is no change to the workspace, so a waiting operation does not stand in its way. A lost
    // lock does: the folder belongs to another instance now.
    if (stopped !== null) {
      throw stopped
    }
    const draft = { ...parsedDraft.data, savedAt: formatTimestamp(environment.now()) }
    await writeDraft(fs, draft, environment.randomId())
    return null
  }

  async function discardDraft(input: DiscardDraftRequest): Promise<null> {
    const parsedRequest = DiscardDraftRequestSchema.safeParse(input)
    if (!parsedRequest.success) {
      invalid(parsedRequest.error.issues[0]?.message ?? "The request is not valid.")
    }
    await removeDraft(fs, parsedRequest.data)
    return null
  }

  async function retry(): Promise<null> {
    if (stopped !== null) {
      throw stopped
    }
    if (pending === null) {
      return null
    }
    const outcome = await applyJournal(fs, pending.journal)
    if (outcome.status === "blocked") {
      // The steps before this one are through, so it may be another file that is in the way now.
      const { transaction } = pending
      const message = blockedBy(outcome.error, outcome.path)
      if (transaction.path !== outcome.path || transaction.message !== message) {
        pending = { ...pending, transaction: { ...transaction, path: outcome.path, message } }
        emit({ type: "pending-changed" })
      }
      throw new CoreError("OPERATION_PENDING", `Still blocked: ${message}.`, {
        details: pending.transaction,
      })
    }
    if (outcome.status === "needs-attention") {
      stop(
        new CoreError(
          "WORKSPACE_RECOVERY_REQUIRED",
          `"${outcome.path}" changed while a change was waiting. Open the workspace again to resolve it.`,
          {
            details: {
              ...pending.transaction,
              reason: "unexpected-state",
              path: outcome.path,
              message: outcome.reason,
            },
          },
        ),
        "WORKSPACE_RECOVERY_REQUIRED",
      )
    }
    await finishTransaction(fs, pending.journal.id)
    const { ids, stored } = pending
    pending = null
    // The change that waited may have been one to the configuration.
    const file = await configuration.lookAtFile()
    for (const id of ids) {
      // An issue that the change took off the board is not found, and leaves the index right here.
      const loaded = await load(id).catch(() => null)
      if (loaded !== null) {
        nextId = Math.max(nextId, id + 1)
        remember(loaded.document, loaded.mtimeMs)
      } else {
        attachmentCache.delete(id)
      }
    }
    if (file.rescan) {
      await look(new Map())
    }
    for (const location of stored) {
      emit({ type: "stored-changed", location })
    }
    if (file.announce) {
      emit({ type: "config-changed" })
    }
    emit({ type: "pending-changed" })
    return null
  }

  const configuration = createConfiguration({
    fs,
    environment,
    config: () => config,
    version: () => configVersion,
    blocked: () => configIssues,
    adopt(next, version) {
      const wasRefused = configIssues.length > 0
      config = next
      configVersion = version
      configIssues = []
      if (wasRefused) {
        emit({ type: "problems-changed" })
      }
    },
    reject(issues) {
      if (JSON.stringify(issues) !== JSON.stringify(configIssues)) {
        configIssues = issues
        emit({ type: "problems-changed" })
      }
    },
    assertWritable,
    isWritable: () => stopped === null && pending === null,
    async reconcile() {
      await reconcile()
    },
    rescan: () => look(new Map()),
    load: (id) => load(id),
    activeIssues: summaries,
    problems: () => problems,
    columnOf,
    completed,
    edited,
    issueSteps: (id, current, next, events, path) =>
      issueSteps(
        id,
        { bytes: current.document.bytes, version: current.document.version, mtimeMs: current.mtimeMs },
        next,
        events,
        "migration",
        { path },
      ),
    commit,
    remember(document) {
      forgetProblems(issuePath(document.fields.id))
      remember(document, environment.now())
    },
    emit,
  })

  const lifecycle = createLifecycle({
    fs,
    environment,
    config: () => config,
    assertWritable,
    isWritable: () => stopped === null && pending === null,
    load: (id) => load(id),
    activeIssues: summaries,
    columnOf,
    categoryOf,
    completionFor,
    completed: (document, mtimeMs, edit) => completed(document, mtimeMs, edit, true),
    edited,
    issueSteps: (id, current, next, events, source, relocation) =>
      issueSteps(
        id,
        { bytes: current.document.bytes, version: current.document.version, mtimeMs: current.mtimeMs },
        next,
        events,
        source,
        relocation,
      ),
    async rankChanges(others) {
      const rewrites = await rankRewrites(others)
      const steps: PlannedStep[] = []
      for (const rewrite of rewrites) {
        steps.push(...(await rewriteSteps(rewrite)))
      }
      return {
        ids: rewrites.map((rewrite) => rewrite.id),
        steps,
        remember() {
          for (const rewrite of rewrites) {
            remember(rewrite.next, environment.now())
          }
        },
      }
    },
    commit,
    async adopt(document) {
      // The attachment folder came back with the issue; its Warning is judged against what is there.
      attachmentCache.set(document.fields.id, await attachmentNames(fs, document.fields.id))
      return remember(document, environment.now())
    },
    forget(id) {
      attachmentCache.delete(id)
      if (index.delete(id)) {
        emit({ type: "issue-removed", id })
      }
    },
    emit,
  })

  // Our own writes are reported here too. The look that follows finds the content the index already
  // has and says nothing (spec 11.4). Changes below `.napkid/` and to unrelated files are not followed.
  function lookSoon(): void {
    cancelReconcile?.()
    cancelReconcile = environment.after(WATCH_DEBOUNCE_MS, () => {
      cancelReconcile = null
      void enqueue(reconcile)
    })
  }
  // Of everything below `.napkid/`, only the configuration is another program's to change (spec 11.2).
  const configName = WORKSPACE_PATHS.config.slice(WORKSPACE_PATHS.internal.length + 1)
  const watches: Array<{
    readonly path: string
    readonly follows: (name: string) => boolean
    stop: (() => void) | null
  }> = [
    { path: "", follows: (name) => parseIssueFileName(name).kind !== "not-a-candidate", stop: null },
    { path: WORKSPACE_PATHS.internal, follows: (name) => name === configName, stop: null },
  ]

  /** Starts the watchers that are not running. One that cannot be started is left for the next time. */
  function watch(): void {
    for (const entry of watches) {
      // A look can still be under way when the workspace stops; nothing is started for it then.
      if (entry.stop !== null || stopped !== null) {
        continue
      }
      try {
        entry.stop =
          fs.watchDirectory?.(
            entry.path,
            (name) => {
              if (!closed && stopped === null && (name === null || entry.follows(name))) {
                lookSoon()
              }
            },
            () => {
              // What happened around the end of a watcher was not reported: look once (spec 11.3). It
              // is started again by the next look the user causes, not by this one, so that a folder
              // that cannot be watched does not keep the app looking at it without end.
              entry.stop = null
              if (!closed && stopped === null) {
                lookSoon()
              }
            },
          ) ?? null
      } catch (error) {
        environment.log(
          "warn",
          `"${entry.path === "" ? "The workspace folder" : entry.path}" cannot be watched: ${String(error)}`,
        )
      }
    }
  }
  watch()

  function stopWatching(): void {
    for (const entry of watches) {
      entry.stop?.()
      entry.stop = null
    }
    cancelReconcile?.()
    cancelReconcile = null
  }

  // The first thing in the queue, so that whatever is asked of the session comes after it.
  const started = enqueue(configuration.start)

  const session: WorkspaceSession = {
    workspaceId: parts.state.workspaceId,
    config: () => config,
    configVersion: () => configVersion,
    configIssues: () => [...configIssues],
    listActive() {
      const order = new Map(config.statuses.options.map((option, position) => [option.id, position]))
      return withDuplicateRanks(summaries()).sort(
        (a, b) => (order.get(a.status) ?? 0) - (order.get(b.status) ?? 0) || compareIssues(a, b),
      )
    },
    problems: () => [...problems, ...configuration.problems()],
    getIssue: (id) =>
      enqueue(async () => {
        const { document, mtimeMs } = await load(id)
        return remember(document, mtimeMs)
      }),
    createIssue: (input) => enqueue(() => create(input)),
    applyChange: (id, input) => enqueue(() => change(id, input)),
    moveIssue: (id, target) => enqueue(() => move(id, target)),
    chooseStatus: (id, status) =>
      enqueue(async () => {
        assertWritable()
        const { document } = await load(id, { allowUnknownStatus: true })
        const request: IssueChange = { type: "set-status", value: status, seen: document.fields.status }
        return change(id, request, { allowUnknownStatus: true })
      }),
    refresh: () =>
      enqueue(async () => {
        await reconcile()
        // The window got the focus, or the user asked: a watcher that ended is started again.
        watch()
        return null
      }),
    listRevisions: (id) => enqueue(() => revisionsOf(id)),
    getRevision: (id, number) => enqueue(() => revision(id, number)),
    restoreRevision: (request) => enqueue(() => restore(request)),
    listAttachments: (id) => enqueue(() => attachments(id)),
    importAttachment: (id, file) => enqueue(() => importAttachment(id, file)),
    deleteAttachment: (id, name) => enqueue(() => deleteAttachment(id, name)),
    readAttachment: (id, name) => enqueue(() => readAttachment(id, name)),
    archiveIssue: (id) => enqueue(() => lifecycle.archive(id)),
    unarchiveIssue: (request) => enqueue(() => lifecycle.unarchive(request)),
    trashIssue: (request) => enqueue(() => lifecycle.trash(request)),
    restoreFromTrash: (request) => enqueue(() => lifecycle.restoreFromTrash(request)),
    deletePermanently: (id) => enqueue(() => lifecycle.deletePermanently(id)),
    emptyTrash: () => enqueue(lifecycle.emptyTrash),
    listStored: (location) => enqueue(() => lifecycle.list(location)),
    getStored: (request) => enqueue(() => lifecycle.get(request)),
    trashUsage: () => enqueue(lifecycle.usage),
    archiveCompleted: (request) => enqueue(() => lifecycle.archiveCompleted(request)),
    configUsage: () => enqueue(configuration.usage),
    updateConfig: (request) => enqueue(() => configuration.update(request)),
    listConfigRevisions: () => enqueue(configuration.listRevisions),
    getConfigRevision: (revision) => enqueue(() => configuration.getRevision(revision)),
    restoreConfigRevision: (request) => enqueue(() => configuration.restore(request)),
    listTags: () => enqueue(configuration.listTags),
    renameTag: (request) => enqueue(() => configuration.renameTag(request)),
    mergeTags: (request) => enqueue(() => configuration.mergeTags(request)),
    listDrafts: () => enqueue(drafts),
    saveDraft: (request) => enqueue(() => saveDraft(request)),
    discardDraft: (request) => enqueue(() => discardDraft(request)),
    pendingOperation: () => pending?.transaction ?? null,
    retryPendingOperation: () => enqueue(retry),
    on(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async close() {
      if (closed) {
        return
      }
      await tail
      closed = true
      stopRefreshing()
      stopWatching()
      await lock.release().catch((error: unknown) => {
        environment.log("warn", `The workspace lock could not be released: ${String(error)}`)
      })
    },
  }
  return { session, started }
}
