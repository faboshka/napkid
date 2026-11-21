import { type FileSystem, FileSystemError, type FileSystemFailure, joinPath } from "./file-system"

export type MutatingOperation = "makeDir" | "createExclusive" | "rename" | "remove"
export type FileOperation = MutatingOperation | "readFile" | "stat" | "list"

/**
 * Where a simulated crash stops a mutating call:
 * - `before`: nothing of it happened;
 * - `partial`: a new file holds only the first half of its content, a directory lost only part of what
 *   it held. For calls that are all or nothing this is the same as `before`;
 * - `after`: it happened, but the caller never learned so.
 */
export type CrashVariant = "before" | "partial" | "after"

export interface OperationEvent {
  readonly operation: FileOperation
  readonly path: string
  /** The destination of a rename. */
  readonly to?: string
  /** Position among the mutating calls, starting at 0. Absent for reads. */
  readonly mutation?: number
}

export interface FailureRule {
  readonly operation?: FileOperation
  /** Matches the path of the call, or the destination of a rename. */
  readonly path?: string | RegExp
  readonly reason: FileSystemFailure
  /** How many matching calls fail. Defaults to all of them. */
  readonly times?: number
}

export interface FaultPlan {
  /** Stops the "process" at the mutating call with this position. Every later call fails too. */
  readonly crash?: { readonly mutation: number; readonly variant: CrashVariant }
  readonly failures?: readonly FailureRule[]
  /** Runs before each call, for example to change a file the way another program would. */
  readonly intercept?: (event: OperationEvent) => void | Promise<void>
}

/** Thrown by every call from the simulated crash on. Deliberately not a `FileSystemError`. */
export class SimulatedCrash extends Error {
  override readonly name = "SimulatedCrash"
}

export interface FaultFileSystem extends FileSystem {
  /** Number of mutating calls started so far. */
  readonly mutations: number
  readonly crashed: boolean
  readonly log: readonly OperationEvent[]
}

/** Wraps a filesystem and makes it fail or "crash" according to a plan (spec 10.1, 18.3). */
export function createFaultFileSystem(inner: FileSystem, plan: FaultPlan = {}): FaultFileSystem {
  let mutations = 0
  let crashed = false
  const log: OperationEvent[] = []
  const remaining = new Map<FailureRule, number>()

  function matches(rule: FailureRule, event: OperationEvent): boolean {
    if (rule.operation !== undefined && rule.operation !== event.operation) {
      return false
    }
    if (rule.path === undefined) {
      return true
    }
    const test = (path: string | undefined): boolean =>
      path !== undefined && (typeof rule.path === "string" ? rule.path === path : (rule.path as RegExp).test(path))
    return test(event.path) || test(event.to)
  }

  async function enter(operation: FileOperation, path: string, to?: string): Promise<OperationEvent> {
    if (crashed) {
      throw new SimulatedCrash("The process has crashed")
    }
    const mutating = operation !== "readFile" && operation !== "stat" && operation !== "list"
    const event: OperationEvent = {
      operation,
      path,
      ...(to === undefined ? {} : { to }),
      ...(mutating ? { mutation: mutations } : {}),
    }
    if (mutating) {
      mutations += 1
    }
    log.push(event)
    await plan.intercept?.(event)
    for (const rule of plan.failures ?? []) {
      const left = remaining.get(rule) ?? rule.times ?? Number.POSITIVE_INFINITY
      if (left > 0 && matches(rule, event)) {
        remaining.set(rule, left - 1)
        throw new FileSystemError(rule.reason, path)
      }
    }
    return event
  }

  async function mutate(event: OperationEvent, whole: () => Promise<void>, part?: () => Promise<void>): Promise<void> {
    const crash = plan.crash
    if (crash === undefined || crash.mutation !== event.mutation) {
      await whole()
      return
    }
    crashed = true
    if (crash.variant === "after") {
      await whole()
    } else if (crash.variant === "partial") {
      await part?.()
    }
    throw new SimulatedCrash(`Crashed ${crash.variant} ${event.operation} ${event.path}`)
  }

  const watchDirectory = inner.watchDirectory?.bind(inner)

  return {
    get mutations() {
      return mutations
    },
    get crashed() {
      return crashed
    },
    log,

    ...(watchDirectory === undefined ? {} : { watchDirectory }),

    async readFile(path) {
      await enter("readFile", path)
      return inner.readFile(path)
    },
    async stat(path) {
      await enter("stat", path)
      return inner.stat(path)
    },
    async list(path) {
      await enter("list", path)
      return inner.list(path)
    },
    async makeDir(path) {
      const event = await enter("makeDir", path)
      await mutate(event, () => inner.makeDir(path))
    },
    async createExclusive(path, data) {
      const event = await enter("createExclusive", path)
      await mutate(
        event,
        () => inner.createExclusive(path, data),
        () => inner.createExclusive(path, data.subarray(0, Math.floor(data.byteLength / 2))),
      )
    },
    async rename(from, to) {
      const event = await enter("rename", from, to)
      await mutate(event, () => inner.rename(from, to))
    },
    async remove(path) {
      const event = await enter("remove", path)
      await mutate(
        event,
        () => inner.remove(path),
        async () => {
          const stat = await inner.stat(path)
          if (stat?.kind !== "directory") {
            return
          }
          const first = (await inner.list(path)).map((entry) => entry.name).sort()[0]
          if (first !== undefined) {
            await inner.remove(joinPath(path, first))
          }
        },
      )
    },
  }
}
