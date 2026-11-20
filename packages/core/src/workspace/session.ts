import {
  type CreateIssueInput,
  CreateIssueInputSchema,
  type DiscardDraftRequest,
  DiscardDraftRequestSchema,
  type EmergencyDraft,
  err,
  formatTimestamp,
  type IpcResult,
  type IssueChange,
  IssueChangeSchema,
  type IssueDetail,
  type IssueSummary,
  type MoveTarget,
  MoveTargetSchema,
  ok,
  type SaveDraftRequest,
  SaveDraftRequestSchema,
  type WorkspaceConfig,
  type WorkspaceProblem,
} from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import { type RevisionEvent, type RevisionSource, readHead, renderRevisionMetadata } from "../history/revisions"
import { statusProblem } from "../issues/classify"
import { editIssueFile, type IssueDocument, type IssueEdit, renderNewIssue } from "../issues/issue-file"
import { parseIssueFileName } from "../issues/issue-id"
import { type Placement, placeInColumn } from "../issues/placement"
import { rankBetween } from "../issues/rank"
import { type FileSystem, FileSystemError, isFileSystemError, toCoreError } from "../persistence/file-system"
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
import { readDrafts, removeDraft, writeDraft } from "./drafts"
import type { Environment } from "./environment"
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

export type WorkspaceEvent =
  | { readonly type: "issue-added" | "issue-changed"; readonly id: number; readonly version: string }
  | { readonly type: "issue-removed"; readonly id: number }
  | { readonly type: "problems-changed" }
  /** The session stopped writing for good; the workspace has to be opened again. */
  | { readonly type: "closed"; readonly code: "WORKSPACE_LOCK_LOST" | "WORKSPACE_RECOVERY_REQUIRED" }

/**
 * An open workspace (spec 4.4, 10.2). Everything that changes it goes through this object, one
 * operation at a time. Methods that can fail return the result envelope of the IPC contract instead of
 * throwing, so every caller has to look at the outcome.
 */
export interface WorkspaceSession {
  readonly workspaceId: string
  config(): WorkspaceConfig
  /** The active issues, column by column in board order. From memory; reads nothing (INV-3). */
  listActive(): IssueSummary[]
  /** The files in the root that cannot be managed (spec 6.8). */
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
  readonly state: WorkspaceState
  readonly issues: readonly IndexedIssue[]
  readonly problems: readonly WorkspaceProblem[]
}

/** Hints from the watcher are collected for this long before the root is looked at (spec 11.2). */
export const WATCH_DEBOUNCE_MS = 200

const FIELD_NAMES = {
  "set-title": "title",
  "set-status": "status",
  "set-priority": "priority",
  "set-due-date": "due_date",
  "set-tags": "tags",
} as const

type StopCode = "WORKSPACE_LOCK_LOST" | "WORKSPACE_RECOVERY_REQUIRED"
type Draft = { -readonly [K in keyof IssueEdit]: IssueEdit[K] }

/** One issue file on its way from what is on disk to what the operation wants there. */
interface Rewrite {
  readonly id: number
  readonly current: { readonly document: IssueDocument; readonly mtimeMs: number }
  readonly next: IssueDocument
  readonly events: readonly RevisionEvent[]
}

function sameValue(a: string | readonly string[] | null, b: string | readonly string[] | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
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

export function createSession(parts: SessionParts): WorkspaceSession {
  const { fs, environment, lock, config } = parts
  const index = new Map<number, IndexedIssue>(parts.issues.map((issue) => [issue.summary.id, issue]))
  let problems = [...parts.problems]
  let nextId = parts.state.nextId
  let pending: { transaction: PendingTransaction; journal: Journal; ids: readonly number[] } | null = null
  let stopped: CoreError | null = null
  let closed = false
  let tail: Promise<unknown> = Promise.resolve()
  let cancelReconcile: (() => void) | null = null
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
        `An earlier change is still waiting for "${pending.transaction.path}". Retry it first.`,
        { details: pending.transaction },
      )
    }
  }

  const stopRefreshing = environment.repeat(LOCK_REFRESH_INTERVAL_MS, () => {
    lock.refresh().catch((error: unknown) => {
      if (error instanceof CoreError && error.code === "WORKSPACE_LOCK_LOST" && stopped === null) {
        halt(error, "WORKSPACE_LOCK_LOST")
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
    const summary = summarize(document, mtimeMs, config)
    const before = index.get(summary.id)
    // The time on disk is not known here, so the next reconciliation reads the file once more and
    // finds the content it already has (spec 11.4).
    index.set(summary.id, { summary, size: document.bytes.byteLength, mtimeMs: Number.NaN, checkedAt: 0 })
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

  async function commit(operation: string, steps: PlannedStep[], ids: readonly number[]): Promise<void> {
    let outcome: Awaited<ReturnType<typeof runTransaction>>
    try {
      outcome = await runTransaction(
        {
          fs,
          id: environment.randomId(),
          now: environment.now(),
          beforeCommit: async () => {
            try {
              await lock.verify()
            } catch (error) {
              if (error instanceof CoreError && error.code === "WORKSPACE_LOCK_LOST") {
                stop(error, "WORKSPACE_LOCK_LOST")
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
          `"${error.path}" was changed by another program just now. Nothing was saved.`,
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
      message: outcome.status === "blocked" ? outcome.error.message : outcome.reason,
      paths: steps.map((step) => (step.op === "put" ? step.target : step.op === "move" ? step.to : step.path)),
      preservedIn: `${WORKSPACE_PATHS.transactions}/${outcome.journal.id}`,
    }
    if (outcome.status === "blocked") {
      pending = { transaction, journal: outcome.journal, ids }
      throw new CoreError(
        "OPERATION_PENDING",
        `The change is recorded but could not be completed: ${outcome.error.message}. Retry when the file is free.`,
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
    steps.push({ op: "put", target: issuePath(id), data: next, before: current?.version ?? null })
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

  async function commitRewrites(operation: string, rewrites: readonly Rewrite[]): Promise<void> {
    const steps: PlannedStep[] = []
    for (const rewrite of rewrites) {
      const { document, mtimeMs } = rewrite.current
      const current = { bytes: document.bytes, version: document.version, mtimeMs }
      steps.push(...(await issueSteps(rewrite.id, current, rewrite.next.bytes, rewrite.events, "application")))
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
    const detail = (): IssueDetail => describeIssue(document, decorated(summarize(document, mtimeMs, config)))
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
    } else {
      const values: Record<Exclude<IssueChange["type"], "set-description">, string | readonly string[] | null> = {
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
        conflict(
          id,
          describeIssue(fresh.document, decorated(summarize(fresh.document, fresh.mtimeMs, config))),
          "The file",
        )
      }
      throw error
    }
    if (request.type === "set-description") {
      // The text is saved now, so its emergency draft has done its job (spec 10.7). If the removal fails
      // the draft is found to hold nothing new the next time the drafts are listed.
      await removeDraft(fs, id, "description").catch((error: unknown) => {
        environment.log("warn", `The draft of issue ${id} could not be removed: ${String(error)}`)
      })
    }
    return describeIssue(next, decorated(summarize(next, environment.now(), config)))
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
    const here = (): IssueSummary => decorated(summarize(document, mtimeMs, config))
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
      const own = [...column, summarize(document, mtimeMs, config)].sort(compareIssues)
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
    return decorated(summarize(moved, environment.now(), config))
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

  async function reconcile(): Promise<null> {
    const scan = await scanActiveIssues(fs, config, environment.now(), index)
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
    return null
  }

  async function drafts(): Promise<EmergencyDraft[]> {
    const kept: EmergencyDraft[] = []
    for (const draft of await readDrafts(fs, environment.log)) {
      const reading = await readIssueFile(fs, issuePath(draft.issueId), draft.issueId, config, {
        allowUnknownStatus: true,
      })
      // A crash between a save and the removal of its draft leaves a draft with the saved text.
      const same = reading.kind === "issue" ? editIssueFile(reading.document, { description: draft.text }) : null
      if (same?.ok === true && !same.changed) {
        await removeDraft(fs, draft.issueId, draft.type)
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
    await removeDraft(fs, parsedRequest.data.issueId, parsedRequest.data.type)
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
      throw new CoreError("OPERATION_PENDING", `Still blocked: ${outcome.error.message}.`, {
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
    const { ids } = pending
    pending = null
    for (const id of ids) {
      const loaded = await load(id).catch(() => null)
      if (loaded !== null) {
        nextId = Math.max(nextId, id + 1)
        remember(loaded.document, loaded.mtimeMs)
      }
    }
    return null
  }

  // Our own writes are reported here too. The look that follows finds the content the index already
  // has and says nothing (spec 11.4). Changes below `.napkid/` and to unrelated files are not followed.
  const unwatch = fs.watchRoot?.((name) => {
    if (closed || stopped !== null || (name !== null && parseIssueFileName(name).kind === "not-a-candidate")) {
      return
    }
    cancelReconcile?.()
    cancelReconcile = environment.after(WATCH_DEBOUNCE_MS, () => {
      cancelReconcile = null
      void enqueue(reconcile)
    })
  })

  function stopWatching(): void {
    unwatch?.()
    cancelReconcile?.()
    cancelReconcile = null
  }

  return {
    workspaceId: parts.state.workspaceId,
    config: () => config,
    listActive() {
      const order = new Map(config.statuses.options.map((option, position) => [option.id, position]))
      return withDuplicateRanks(summaries()).sort(
        (a, b) => (order.get(a.status) ?? 0) - (order.get(b.status) ?? 0) || compareIssues(a, b),
      )
    },
    problems: () => [...problems],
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
    refresh: () => enqueue(reconcile),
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
}
