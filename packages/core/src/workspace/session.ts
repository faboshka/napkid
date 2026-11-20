import {
  type CreateIssueInput,
  CreateIssueInputSchema,
  err,
  formatTimestamp,
  type IpcResult,
  type IssueChange,
  IssueChangeSchema,
  type IssueDetail,
  type IssueSummary,
  ok,
  type WorkspaceConfig,
  type WorkspaceProblem,
} from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import { type RevisionEvent, type RevisionSource, readHead, renderRevisionMetadata } from "../history/revisions"
import { editIssueFile, type IssueDocument, type IssueEdit, renderNewIssue } from "../issues/issue-file"
import { INITIAL_RANK, rankBetween } from "../issues/rank"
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
import type { Environment } from "./environment"
import { LOCK_REFRESH_INTERVAL_MS, type WorkspaceLock } from "./lock"
import { issuePath, revisionPaths, WORKSPACE_PATHS } from "./paths"
import {
  compareIssues,
  describeIssue,
  duplicateProblem,
  findDuplicate,
  readIssueFile,
  summarize,
  withDuplicateRanks,
} from "./scan"
import { readState, renderState, type WorkspaceState } from "./state"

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
  readonly issues: readonly IssueSummary[]
  readonly problems: readonly WorkspaceProblem[]
}

const FIELD_NAMES = {
  "set-title": "title",
  "set-status": "status",
  "set-priority": "priority",
  "set-due-date": "due_date",
  "set-tags": "tags",
} as const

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
  const index = new Map<number, IssueSummary>(parts.issues.map((issue) => [issue.id, issue]))
  let problems = [...parts.problems]
  let nextId = parts.state.nextId
  let pending: { transaction: PendingTransaction; journal: Journal; ids: readonly number[] } | null = null
  let stopped: CoreError | null = null
  let closed = false
  let tail: Promise<unknown> = Promise.resolve()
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

  function stop(error: CoreError & { code: "WORKSPACE_LOCK_LOST" | "WORKSPACE_RECOVERY_REQUIRED" }): never {
    stopped = error
    stopRefreshing()
    emit({ type: "closed", code: error.code })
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
        stopped = error
        stopRefreshing()
        emit({ type: "closed", code: "WORKSPACE_LOCK_LOST" })
      } else if (stopped === null) {
        environment.log("warn", `The workspace lock could not be refreshed: ${String(error)}`)
      }
    })
  })

  function decorated(summary: IssueSummary): IssueSummary {
    const sharesRank =
      summary.rank !== null &&
      [...index.values()].some(
        (other) => other.id !== summary.id && other.status === summary.status && other.rank === summary.rank,
      )
    return sharesRank ? (withDuplicateRanks([summary, summary])[0] as IssueSummary) : summary
  }

  /** Reads an issue file again and brings the index and the problem list in line with it. */
  async function load(id: number): Promise<{ document: IssueDocument; mtimeMs: number }> {
    const path = issuePath(id)
    let reading = await readIssueFile(fs, path, id, config)
    if (reading.kind === "issue") {
      // A second file for the same ID makes both unmanageable, however sound this one is (spec 6.8).
      const other = await findDuplicate(fs, id, path)
      if (other !== null) {
        reading = { kind: "problem", problem: duplicateProblem(path, id, other) }
      }
    }
    const hadProblem = problems.some((entry) => entry.path === path)
    if (reading.kind === "issue") {
      if (hadProblem) {
        problems = problems.filter((entry) => entry.path !== path)
        emit({ type: "problems-changed" })
      }
      return reading
    }
    if (index.delete(id)) {
      emit({ type: "issue-removed", id })
    }
    if (reading.kind === "missing") {
      throw new CoreError("ISSUE_NOT_FOUND", `Issue ${id} does not exist among the active issues.`)
    }
    const known = problems.some((entry) => entry.path === path && entry.code === reading.problem.code)
    if (!known) {
      problems = [...problems.filter((entry) => entry.path !== path), reading.problem]
      emit({ type: "problems-changed" })
    }
    throw new CoreError("ISSUE_READ_ONLY", `Issue ${id} cannot be changed in napkid. ${reading.problem.message}`, {
      details: reading.problem,
    })
  }

  function remember(document: IssueDocument, mtimeMs: number, added: boolean): IssueDetail {
    const summary = summarize(document, mtimeMs, config)
    const changed = index.get(summary.id)?.version !== summary.version
    index.set(summary.id, summary)
    if (added || changed) {
      emit({ type: added ? "issue-added" : "issue-changed", id: summary.id, version: summary.version })
    }
    return describeIssue(document, decorated(summary))
  }

  /** A rank that puts an issue in front of every ranked issue of a column. */
  function topRank(status: string, except: number | null): string {
    const first = [...index.values()]
      .filter((issue) => issue.status === status && issue.id !== except && issue.rank !== null)
      .sort(compareIssues)[0]
    if (first?.rank === undefined || first.rank === null) {
      return INITIAL_RANK
    }
    // Without room in front of the first rank the two share it and are ordered by ID, with a Warning on
    // both, until the column is rebalanced (docs/progress.md).
    return rankBetween(null, first.rank) ?? first.rank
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
                stop(error as CoreError & { code: "WORKSPACE_LOCK_LOST" })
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
          {
            details: { path: error.path },
          },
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
      ) as CoreError & { code: "WORKSPACE_RECOVERY_REQUIRED" },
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

  async function change(id: number, input: IssueChange): Promise<IssueDetail> {
    const parsedChange = IssueChangeSchema.safeParse(input)
    if (!parsedChange.success) {
      invalid(parsedChange.error.issues[0]?.message ?? "The change is not valid.")
    }
    const request = parsedChange.data
    assertWritable()
    const { document, mtimeMs } = await load(id)
    const { fields } = document
    const detail = (): IssueDetail => describeIssue(document, decorated(summarize(document, mtimeMs, config)))
    const edit: { -readonly [K in keyof IssueEdit]: IssueEdit[K] } = {}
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
      const current: Record<Exclude<IssueChange["type"], "set-description">, string | readonly string[] | null> = {
        "set-title": fields.title,
        "set-status": fields.status,
        "set-priority": fields.priority,
        "set-due-date": fields.dueDate,
        "set-tags": fields.tags,
      }
      const before = current[request.type]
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
        case "set-status": {
          const category = categoryOf(request.value)
          if (category === undefined) {
            invalid(`"${request.value}" is not a status of this workspace.`)
          }
          edit.status = request.value
          edit.rank = topRank(request.value, id)
          if (category === "active" && fields.completedAt !== null) {
            edit.completedAt = null
          } else if (category === "completed" && categoryOf(fields.status) !== "completed") {
            edit.completedAt = formatTimestamp(environment.now())
          }
          break
        }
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

    // What a hand-written file lacks is written with the first change (spec 6.7).
    const missing = (code: string, field: string): boolean =>
      document.warnings.some((warning) => warning.code === code && warning.field === field)
    if (edit.rank === undefined && missing("rank-missing", "rank")) {
      edit.rank = topRank(edit.status ?? fields.status, id)
    }
    if (fields.createdAt === null && !missing("timestamp-invalid", "created_at")) {
      edit.createdAt = formatTimestamp(mtimeMs)
    }
    edit.updatedAt = formatTimestamp(environment.now())

    const result = editIssueFile(document, edit)
    if (!result.ok) {
      throw new CoreError("INVALID_MARKDOWN", result.message)
    }
    const steps = await issueSteps(
      id,
      { bytes: document.bytes, version: document.version, mtimeMs },
      result.document.bytes,
      events,
      "application",
    )
    try {
      await commit(`Change issue ${id}`, steps, [id])
    } catch (error) {
      if (error instanceof CoreError && error.code === "ISSUE_CONFLICT") {
        const fresh = await load(id)
        conflict(
          id,
          describeIssue(fresh.document, decorated(summarize(fresh.document, fresh.mtimeMs, config))),
          "The file",
        )
      }
      throw error
    }
    return remember(result.document, environment.now(), false)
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
    const stored = await readState(fs)
    let id = Math.max(nextId, stored?.state.nextId ?? 1)
    while ((await fs.stat(issuePath(id))) !== null) {
      id += 1
    }
    const now = environment.now()
    const rendered = renderNewIssue({
      id,
      title: request.title,
      status,
      rank: topRank(status, null),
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
    await commit(`Create issue ${id}`, steps, [id])
    nextId = id + 1
    return remember(rendered.document, now, true)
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
        ) as CoreError & { code: "WORKSPACE_RECOVERY_REQUIRED" },
      )
    }
    await finishTransaction(fs, pending.journal.id)
    const { ids } = pending
    pending = null
    for (const id of ids) {
      const loaded = await load(id).catch(() => null)
      if (loaded !== null) {
        nextId = Math.max(nextId, id + 1)
        remember(loaded.document, loaded.mtimeMs, !index.has(id))
      }
    }
    return null
  }

  return {
    workspaceId: parts.state.workspaceId,
    config: () => config,
    listActive() {
      const order = new Map(config.statuses.options.map((option, position) => [option.id, position]))
      return withDuplicateRanks([...index.values()]).sort(
        (a, b) => (order.get(a.status) ?? 0) - (order.get(b.status) ?? 0) || compareIssues(a, b),
      )
    },
    problems: () => [...problems],
    getIssue: (id) =>
      enqueue(async () => {
        const { document, mtimeMs } = await load(id)
        return remember(document, mtimeMs, !index.has(id))
      }),
    createIssue: (input) => enqueue(() => create(input)),
    applyChange: (id, input) => enqueue(() => change(id, input)),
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
      await lock.release().catch((error: unknown) => {
        environment.log("warn", `The workspace lock could not be released: ${String(error)}`)
      })
    },
  }
}
