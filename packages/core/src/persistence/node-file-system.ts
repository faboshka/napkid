import { type Dirent, type FSWatcher, type Stats, watch } from "node:fs"
import { lstat, mkdir, open, readdir, readFile, rename, rm } from "node:fs/promises"
import { join } from "node:path"
import {
  type DirEntry,
  type FileKind,
  type FileStat,
  type FileSystem,
  FileSystemError,
  type FileSystemFailure,
  parentPath,
  pathSegments,
} from "./file-system"

export interface NodeFileSystemOptions {
  /** Defaults to the platform the process runs on. */
  readonly platform?: NodeJS.Platform
  /** Waits between retries of a rename or remove that another program blocks. */
  readonly sleep?: (milliseconds: number) => Promise<void>
  /** The two calls that are retried, replaceable so tests can make them fail. */
  readonly io?: { readonly rename: typeof rename; readonly rm: typeof rm }
  /** Told about failures that do not fail the operation, such as a directory that cannot be flushed. */
  readonly onWarning?: (message: string) => void
}

/**
 * Waits between attempts of a rename or remove. Other programs (virus scanners, indexers, editors) hold
 * files open for a moment, mostly on Windows; the total is about two seconds (spec 10.1).
 */
export const BUSY_RETRY_DELAYS_MS: readonly number[] = [50, 100, 200, 400, 600, 650]

const FAILURES: Readonly<Record<string, FileSystemFailure>> = {
  ENOENT: "not-found",
  EEXIST: "already-exists",
  ENOTEMPTY: "already-exists",
  EACCES: "permission-denied",
  EPERM: "permission-denied",
  EROFS: "permission-denied",
  ENOSPC: "disk-full",
  EDQUOT: "disk-full",
  EBUSY: "busy",
  ETXTBSY: "busy",
  ENOTDIR: "not-a-directory",
  EISDIR: "is-a-directory",
  ELOOP: "symlink",
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code
  }
  return ""
}

function kindOf(entry: Stats | Dirent): FileKind {
  if (entry.isSymbolicLink()) {
    return "symlink"
  }
  if (entry.isFile()) {
    return "file"
  }
  return entry.isDirectory() ? "directory" : "other"
}

/** The production adapter: a directory on disk, given by its absolute path. */
export function createNodeFileSystem(root: string, options: NodeFileSystemOptions = {}): FileSystem {
  const platform = options.platform ?? process.platform
  const sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)))
  const io = options.io ?? { rename, rm }

  function fail(error: unknown, path: string): never {
    if (error instanceof FileSystemError) {
      throw error
    }
    throw new FileSystemError(FAILURES[errorCode(error)] ?? "io", path, { cause: error })
  }

  async function entryAt(absolute: string): Promise<Stats | null> {
    try {
      return await lstat(absolute)
    } catch (error) {
      const code = errorCode(error)
      if (code === "ENOENT" || code === "ENOTDIR") {
        return null
      }
      throw error
    }
  }

  /**
   * The absolute path for a workspace path, after checking every directory on the way to it: none may
   * be a symbolic link (INV-10), and a file in the way is reported as such. The last segment is the
   * caller's to judge.
   *
   * What is in the way is decided here, by looking, and not from the error of a later call: for a file
   * where a directory belongs, Windows answers "not found" and other systems "not a directory".
   */
  async function locate(path: string): Promise<{ absolute: string; parentExists: boolean }> {
    const segments = pathSegments(path)
    let absolute = root
    let parentExists = true
    try {
      for (const segment of segments.slice(0, -1)) {
        absolute = join(absolute, segment)
        const entry = await entryAt(absolute)
        if (entry === null) {
          parentExists = false
          break
        }
        if (entry.isSymbolicLink()) {
          throw new FileSystemError("symlink", path)
        }
        if (!entry.isDirectory()) {
          throw new FileSystemError("not-a-directory", path)
        }
      }
    } catch (error) {
      fail(error, path)
    }
    return { absolute: join(root, ...segments), parentExists }
  }

  /** As `locate`, and the entry itself must not be a symbolic link either. */
  async function locateUnlinked(
    path: string,
  ): Promise<{ absolute: string; entry: Stats | null; parentExists: boolean }> {
    const { absolute, parentExists } = await locate(path)
    try {
      const entry = parentExists ? await entryAt(absolute) : null
      if (entry?.isSymbolicLink()) {
        throw new FileSystemError("symlink", path)
      }
      return { absolute, entry, parentExists }
    } catch (error) {
      return fail(error, path)
    }
  }

  // A rename or a removal is durable only once the directory holding the name is flushed. Windows has no
  // such call and does not need one; elsewhere a failure here does not undo the change (spec 10.3).
  async function flushDirectory(path: string): Promise<void> {
    if (platform === "win32") {
      return
    }
    try {
      const handle = await open(join(root, ...pathSegments(path)), "r")
      try {
        await handle.sync()
      } finally {
        await handle.close()
      }
    } catch (error) {
      options.onWarning?.(`Could not flush the folder "${path}": ${errorCode(error) || String(error)}`)
    }
  }

  function isBusy(error: unknown): boolean {
    const code = errorCode(error)
    // Windows reports a file held by another program as "access denied" as often as "busy".
    return code === "EBUSY" || (platform === "win32" && (code === "EPERM" || code === "EACCES"))
  }

  async function retryWhileBusy(path: string, action: () => Promise<void>): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await action()
        return
      } catch (error) {
        const delay = BUSY_RETRY_DELAYS_MS[attempt]
        if (!isBusy(error)) {
          fail(error, path)
        }
        if (delay === undefined) {
          throw new FileSystemError("busy", path, { cause: error })
        }
        await sleep(delay)
      }
    }
  }

  return {
    async readFile(path) {
      const { absolute, entry } = await locateUnlinked(path)
      if (entry === null) {
        throw new FileSystemError("not-found", path)
      }
      if (entry.isDirectory()) {
        throw new FileSystemError("is-a-directory", path)
      }
      try {
        return new Uint8Array(await readFile(absolute))
      } catch (error) {
        return fail(error, path)
      }
    },

    async stat(path): Promise<FileStat | null> {
      try {
        const { absolute, parentExists } = await locate(path)
        const entry = parentExists ? await entryAt(absolute) : null
        return entry === null ? null : { kind: kindOf(entry), size: entry.size, mtimeMs: entry.mtimeMs }
      } catch (error) {
        // Below a file there is nothing, which is an answer and not a failure.
        if (error instanceof FileSystemError && error.reason === "not-a-directory") {
          return null
        }
        return fail(error, path)
      }
    },

    async list(path): Promise<DirEntry[]> {
      const { absolute, entry } = await locateUnlinked(path)
      if (entry === null) {
        throw new FileSystemError("not-found", path)
      }
      if (!entry.isDirectory()) {
        throw new FileSystemError("not-a-directory", path)
      }
      try {
        const entries = await readdir(absolute, { withFileTypes: true })
        return entries.map((item) => ({ name: item.name, kind: kindOf(item) }))
      } catch (error) {
        return fail(error, path)
      }
    },

    async makeDir(path) {
      const segments = pathSegments(path)
      for (let depth = 1; depth <= segments.length; depth += 1) {
        const current = segments.slice(0, depth).join("/")
        const { absolute, entry } = await locateUnlinked(current)
        if (entry?.isDirectory()) {
          continue
        }
        if (entry !== null) {
          throw new FileSystemError("not-a-directory", current)
        }
        try {
          await mkdir(absolute)
        } catch (error) {
          // Another writer may create the same folder at the same moment; that is the result we want.
          if (errorCode(error) !== "EEXIST") {
            fail(error, current)
          }
        }
        await flushDirectory(parentPath(current))
      }
    },

    async createExclusive(path, data) {
      const { absolute, entry, parentExists } = await locateUnlinked(path)
      if (entry !== null) {
        throw new FileSystemError("already-exists", path)
      }
      if (!parentExists) {
        throw new FileSystemError("not-found", path)
      }
      // The exclusive flag still decides: something may appear between the look and the call.
      let created = false
      try {
        const handle = await open(absolute, "wx")
        created = true
        try {
          await handle.writeFile(data)
          await handle.sync()
        } finally {
          await handle.close()
        }
      } catch (error) {
        if (created) {
          // A file cut short by a full disk must not be mistaken for a finished one.
          await rm(absolute, { force: true }).catch(() => undefined)
        }
        fail(error, path)
      }
      await flushDirectory(parentPath(path))
    },

    async rename(from, to) {
      if (pathSegments(from).length === 0 || pathSegments(to).length === 0) {
        throw new FileSystemError("invalid-path", "")
      }
      const source = await locateUnlinked(from)
      const target = await locateUnlinked(to)
      if (source.entry === null) {
        throw new FileSystemError("not-found", from)
      }
      if (target.entry?.isDirectory()) {
        throw new FileSystemError("already-exists", to)
      }
      if (!target.parentExists) {
        throw new FileSystemError("not-found", to)
      }
      // Decided here for the same reason as in `locate`: Windows reports this case as "access denied",
      // which would be taken for a busy file and retried.
      if (source.entry.isDirectory() && target.entry !== null) {
        throw new FileSystemError("not-a-directory", to)
      }
      await retryWhileBusy(to, () => io.rename(source.absolute, target.absolute))
      await flushDirectory(parentPath(to))
      if (parentPath(from) !== parentPath(to)) {
        await flushDirectory(parentPath(from))
      }
    },

    async remove(path) {
      if (pathSegments(path).length === 0) {
        throw new FileSystemError("invalid-path", path)
      }
      const { absolute, parentExists } = await locate(path)
      let entry: Stats | null
      try {
        entry = parentExists ? await entryAt(absolute) : null
      } catch (error) {
        return fail(error, path)
      }
      if (entry === null) {
        throw new FileSystemError("not-found", path)
      }
      // A link is removed as a link: nothing is followed, whatever it points at stays.
      await retryWhileBusy(path, () => io.rm(absolute, { recursive: entry.isDirectory() }))
      await flushDirectory(parentPath(path))
    },

    watchDirectory(path, listener, onEnd) {
      let watcher: FSWatcher
      try {
        watcher = watch(join(root, ...pathSegments(path)), { persistent: false }, (_event, name) => listener(name))
      } catch (error) {
        fail(error, path)
      }
      // The folder went away, or the system ran out of watchers. The runtime has closed the watcher by
      // the time it says so; closing it again does no harm and makes sure of it.
      watcher.once("error", () => {
        watcher.close()
        onEnd()
      })
      return () => watcher.close()
    },
  }
}
