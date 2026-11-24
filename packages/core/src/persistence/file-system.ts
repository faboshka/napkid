import { CoreError } from "../errors/core-error"

export type FileKind = "file" | "directory" | "symlink" | "other"

export interface FileStat {
  readonly kind: FileKind
  readonly size: number
  readonly mtimeMs: number
}

export interface DirEntry {
  readonly name: string
  readonly kind: FileKind
}

/**
 * The only way the core touches a workspace directory (spec 10.1).
 *
 * Paths are relative to the workspace root and use forward slashes; `""` is the root itself. Every
 * adapter enforces INV-10 the same way: a path that is absolute, leaves the root, or passes through a
 * symbolic link is refused. Nothing here follows a symbolic link.
 *
 * A mutating call that returns has been flushed to disk as far as the platform allows, and each one is
 * a single step for crash analysis: `rename` is all or nothing, `createExclusive` may leave a truncated
 * file behind, and `remove` of a directory may leave part of it.
 */
export interface FileSystem {
  readFile(path: string): Promise<Uint8Array>
  /** Describes the entry itself, never the target of a link. `null` when nothing is there. */
  stat(path: string): Promise<FileStat | null>
  list(path: string): Promise<DirEntry[]>
  /** Creates the directory and any missing parents. An existing directory is fine. */
  makeDir(path: string): Promise<void>
  /** Creates a new file. Fails with `already-exists` when anything is at the path. */
  createExclusive(path: string, data: Uint8Array): Promise<void>
  /** Moves a file or directory, replacing a file at the destination in one step. */
  rename(from: string, to: string): Promise<void>
  /** Removes a file, or a directory with everything in it. Fails with `not-found` when nothing is there. */
  remove(path: string): Promise<void>
  /**
   * Tells when something directly in a directory changed, until the returned function is called. `name`
   * is the entry concerned, or `null` when the system did not say. These are hints: they can be
   * missing, late, or repeated, and never replace a look at the directory (spec 11.2). The directory
   * is not followed into: nothing below its entries is reported.
   *
   * A watcher can end by itself: the directory went away, or the system took the watcher back. `onEnd`
   * is then called, once, and nothing is told after it. Throws when the directory cannot be watched at
   * all.
   */
  watchDirectory?(path: string, listener: (name: string | null) => void, onEnd: () => void): () => void
}

export type FileSystemFailure =
  | "not-found"
  | "already-exists"
  | "permission-denied"
  | "disk-full"
  | "busy"
  | "invalid-path"
  | "symlink"
  | "not-a-directory"
  | "is-a-directory"
  | "io"

export class FileSystemError extends Error {
  override readonly name = "FileSystemError"
  readonly reason: FileSystemFailure
  /** Workspace-relative, so it is safe to show and to store. */
  readonly path: string

  constructor(reason: FileSystemFailure, path: string, options: { cause?: unknown } = {}) {
    super(`${DESCRIPTIONS[reason]}: ${path === "" ? "the workspace folder" : path}`, options)
    this.reason = reason
    this.path = path
  }
}

const DESCRIPTIONS: Record<FileSystemFailure, string> = {
  "not-found": "Not found",
  "already-exists": "Already exists",
  "permission-denied": "Permission denied",
  "disk-full": "No space left on the disk",
  busy: "In use by another program",
  "invalid-path": "Not a path inside the workspace",
  symlink: "A symbolic link is in the way",
  "not-a-directory": "Not a folder",
  "is-a-directory": "Is a folder",
  io: "The file system reported an error",
}

export function isFileSystemError(value: unknown, reason?: FileSystemFailure): value is FileSystemError {
  return value instanceof FileSystemError && (reason === undefined || value.reason === reason)
}

const RESERVED_DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i

/**
 * Splits a workspace-relative path into its segments, or refuses it (INV-10, spec 14.7).
 * The rules are the strictest of the supported systems, so a path means the same thing on each of them.
 */
export function pathSegments(path: string): string[] {
  if (path === "") {
    return []
  }
  const segments = path.split("/")
  for (const segment of segments) {
    if (
      segment === "" ||
      segment === "." ||
      segment === ".." ||
      // A backslash is a separator on Windows, a colon names a drive or a stream there.
      /[\\:\0]/.test(segment) ||
      // Windows drops a trailing dot or space, so such a name would alias another one.
      /[. ]$/.test(segment) ||
      RESERVED_DEVICE_NAME.test(segment)
    ) {
      throw new FileSystemError("invalid-path", path)
    }
  }
  return segments
}

export function joinPath(...parts: string[]): string {
  return parts.filter((part) => part !== "").join("/")
}

export function parentPath(path: string): string {
  const cut = path.lastIndexOf("/")
  return cut === -1 ? "" : path.slice(0, cut)
}

export async function listIfPresent(fs: FileSystem, path: string): Promise<DirEntry[]> {
  try {
    return await fs.list(path)
  } catch (error) {
    if (isFileSystemError(error, "not-found")) {
      return []
    }
    throw error
  }
}

export async function removeIfPresent(fs: FileSystem, path: string): Promise<void> {
  try {
    await fs.remove(path)
  } catch (error) {
    if (!isFileSystemError(error, "not-found")) {
      throw error
    }
  }
}

/** The stable code (spec 13.4) for a filesystem failure that an operation could not handle itself. */
export function toCoreError(error: FileSystemError): CoreError {
  switch (error.reason) {
    case "permission-denied":
      return new CoreError("PERMISSION_DENIED", error.message, { cause: error, details: { path: error.path } })
    case "disk-full":
      return new CoreError("DISK_FULL", error.message, { cause: error, details: { path: error.path } })
    case "busy":
      return new CoreError("FILE_BUSY", error.message, { cause: error, details: { path: error.path } })
    case "invalid-path":
    case "symlink":
      return new CoreError("INVALID_PATH", error.message, { cause: error, details: { path: error.path } })
    default:
      return new CoreError("INTERNAL_ERROR", error.message, { cause: error, details: { path: error.path } })
  }
}
