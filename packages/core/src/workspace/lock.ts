import { formatTimestamp } from "@napkid/contracts"
import { z } from "zod"
import { CoreError } from "../errors/core-error"
import { writeFileDurable } from "../persistence/durable-write"
import { type FileSystem, isFileSystemError } from "../persistence/file-system"
import type { Environment } from "./environment"
import { WORKSPACE_PATHS } from "./paths"

// The workspace lock (spec 10.8, docs/_internal/adr/0009): a file created exclusively, naming its holder, which the
// holder rewrites every ten seconds. The file alone proves nothing; what counts is whether its holder can
// still be alive.

export const LOCK_REFRESH_INTERVAL_MS = 10_000
/** A lock refreshed within this time is in use. */
export const LOCK_FRESH_MS = 60_000

const LockRecordSchema = z.object({
  format: z.literal(1),
  instance_id: z.string().min(1),
  host: z.string(),
  pid: z.number().int(),
  app_version: z.string(),
  acquired_at: z.string(),
  refreshed_at: z.string(),
})
export type LockRecord = z.infer<typeof LockRecordSchema>

/**
 * The locks that this process held and has let go of (spec 10.8). A process keeps one of these for as
 * long as it runs and hands it to every lock it takes. An ID gets in when its instance lets go, so a
 * lock that is found with one of them is held by nobody.
 */
export interface FormerLocks {
  has(instanceId: string): boolean
  add(instanceId: string): unknown
}

export type LockJudgement =
  /** The holder is gone. The lock is taken over without asking. */
  | { readonly kind: "stale" }
  /** This process left it behind, in a folder that went away or was copied. It is taken back without asking. */
  | { readonly kind: "own" }
  /** The holder is alive. The workspace cannot be opened. */
  | { readonly kind: "held" }
  /** Nobody can tell. The user has to confirm a takeover, knowing the risk. */
  | { readonly kind: "unknown" }

/** Judges an existing lock (the table of spec 10.8). */
export function judgeLock(
  record: LockRecord | null,
  environment: Environment,
  formerLocks?: FormerLocks,
): LockJudgement {
  if (record === null) {
    return { kind: "unknown" }
  }
  // Checked before anything else: this process is running and may have refreshed the lock a moment
  // ago, which would otherwise read as "held by another window".
  if (
    record.host === environment.hostName &&
    record.pid === environment.processId &&
    formerLocks?.has(record.instance_id) === true
  ) {
    return { kind: "own" }
  }
  const refreshed = Date.parse(record.refreshed_at)
  const fresh = Number.isFinite(refreshed) && environment.now() - refreshed < LOCK_FRESH_MS
  if (record.host !== environment.hostName) {
    return fresh ? { kind: "held" } : { kind: "unknown" }
  }
  if (!environment.isProcessAlive(record.pid)) {
    return { kind: "stale" }
  }
  // A process with that ID is running, but an instance that never refreshes is not the holder any more:
  // most likely the ID was given to another program after a restart.
  return fresh ? { kind: "held" } : { kind: "unknown" }
}

export interface LockHolder {
  readonly host: string
  readonly processId: number
  readonly appVersion: string
  readonly acquiredAt: string
  readonly refreshedAt: string
}

export interface WorkspaceLockedDetails {
  /** `null` when the lock file cannot be read. */
  readonly holder: LockHolder | null
  readonly sameHost: boolean
  /** Present when the user may take the lock over: pass it back as `confirmTakeover`. */
  readonly takeoverToken?: string
}

export interface WorkspaceLock {
  readonly instanceId: string
  /** Throws `WORKSPACE_LOCK_LOST` unless the lock file still names this instance. */
  verify(): Promise<void>
  /** Marks the lock as in use. Throws `WORKSPACE_LOCK_LOST` when it was taken over. */
  refresh(): Promise<void>
  /** Removes the lock file if it is still this instance's. */
  release(): Promise<void>
}

const UNREADABLE = "unreadable"

async function readLock(fs: FileSystem): Promise<LockRecord | null | "absent"> {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await fs.readFile(WORKSPACE_PATHS.lock))
    return LockRecordSchema.parse(JSON.parse(text))
  } catch (error) {
    if (isFileSystemError(error, "not-found")) {
      return "absent"
    }
    if (isFileSystemError(error)) {
      throw error
    }
    return null
  }
}

function encode(record: LockRecord): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(record, null, 2)}\n`)
}

function holderOf(record: LockRecord): LockHolder {
  return {
    host: record.host,
    processId: record.pid,
    appVersion: record.app_version,
    acquiredAt: record.acquired_at,
    refreshedAt: record.refreshed_at,
  }
}

export interface AcquireOptions {
  /** The token of a `WORKSPACE_LOCKED` error whose takeover the user confirmed. */
  readonly confirmTakeover?: string
  /** What this process remembers of its locks. Without it, no lock that is found counts as its own. */
  readonly formerLocks?: FormerLocks
}

/**
 * Takes the workspace lock (INV-14), or throws `WORKSPACE_LOCKED` with the holder in the details.
 * A lock whose holder is known to be gone is taken over and the takeover is logged.
 */
export async function acquireLock(
  fs: FileSystem,
  environment: Environment,
  options: AcquireOptions = {},
): Promise<WorkspaceLock> {
  const instanceId = environment.randomId()
  const acquiredAt = formatTimestamp(environment.now())
  const record = (): LockRecord => ({
    format: 1,
    instance_id: instanceId,
    host: environment.hostName,
    pid: environment.processId,
    app_version: environment.appVersion,
    acquired_at: acquiredAt,
    refreshed_at: formatTimestamp(environment.now()),
  })

  const lost = () =>
    new CoreError("WORKSPACE_LOCK_LOST", "Another napkid instance took over this workspace. It has been closed here.")

  const lock: WorkspaceLock = {
    instanceId,
    async verify() {
      const current = await readLock(fs)
      if (current === null || current === "absent" || current.instance_id !== instanceId) {
        throw lost()
      }
    },
    async refresh() {
      await lock.verify()
      await writeFileDurable(fs, WORKSPACE_PATHS.lock, encode(record()), { token: environment.randomId() })
    },
    async release() {
      try {
        const current = await readLock(fs)
        if (current !== null && current !== "absent" && current.instance_id === instanceId) {
          await fs.remove(WORKSPACE_PATHS.lock)
        }
      } finally {
        // Whatever became of the file, this instance uses the lock no more. Should the file turn up
        // again, in a folder that had gone away or in a copy of it, it is nobody's.
        options.formerLocks?.add(instanceId)
      }
    },
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await fs.createExclusive(WORKSPACE_PATHS.lock, encode(record()))
      return lock
    } catch (error) {
      if (!isFileSystemError(error, "already-exists")) {
        throw error
      }
    }
    const existing = await readLock(fs)
    if (existing === "absent") {
      continue
    }
    const judgement = judgeLock(existing, environment, options.formerLocks)
    const token = existing?.instance_id ?? UNREADABLE
    if (judgement.kind === "held" || (judgement.kind === "unknown" && options.confirmTakeover !== token)) {
      const sameHost = existing?.host === environment.hostName
      const details: WorkspaceLockedDetails = {
        holder: existing === null ? null : holderOf(existing),
        sameHost,
        ...(judgement.kind === "unknown" ? { takeoverToken: token } : {}),
      }
      const message =
        judgement.kind === "held"
          ? sameHost
            ? "This workspace is open in another napkid window."
            : `This workspace is open in napkid on the computer "${existing?.host}".`
          : "This workspace was not closed properly, and napkid cannot tell whether it is still open somewhere else."
      throw new CoreError("WORKSPACE_LOCKED", message, { details })
    }
    environment.log(
      "warn",
      judgement.kind === "own"
        ? "Took back the lock that this napkid had left on the workspace."
        : judgement.kind === "stale"
          ? `Took over the lock of process ${existing?.pid}, which is no longer running.`
          : "Took over the workspace lock after confirmation by the user.",
    )
    // Replacing the file in one step, then reading it back: of two instances doing this at the same
    // moment, the one whose record is gone again finds out here or at its first write.
    await writeFileDurable(fs, WORKSPACE_PATHS.lock, encode(record()), { token: environment.randomId() })
    await lock.verify().catch(() => {
      throw new CoreError("WORKSPACE_LOCKED", "Another napkid instance opened this workspace at the same moment.", {
        details: { holder: null, sameHost: true } satisfies WorkspaceLockedDetails,
      })
    })
    return lock
  }
  throw new CoreError("WORKSPACE_LOCKED", "The workspace lock keeps changing. Try again in a moment.", {
    details: { holder: null, sameHost: true } satisfies WorkspaceLockedDetails,
  })
}
