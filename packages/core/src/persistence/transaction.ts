import { formatTimestamp } from "@napkid/contracts"
import { z } from "zod"
import { writeFileDurable } from "./durable-write"
import {
  type FileSystem,
  FileSystemError,
  isFileSystemError,
  joinPath,
  listIfPresent,
  parentPath,
  removeIfPresent,
} from "./file-system"
import { contentHash } from "./hash"

// One mechanism for every change to a workspace: a redo journal (spec 10.4, docs/adr/0008).
//
//   stage    new file contents are written under recovery/transactions/<id>/
//   check    every target is compared with the state the operation expects
//   commit   the journal recovery/transactions/<id>.json appears, in one step
//   apply    the steps run in order; each one is skipped when its result is already in place
//   finish   journal and staging are removed
//
// A crash before the commit leaves staging without a journal, which is discarded. A crash after it
// leaves a journal, which is applied again when the workspace is next opened.

export const TRANSACTIONS_DIRECTORY = ".napkid/recovery/transactions"
export const SET_ASIDE_DIRECTORY = ".napkid/recovery/set-aside"

const HashSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const EntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("file"), hash: HashSchema }),
  z.strictObject({ kind: z.literal("directory") }),
])
const StepSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("put"),
    staged: z.string(),
    target: z.string(),
    /** The hash the target must have before, or `null` when it must not exist. */
    before: HashSchema.nullable(),
    after: HashSchema,
  }),
  z.strictObject({ op: z.literal("move"), from: z.string(), to: z.string(), entry: EntrySchema }),
  z.strictObject({ op: z.literal("remove"), path: z.string(), entry: EntrySchema }),
])
const JournalSchema = z.strictObject({
  format: z.literal(1),
  id: z.string().regex(/^[0-9a-zA-Z-]{1,64}$/),
  created_at: z.string(),
  /** A short name of the operation, for the recovery screen. */
  operation: z.string(),
  steps: z.array(StepSchema),
})

export type JournalStep = z.infer<typeof StepSchema>
export type Journal = z.infer<typeof JournalSchema>
export type ExpectedEntry = z.infer<typeof EntrySchema>

export type PlannedStep =
  | {
      readonly op: "put"
      readonly target: string
      readonly data: Uint8Array
      /** The hash of the content this change is based on, or `null` when the file must not exist yet. */
      readonly before: string | null
    }
  | { readonly op: "move"; readonly from: string; readonly to: string; readonly entry: ExpectedEntry }
  | { readonly op: "remove"; readonly path: string; readonly entry: ExpectedEntry }

export interface TransactionPlan {
  readonly operation: string
  readonly steps: readonly PlannedStep[]
}

export interface TransactionContext {
  readonly fs: FileSystem
  /** Unique among the transactions of a workspace. */
  readonly id: string
  readonly now: number
  /** Runs right before the commit point; a throw aborts the transaction with nothing changed. */
  readonly beforeCommit?: () => Promise<void>
  /** Told after every file that is prepared and after every step that is applied: so many of so many. */
  readonly onProgress?: (done: number, total: number) => void
}

/** A target is not in the state the operation was based on. Nothing was changed (INV-1). */
export class TransactionConflict extends Error {
  override readonly name = "TransactionConflict"
  readonly path: string

  constructor(path: string) {
    super(`"${path}" is not in the state this change was based on.`)
    this.path = path
  }
}

export type ApplyOutcome =
  | { readonly status: "applied" }
  /** A step could not run, for example because another program holds the file. Retrying may help. */
  | { readonly status: "blocked"; readonly path: string; readonly error: FileSystemError }
  /** A target is neither in its state before the step nor in its state after it (spec 10.4). */
  | { readonly status: "needs-attention"; readonly path: string; readonly reason: string }

function stagingDirectory(id: string): string {
  return joinPath(TRANSACTIONS_DIRECTORY, id)
}

function journalPath(id: string): string {
  return joinPath(TRANSACTIONS_DIRECTORY, `${id}.json`)
}

type Observed = { kind: "absent" } | { kind: "file"; hash: string } | { kind: "directory" } | { kind: "other" }

async function observe(fs: FileSystem, path: string): Promise<Observed> {
  const stat = await fs.stat(path)
  if (stat === null) {
    return { kind: "absent" }
  }
  if (stat.kind === "directory") {
    return { kind: "directory" }
  }
  if (stat.kind !== "file") {
    return { kind: "other" }
  }
  return { kind: "file", hash: contentHash(await fs.readFile(path)) }
}

function matches(observed: Observed, entry: ExpectedEntry): boolean {
  return entry.kind === "directory"
    ? observed.kind === "directory"
    : observed.kind === "file" && observed.hash === entry.hash
}

function isBefore(observed: Observed, before: string | null): boolean {
  return before === null ? observed.kind === "absent" : observed.kind === "file" && observed.hash === before
}

/** Runs one step, or skips it when its result is already there. Idempotent (spec 10.4). */
async function applyStep(fs: FileSystem, step: JournalStep): Promise<ApplyOutcome> {
  if (step.op === "put") {
    const target = await observe(fs, step.target)
    if (target.kind === "file" && target.hash === step.after) {
      return { status: "applied" }
    }
    if (!isBefore(target, step.before)) {
      return { status: "needs-attention", path: step.target, reason: "It was changed by something else." }
    }
    const staged = await observe(fs, step.staged)
    if (staged.kind !== "file" || staged.hash !== step.after) {
      return { status: "needs-attention", path: step.target, reason: "The prepared content for it is missing." }
    }
    await fs.makeDir(parentPath(step.target))
    await fs.rename(step.staged, step.target)
    return { status: "applied" }
  }
  if (step.op === "move") {
    const from = await observe(fs, step.from)
    const to = await observe(fs, step.to)
    if (from.kind === "absent" && matches(to, step.entry)) {
      return { status: "applied" }
    }
    if (!matches(from, step.entry)) {
      return { status: "needs-attention", path: step.from, reason: "It was changed by something else." }
    }
    if (to.kind !== "absent") {
      return { status: "needs-attention", path: step.to, reason: "Something is already there." }
    }
    await fs.makeDir(parentPath(step.to))
    await fs.rename(step.from, step.to)
    return { status: "applied" }
  }
  const current = await observe(fs, step.path)
  if (current.kind === "absent") {
    return { status: "applied" }
  }
  if (!matches(current, step.entry)) {
    return { status: "needs-attention", path: step.path, reason: "It was changed by something else." }
  }
  await fs.remove(step.path)
  return { status: "applied" }
}

function stepPath(step: JournalStep): string {
  return step.op === "put" ? step.target : step.op === "move" ? step.to : step.path
}

/** Applies the steps of a journal in order and stops at the first one that cannot run. */
export async function applyJournal(fs: FileSystem, journal: Journal, onApplied?: () => void): Promise<ApplyOutcome> {
  for (const step of journal.steps) {
    try {
      const outcome = await applyStep(fs, step)
      if (outcome.status !== "applied") {
        return outcome
      }
      onApplied?.()
    } catch (error) {
      if (error instanceof FileSystemError) {
        return { status: "blocked", path: stepPath(step), error }
      }
      throw error
    }
  }
  return { status: "applied" }
}

/** Removes what a finished transaction leaves behind. The journal goes first: without it nothing is redone. */
export async function finishTransaction(fs: FileSystem, id: string): Promise<void> {
  await removeIfPresent(fs, journalPath(id))
  await removeIfPresent(fs, stagingDirectory(id))
}

export type TransactionOutcome = ApplyOutcome & { readonly journal: Journal }

/**
 * Runs a transaction up to the end, or up to the point where it has to wait.
 *
 * Throws `TransactionConflict` when a target is not in its expected state, and whatever staging or
 * `beforeCommit` throws; in all these cases nothing in the workspace was changed. Once this function
 * returns, the transaction is committed: the outcome says whether it is also applied.
 */
export async function runTransaction(context: TransactionContext, plan: TransactionPlan): Promise<TransactionOutcome> {
  const { fs, id } = context
  const staging = stagingDirectory(id)
  const steps: JournalStep[] = []
  const total = plan.steps.length + plan.steps.filter((step) => step.op === "put").length
  let done = 0
  const advance = (): void => {
    done += 1
    context.onProgress?.(done, total)
  }
  try {
    await fs.makeDir(staging)
    let index = 0
    for (const step of plan.steps) {
      if (step.op !== "put") {
        steps.push(step)
        continue
      }
      const staged = joinPath(staging, String(index).padStart(4, "0"))
      index += 1
      await fs.createExclusive(staged, step.data)
      advance()
      steps.push({ op: "put", staged, target: step.target, before: step.before, after: contentHash(step.data) })
    }
    for (const step of steps) {
      const path = step.op === "put" ? step.target : step.op === "move" ? step.from : step.path
      const observed = await observe(fs, path)
      const expected = step.op === "put" ? isBefore(observed, step.before) : matches(observed, step.entry)
      if (!expected) {
        throw new TransactionConflict(path)
      }
      if (step.op === "move" && (await fs.stat(step.to)) !== null) {
        throw new TransactionConflict(step.to)
      }
    }
    await context.beforeCommit?.()
  } catch (error) {
    // Nothing is committed yet. A failed cleanup is not worth hiding the reason for: recovery removes
    // staging without a journal the next time the workspace opens.
    await removeIfPresent(fs, staging).catch(() => undefined)
    throw error
  }

  const journal: Journal = {
    format: 1,
    id,
    created_at: formatTimestamp(context.now),
    operation: plan.operation,
    steps,
  }
  const bytes = new TextEncoder().encode(`${JSON.stringify(journal, null, 2)}\n`)
  try {
    await writeFileDurable(fs, journalPath(id), bytes, { stagingDirectory: staging, token: "journal" })
  } catch (error) {
    await removeIfPresent(fs, staging).catch(() => undefined)
    throw error
  }

  const outcome = await applyJournal(fs, journal, advance)
  if (outcome.status === "applied") {
    await finishTransaction(fs, id)
  }
  return { ...outcome, journal }
}

export interface PendingTransaction {
  readonly id: string
  /** `unknown` when the journal cannot be read. */
  readonly operation: string
  readonly reason: "blocked" | "unexpected-state" | "unreadable-journal"
  /** The path that stopped it. */
  readonly path: string
  readonly message: string
  /** Every path the operation touches, in order. */
  readonly paths: readonly string[]
  /** Where the content it was going to write is kept. */
  readonly preservedIn: string
}

export type RecoveryResult =
  | { readonly ok: true; readonly completed: readonly string[]; readonly discarded: readonly string[] }
  | { readonly ok: false; readonly pending: PendingTransaction }

function pending(
  id: string,
  journal: Journal | null,
  outcome: Exclude<ApplyOutcome, { status: "applied" }>,
): PendingTransaction {
  return {
    id,
    operation: journal?.operation ?? "unknown",
    reason: outcome.status === "blocked" ? "blocked" : journal === null ? "unreadable-journal" : "unexpected-state",
    path: outcome.path,
    message: outcome.status === "blocked" ? outcome.error.message : outcome.reason,
    paths: journal?.steps.map(stepPath) ?? [],
    preservedIn: stagingDirectory(id),
  }
}

async function readJournal(fs: FileSystem, id: string): Promise<Journal | null> {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await fs.readFile(journalPath(id)))
    const journal = JournalSchema.parse(JSON.parse(text))
    const staging = `${stagingDirectory(id)}/`
    // A journal names its own staged files and nothing else. One that does not was not written by the app.
    const sound =
      journal.id === id && journal.steps.every((step) => step.op !== "put" || step.staged.startsWith(staging))
    return sound ? journal : null
  } catch (error) {
    if (isFileSystemError(error) && error.reason !== "not-found") {
      throw error
    }
    return null
  }
}

/**
 * Brings a workspace back to a consistent state before it is used (spec 10.5): staging without a journal
 * is discarded, a journal is applied to the end. Stops at the first transaction that cannot be finished
 * and reports it; the workspace must not be opened for editing then.
 */
export async function recoverTransactions(fs: FileSystem): Promise<RecoveryResult> {
  const entries = (await listIfPresent(fs, TRANSACTIONS_DIRECTORY)).sort((a, b) => (a.name < b.name ? -1 : 1))
  const journals = entries
    .filter((entry) => entry.kind === "file" && entry.name.endsWith(".json"))
    .map((entry) => entry.name.slice(0, -".json".length))
    .sort()
  const completed: string[] = []
  const discarded: string[] = []

  for (const entry of entries) {
    if (!journals.includes(entry.name) && !(entry.kind === "file" && entry.name.endsWith(".json"))) {
      await fs.remove(joinPath(TRANSACTIONS_DIRECTORY, entry.name))
      discarded.push(entry.name)
    }
  }
  for (const id of journals) {
    const journal = await readJournal(fs, id)
    if (journal === null) {
      return {
        ok: false,
        pending: pending(id, null, {
          status: "needs-attention",
          path: journalPath(id),
          reason: "The record of an interrupted operation cannot be read.",
        }),
      }
    }
    const outcome = await applyJournal(fs, journal)
    if (outcome.status !== "applied") {
      return { ok: false, pending: pending(id, journal, outcome) }
    }
    await finishTransaction(fs, id)
    completed.push(id)
  }
  return { ok: true, completed, discarded }
}

/**
 * Gives up on a transaction that cannot be finished: the current files stay as they are, and the journal
 * with its staged content moves to `recovery/set-aside/<id>/` for manual use (spec 10.5). Returns the
 * directory. Safe to repeat after an interruption.
 */
export async function setTransactionAside(fs: FileSystem, id: string): Promise<string> {
  if (!/^[0-9a-zA-Z-]{1,64}$/.test(id)) {
    throw new FileSystemError("invalid-path", id)
  }
  const destination = joinPath(SET_ASIDE_DIRECTORY, id)
  await fs.makeDir(destination)
  // The staged content moves first: if this is interrupted, the journal is still there and the
  // transaction is still reported, instead of its content being discarded as uncommitted.
  if ((await fs.stat(stagingDirectory(id))) !== null && (await fs.stat(joinPath(destination, "staged"))) === null) {
    await fs.rename(stagingDirectory(id), joinPath(destination, "staged"))
  }
  if ((await fs.stat(journalPath(id))) !== null) {
    await fs.rename(journalPath(id), joinPath(destination, "journal.json"))
  }
  return destination
}
