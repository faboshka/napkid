import { constants } from "node:fs"
import { access, lstat, mkdir, rmdir, stat } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { isDeepStrictEqual } from "node:util"
import type { WorkspaceConfig } from "@napkid/contracts"
import {
  type Environment,
  type FileSystem,
  FileSystemError,
  issueFileName,
  openWorkspace,
  type PopulateIssue,
  populateWorkspace,
  type WorkspaceSession,
} from "@napkid/core"
import { MigratorError } from "../errors.ts"

// Writing the workspace (migrator spec 21.5, 21.6, 22, 23): the destination is claimed by creating
// it, the core writes into it, the result is opened the way the app opens it, and a failure on the
// way removes what was written and nothing else.

function unusable(message: string): MigratorError {
  return new MigratorError("OUTPUT_UNUSABLE", message)
}

/**
 * Checks the place of the new workspace before anything expensive is done (spec 6.5): nothing may be
 * there, and the folder it goes into must exist and be writable. Returns the absolute path.
 */
export async function checkDestination(
  output: string,
  /** Fails when the folder cannot be written to. Given by a test, where no system agrees on how to forbid it. */
  writable: (folder: string) => Promise<unknown> = (folder) => access(folder, constants.W_OK),
): Promise<string> {
  const path = resolve(output)
  const present = await lstat(path).then(
    () => true,
    () => false,
  )
  if (present) {
    throw unusable(
      `Something is already at ${path}. The migrator creates the folder of a new workspace itself and never writes into one that exists.`,
    )
  }
  const parent = dirname(path)
  const folder = await stat(parent).catch(() => null)
  if (folder === null || !folder.isDirectory()) {
    throw unusable(`${parent} is not a folder. The folder that the new workspace goes into must exist.`)
  }
  await writable(parent).catch(() => {
    throw unusable(`${parent} cannot be written to. The folder that the new workspace goes into must allow it.`)
  })
  return path
}

/**
 * Creates the folder of the new workspace, which fails when anything is at the path. This one call is
 * what guarantees that nothing is ever overwritten: no check beforehand could (spec 22.1).
 */
export async function claimDestination(path: string): Promise<void> {
  try {
    await mkdir(path)
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : ""
    throw unusable(
      code === "EEXIST"
        ? `Something appeared at ${path} while the project was read. Nothing was written.`
        : `The folder ${path} could not be created (${code || "unknown reason"}). Nothing was written.`,
    )
  }
}

export interface TrackedFileSystem {
  readonly fs: FileSystem
  /** Removes every file and every folder that was created through `fs`, and nothing else (spec 22.3). */
  removeWritten(): Promise<void>
}

/** A filesystem that remembers what was created through it, so that exactly that can be taken away again. */
export function trackWrites(inner: FileSystem): TrackedFileSystem {
  const files = new Set<string>()
  const folders = new Set<string>()
  const forget = (path: string) => {
    for (const known of [files, folders]) {
      for (const one of known) {
        if (one === path || one.startsWith(`${path}/`)) {
          known.delete(one)
        }
      }
    }
  }
  const fs: FileSystem = {
    readFile: (path) => inner.readFile(path),
    stat: (path) => inner.stat(path),
    list: (path) => inner.list(path),
    async makeDir(path) {
      const created: string[] = []
      const segments = path.split("/")
      for (let length = 1; length <= segments.length; length += 1) {
        const prefix = segments.slice(0, length).join("/")
        if ((await inner.stat(prefix)) === null) {
          created.push(prefix)
        }
      }
      // Remembered before the call: a call that fails half-way may have made some of them.
      for (const folder of created) {
        folders.add(folder)
      }
      await inner.makeDir(path)
    },
    async createExclusive(path, data) {
      try {
        await inner.createExclusive(path, data)
      } catch (error) {
        // A file that was there already is not ours. Any other failure may leave a part of ours behind.
        if (!(error instanceof FileSystemError && error.reason === "already-exists")) {
          files.add(path)
        }
        throw error
      }
      files.add(path)
    },
    async rename(from, to) {
      await inner.rename(from, to)
      // What was ours under the old name is ours under the new one, with everything in it.
      const moved = (path: string) => (path === from ? to : `${to}${path.slice(from.length)}`)
      const inside = (path: string) => path === from || path.startsWith(`${from}/`)
      const movedFiles = [...files].filter(inside)
      const movedFolders = [...folders].filter(inside)
      forget(from)
      for (const file of movedFiles) {
        files.add(moved(file))
      }
      for (const folder of movedFolders) {
        folders.add(moved(folder))
      }
      if (movedFiles.length + movedFolders.length === 0) {
        // A file that was put together elsewhere and moved into place: it is here because of us.
        files.add(to)
      }
    },
    async remove(path) {
      await inner.remove(path)
      forget(path)
    },
  }
  const gone = (error: unknown): void => {
    if (!(error instanceof FileSystemError && error.reason === "not-found")) {
      throw error
    }
  }
  return {
    fs,
    async removeWritten() {
      for (const file of [...files].reverse()) {
        await inner.remove(file).catch(gone)
      }
      files.clear()
      // The deepest first, and only a folder that is empty by then: what somebody else put there stays.
      const deepestFirst = [...folders].sort((a, b) => b.split("/").length - a.split("/").length || (a < b ? 1 : -1))
      for (const folder of deepestFirst) {
        const entries = await inner.list(folder).catch((error: unknown) => {
          gone(error)
          return null
        })
        if (entries !== null && entries.length === 0) {
          await inner.remove(folder).catch(gone)
        }
      }
      folders.clear()
    },
  }
}

/**
 * Takes the folder of the workspace away again, when it is empty. Returns false when something is
 * left in it: that is not the migrator's, and it stays (spec 22.3).
 */
export async function releaseDestination(path: string): Promise<boolean> {
  return rmdir(path).then(
    () => true,
    () => false,
  )
}

export interface WorkspaceModel {
  readonly config: WorkspaceConfig
  readonly issues: readonly PopulateIssue[]
}

/** Has the core write the whole workspace (spec 21.5). */
export async function writeWorkspace(fs: FileSystem, environment: Environment, model: WorkspaceModel): Promise<void> {
  const result = await populateWorkspace(fs, environment, { config: model.config, issues: model.issues })
  if (!result.ok) {
    throw new MigratorError("WRITE_FAILED", `The workspace could not be written. ${result.error.message}`)
  }
}

function sameMembers(a: readonly number[], b: readonly number[]): boolean {
  return isDeepStrictEqual(
    [...a].sort((x, y) => x - y),
    [...b].sort((x, y) => x - y),
  )
}

/** What is wrong with the workspace as it opens, or null (spec 23). */
async function faultOf(fs: FileSystem, session: WorkspaceSession, model: WorkspaceModel): Promise<string | null> {
  const [problem] = session.problems()
  if (problem !== undefined) {
    return `${problem.path}: ${problem.message}`
  }
  if (!isDeepStrictEqual(session.config(), model.config)) {
    return "the configuration is not the one that was mapped"
  }
  const expected = {
    active: model.issues.filter((issue) => issue.archivedAt === null),
    archived: [] as PopulateIssue[],
  }
  expected.archived = model.issues.filter((issue) => issue.archivedAt !== null)

  const active = session.listActive()
  if (
    !sameMembers(
      active.map((issue) => issue.id),
      expected.active.map((issue) => issue.id),
    )
  ) {
    return `the board has ${active.length} issues, and ${expected.active.length} were written`
  }
  for (const status of model.config.statuses.options) {
    // Each column in the order of import (spec 15.4).
    const column = active.filter((issue) => issue.status === status.id).map((issue) => issue.id)
    const wanted = expected.active.filter((issue) => issue.status === status.id).map((issue) => issue.id)
    if (!isDeepStrictEqual(column, wanted)) {
      return `the issues of "${status.name}" are not in the order of the import`
    }
  }
  for (const wanted of expected.active) {
    const name = `issue ${wanted.id}`
    const detail = await session.getIssue(wanted.id)
    if (!detail.ok) {
      return `${name}: ${detail.error.message}`
    }
    const [warning] = detail.data.warnings
    if (warning !== undefined) {
      return `${name}: ${warning.message}`
    }
    const read = detail.data
    const same =
      read.title === wanted.title &&
      read.status === wanted.status &&
      read.priority === wanted.priority &&
      read.dueDate === wanted.dueDate &&
      isDeepStrictEqual(read.tags, [...wanted.tags]) &&
      read.createdAt === wanted.createdAt &&
      read.updatedAt === wanted.updatedAt &&
      read.completedAt === wanted.completedAt
    if (!same) {
      return `${name} does not read as it was written`
    }
    const updates = read.updates
    if (
      !isDeepStrictEqual(
        updates.map((update) => update.id),
        wanted.updates.map((update) => update.id),
      )
    ) {
      return `${name} does not have the updates that were written`
    }
    // Every attachment is with its issue, and the text refers to each (spec 23).
    const attached = await session.listAttachments(wanted.id)
    const names = wanted.attachments.map((attachment) => attachment.name).sort()
    if (
      !attached.ok ||
      !isDeepStrictEqual(attached.data.map((attachment) => attachment.name).sort(), names) ||
      attached.data.some((attachment) => !attachment.referenced)
    ) {
      return `${name} does not have the attachments that were written, each referred to by its text`
    }
    // The first revision is the file (INV-6): the history starts with what is there.
    const revisions = await session.listRevisions(wanted.id)
    const first = await session.getRevision(wanted.id, 1)
    const file = new TextDecoder().decode(await fs.readFile(issueFileName(wanted.id)))
    if (
      !revisions.ok ||
      revisions.data.length !== 1 ||
      !first.ok ||
      first.data.damaged ||
      first.data.markdown !== file
    ) {
      return `${name} does not have a first revision that is its file`
    }
  }

  const stored = await session.listStored("archive")
  if (!stored.ok) {
    return stored.error.message
  }
  if (
    !sameMembers(
      stored.data.map((issue) => issue.id),
      expected.archived.map((issue) => issue.id),
    )
  ) {
    return `the archive has ${stored.data.length} issues, and ${expected.archived.length} were written`
  }
  for (const wanted of expected.archived) {
    const name = `archived issue ${wanted.id}`
    const row = stored.data.find((issue) => issue.id === wanted.id)
    const detail = await session.getStored({ id: wanted.id, location: "archive" })
    if (row?.problem != null) {
      return `${name}: ${row.problem}`
    }
    if (!detail.ok) {
      return `${name}: ${detail.error.message}`
    }
    const [warning] = detail.data.issue.warnings
    if (warning !== undefined) {
      return `${name}: ${warning.message}`
    }
    if (detail.data.revisions !== 1 || detail.data.issue.updates.length !== wanted.updates.length) {
      return `${name} does not have its first revision and its updates`
    }
    const names = wanted.attachments.map((attachment) => attachment.name).sort()
    if (!isDeepStrictEqual([...detail.data.attachments].sort(), names)) {
      return `${name} does not have the attachments that were written`
    }
  }

  return null
}

/**
 * Opens the workspace through the core, as the app does, and checks it against what was meant to
 * be written (spec 23). Needs neither `gh` nor a network.
 */
export async function validateWorkspace(
  fs: FileSystem,
  environment: Environment,
  model: WorkspaceModel,
): Promise<void> {
  const invalid = (reason: string) =>
    new MigratorError(
      "WORKSPACE_INVALID",
      // What the core says ends with a full stop of its own.
      `The workspace was written and does not open as it should: ${reason.replace(/\.$/, "")}.`,
    )
  // Looked at before the workspace is opened: opening moves the counter of IDs past every ID it
  // finds, and what is checked here is what was written. The next issue must get an ID that nothing
  // has (INV-8).
  const highest = Math.max(0, ...model.issues.map((issue) => issue.id))
  const next = await fs.readFile(".napkid/state.json").then(
    (bytes): unknown => {
      try {
        const state: unknown = JSON.parse(new TextDecoder().decode(bytes))
        return typeof state === "object" && state !== null && "next_id" in state ? state.next_id : null
      } catch {
        return null
      }
    },
    () => null,
  )
  if (typeof next !== "number" || next <= highest) {
    throw invalid("the counter of IDs is not behind the highest ID")
  }
  const opened = await openWorkspace(fs, environment)
  if (!opened.ok) {
    throw invalid(opened.error.message)
  }
  let fault: string | null
  try {
    fault = await faultOf(fs, opened.data, model)
  } finally {
    await opened.data.close()
  }
  if (fault !== null) {
    throw invalid(fault)
  }
}
