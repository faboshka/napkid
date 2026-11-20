import type { IpcResult } from "@napkid/contracts"
import { expect } from "vitest"
import { type FileSystem, joinPath } from "../persistence/file-system"
import { createMemoryFileSystem, type MemoryFileSystem } from "../persistence/memory-file-system"
import type { Environment } from "../workspace/environment"
import type { WorkspaceSession } from "../workspace/session"
import { createWorkspace, type OpenOptions, openWorkspace } from "../workspace/workspace"
import { bytes, text } from "./bytes"

export const START_TIME = Date.UTC(2026, 10, 12, 9, 0, 0)

export interface TestEnvironment extends Environment {
  /** Moves the clock forward. */
  advance(milliseconds: number): void
  /** Fires every repeating timer once and waits for what they started. */
  tick(): Promise<void>
  /** Fires the one-shot timers that are waiting, and waits for what they started. */
  elapse(): Promise<void>
  readonly logs: string[]
  readonly alive: Set<number>
  readonly timers: number
}

export interface TestEnvironmentOptions {
  readonly processId?: number
  readonly hostName?: string
  readonly time?: number
  /** First number used for generated IDs; equal seeds give equal IDs. */
  readonly idSeed?: number
}

/** A deterministic environment: a clock that only moves when told to, counted IDs, timers fired by hand. */
export function testEnvironment(options: TestEnvironmentOptions = {}): TestEnvironment {
  let time = options.time ?? START_TIME
  let counter = options.idSeed ?? 1
  const callbacks = new Set<() => void>()
  const delayed = new Set<() => void>()
  const processId = options.processId ?? 100
  const alive = new Set([processId])
  const logs: string[] = []
  return {
    now: () => time,
    randomId: () => `00000000-0000-4000-8000-${String(counter++).padStart(12, "0")}`,
    hostName: options.hostName ?? "test-host",
    processId,
    appVersion: "0.0.0-test",
    isProcessAlive: (pid) => alive.has(pid),
    repeat(_interval, callback) {
      callbacks.add(callback)
      return () => {
        callbacks.delete(callback)
      }
    },
    after(_delay, callback) {
      delayed.add(callback)
      return () => {
        delayed.delete(callback)
      }
    },
    async elapse() {
      for (const callback of [...delayed]) {
        delayed.delete(callback)
        callback()
      }
      await new Promise((resolve) => setImmediate(resolve))
    },
    log: (level, message) => {
      logs.push(`${level}: ${message}`)
    },
    advance(milliseconds) {
      time += milliseconds
    },
    async tick() {
      for (const callback of [...callbacks]) {
        callback()
      }
      await new Promise((resolve) => setImmediate(resolve))
    },
    logs,
    alive,
    get timers() {
      return callbacks.size
    },
  }
}

export function expectOk<T>(result: IpcResult<T>): T {
  if (!result.ok) {
    throw new Error(`Expected success, got ${result.error.code}: ${result.error.message}`)
  }
  return result.data
}

export function expectError<T>(result: IpcResult<T>, code: string): { message: string; details?: unknown } {
  if (result.ok) {
    throw new Error(`Expected ${code}, got success`)
  }
  expect(result.error.code).toBe(code)
  return result.error
}

/** Every file below a directory, as path and text. The lock is left out: it differs from run to run. */
export async function snapshot(fs: FileSystem, directory = ""): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of (await fs.list(directory)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = joinPath(directory, entry.name)
    if (entry.kind === "directory") {
      Object.assign(files, await snapshot(fs, path))
    } else if (path !== ".napkid/lock") {
      files[path] = entry.kind === "file" ? text(await fs.readFile(path)) : `<${entry.kind}>`
    }
  }
  return files
}

/** Writes a file the way another program would: no staging, no journal, no lock. */
export async function writeExternally(fs: FileSystem, path: string, content: string): Promise<void> {
  if ((await fs.stat(path)) !== null) {
    await fs.remove(path)
  }
  await fs.createExclusive(path, bytes(content))
}

export async function readText(fs: FileSystem, path: string): Promise<string> {
  return text(await fs.readFile(path))
}

export interface TestWorkspace {
  readonly fs: MemoryFileSystem
  readonly environment: TestEnvironment
  readonly session: WorkspaceSession
}

/** A new workspace in memory, created and opened through the public API. */
export async function newWorkspace(
  options: { files?: Record<string, string>; config?: (yaml: string) => string } = {},
) {
  const environment = testEnvironment()
  const fs = createMemoryFileSystem({ now: () => environment.now() })
  expectOk(await createWorkspace(fs, environment, { name: "Test" }))
  if (options.config !== undefined) {
    await writeExternally(fs, ".napkid/config.yaml", options.config(await readText(fs, ".napkid/config.yaml")))
  }
  for (const [path, content] of Object.entries(options.files ?? {})) {
    const directory = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ""
    await fs.makeDir(directory)
    await writeExternally(fs, path, content)
  }
  const session = expectOk(await openWorkspace(fs, environment))
  return { fs, environment, session } satisfies TestWorkspace
}

export async function reopen(
  fs: FileSystem,
  environment: Environment,
  options: OpenOptions = {},
): Promise<WorkspaceSession> {
  return expectOk(await openWorkspace(fs, environment, options))
}

/** A minimal valid issue file. */
export function issueText(id: number, extra: string[] = [], body = ""): string {
  return `---\nid: ${id}\ntitle: "Issue ${id}"\nstatus: todo\nrank: "V"\ncreated_at: "2026-11-01T00:00:00Z"\nupdated_at: "2026-11-01T00:00:00Z"\n${extra.map((line) => `${line}\n`).join("")}---\n${body}`
}
