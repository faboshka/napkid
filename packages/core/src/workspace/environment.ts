import { randomUUID } from "node:crypto"
import { hostname } from "node:os"

/**
 * Everything the core needs from the outside world besides the filesystem (spec 4.4). Tests replace it,
 * so time, IDs, and the fate of other processes are under their control.
 */
export interface Environment {
  /** Milliseconds since the epoch. */
  now(): number
  /** A new random UUID. */
  randomId(): string
  readonly hostName: string
  readonly processId: number
  readonly appVersion: string
  isProcessAlive(processId: number): boolean
  /** Calls back at the given interval until the returned function is called. */
  repeat(intervalMs: number, callback: () => void): () => void
  /** Calls back once after the given time, unless the returned function is called first. */
  after(delayMs: number, callback: () => void): () => void
  log(level: "info" | "warn" | "error", message: string): void
}

function isProcessAlive(processId: number): boolean {
  try {
    process.kill(processId, 0)
    return true
  } catch (error) {
    // "Not permitted" means the process exists and belongs to someone else.
    return typeof error === "object" && error !== null && "code" in error && error.code === "EPERM"
  }
}

export interface NodeEnvironmentOptions {
  readonly appVersion: string
  readonly log?: Environment["log"]
}

/** The environment of a real process. */
export function createNodeEnvironment(options: NodeEnvironmentOptions): Environment {
  return {
    now: () => Date.now(),
    randomId: () => randomUUID(),
    hostName: hostname(),
    processId: process.pid,
    appVersion: options.appVersion,
    isProcessAlive,
    repeat(intervalMs, callback) {
      const timer = setInterval(callback, intervalMs)
      // A background refresh must not keep the process alive on its own.
      timer.unref()
      return () => clearInterval(timer)
    },
    after(delayMs, callback) {
      const timer = setTimeout(callback, delayMs)
      timer.unref()
      return () => clearTimeout(timer)
    },
    log: options.log ?? (() => undefined),
  }
}
