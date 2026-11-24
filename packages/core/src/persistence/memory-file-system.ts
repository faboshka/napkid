import {
  type DirEntry,
  type FileStat,
  type FileSystem,
  FileSystemError,
  joinPath,
  parentPath,
  pathSegments,
} from "./file-system"

type Node =
  | { readonly kind: "file"; readonly data: Uint8Array; readonly mtimeMs: number }
  | { readonly kind: "directory"; readonly mtimeMs: number }
  | { readonly kind: "symlink"; readonly mtimeMs: number }

export interface MemoryFileSystem extends FileSystem {
  /** Places a symbolic link, which no call of the interface can create. */
  addSymlink(path: string): void
  /** The directories that are being watched, one entry for each watcher. */
  watched(): string[]
  /** Ends the watchers of a directory, the way the system does when it takes a watcher back. */
  endWatchers(directory: string): void
  /** An independent copy, for running several continuations from one state. */
  clone(): MemoryFileSystem
}

export interface MemoryFileSystemOptions {
  /** Supplies modification times. Defaults to a counter, so every write gets a later time. */
  readonly now?: () => number
}

/**
 * A workspace directory held in memory, with the same rules and failures as the Node.js adapter. The
 * shared contract tests keep the two alike. For tests: fast, and with no state outside the object.
 */
export function createMemoryFileSystem(options: MemoryFileSystemOptions = {}): MemoryFileSystem {
  return build(new Map(), options)
}

function build(nodes: Map<string, Node>, options: MemoryFileSystemOptions): MemoryFileSystem {
  let ticks = 0
  const watchers = new Set<{ directory: string; listener: (name: string | null) => void; onEnd: () => void }>()
  /** Tells the watchers about a path, the way a real directory reports the entry that is in it. */
  const changed = (path: string): void => {
    for (const { directory, listener } of watchers) {
      const prefix = directory === "" ? "" : `${directory}/`
      if (path.startsWith(prefix)) {
        listener(path.slice(prefix.length).split("/")[0] ?? null)
      }
    }
  }
  const now = options.now ?? (() => 1_800_000_000_000 + 1000 * ticks++)

  function lookup(path: string): Node | undefined {
    return path === "" ? { kind: "directory", mtimeMs: 0 } : nodes.get(path)
  }

  /** Checks the directories above a path. Returns false when one of them is missing. */
  function parentsExist(path: string): boolean {
    const segments = pathSegments(path)
    for (let depth = 1; depth < segments.length; depth += 1) {
      const node = nodes.get(segments.slice(0, depth).join("/"))
      if (node === undefined) {
        return false
      }
      if (node.kind === "symlink") {
        throw new FileSystemError("symlink", path)
      }
      if (node.kind !== "directory") {
        throw new FileSystemError("not-a-directory", path)
      }
    }
    return true
  }

  function unlinked(path: string): Node | undefined {
    const node = parentsExist(path) ? lookup(path) : undefined
    if (node?.kind === "symlink") {
      throw new FileSystemError("symlink", path)
    }
    return node
  }

  function childrenOf(path: string): string[] {
    const prefix = path === "" ? "" : `${path}/`
    return [...nodes.keys()].filter((key) => key.startsWith(prefix) && key !== path)
  }

  function requireParent(path: string): void {
    const parent = parentPath(path)
    const node = unlinked(parent)
    if (node === undefined) {
      throw new FileSystemError("not-found", path)
    }
    if (node.kind !== "directory") {
      throw new FileSystemError("not-a-directory", path)
    }
  }

  return {
    async readFile(path) {
      const node = unlinked(path)
      if (node === undefined) {
        throw new FileSystemError("not-found", path)
      }
      if (node.kind !== "file") {
        throw new FileSystemError("is-a-directory", path)
      }
      return node.data.slice()
    },

    async stat(path): Promise<FileStat | null> {
      let node: Node | undefined
      try {
        node = parentsExist(path) ? lookup(path) : undefined
      } catch (error) {
        if (error instanceof FileSystemError && error.reason === "not-a-directory") {
          return null
        }
        throw error
      }
      if (node === undefined) {
        return null
      }
      return { kind: node.kind, size: node.kind === "file" ? node.data.byteLength : 0, mtimeMs: node.mtimeMs }
    },

    async list(path): Promise<DirEntry[]> {
      const node = unlinked(path)
      if (node === undefined) {
        throw new FileSystemError("not-found", path)
      }
      if (node.kind !== "directory") {
        throw new FileSystemError("not-a-directory", path)
      }
      const depth = pathSegments(path).length + 1
      return childrenOf(path)
        .filter((key) => key.split("/").length === depth)
        .map((key) => ({ name: key.slice(key.lastIndexOf("/") + 1), kind: (nodes.get(key) as Node).kind }))
    },

    async makeDir(path) {
      const segments = pathSegments(path)
      for (let depth = 1; depth <= segments.length; depth += 1) {
        const current = segments.slice(0, depth).join("/")
        const node = unlinked(current)
        if (node === undefined) {
          nodes.set(current, { kind: "directory", mtimeMs: now() })
          changed(current)
        } else if (node.kind !== "directory") {
          throw new FileSystemError("not-a-directory", current)
        }
      }
    },

    async createExclusive(path, data) {
      if (unlinked(path) !== undefined) {
        throw new FileSystemError("already-exists", path)
      }
      requireParent(path)
      nodes.set(path, { kind: "file", data: data.slice(), mtimeMs: now() })
      changed(path)
    },

    async rename(from, to) {
      if (pathSegments(from).length === 0 || pathSegments(to).length === 0) {
        throw new FileSystemError("invalid-path", "")
      }
      const source = unlinked(from)
      const target = unlinked(to)
      if (source === undefined) {
        throw new FileSystemError("not-found", from)
      }
      if (target?.kind === "directory") {
        throw new FileSystemError("already-exists", to)
      }
      requireParent(to)
      if (source.kind === "directory" && target !== undefined) {
        throw new FileSystemError("not-a-directory", to)
      }
      const moved = [from, ...childrenOf(from)]
      for (const key of moved) {
        const node = nodes.get(key) as Node
        nodes.delete(key)
        nodes.set(joinPath(to, key.slice(from.length + 1)), node)
      }
      changed(from)
      changed(to)
    },

    async remove(path) {
      if (pathSegments(path).length === 0) {
        throw new FileSystemError("invalid-path", path)
      }
      if (!parentsExist(path) || !nodes.has(path)) {
        throw new FileSystemError("not-found", path)
      }
      for (const key of [path, ...childrenOf(path)]) {
        nodes.delete(key)
      }
      changed(path)
    },

    watchDirectory(directory, listener, onEnd) {
      if (lookup(directory)?.kind !== "directory") {
        throw new FileSystemError("not-found", directory)
      }
      const watcher = { directory, listener, onEnd }
      watchers.add(watcher)
      return () => {
        watchers.delete(watcher)
      }
    },

    addSymlink(path) {
      nodes.set(path, { kind: "symlink", mtimeMs: now() })
    },

    watched: () => [...watchers].map((watcher) => watcher.directory),

    endWatchers(directory) {
      for (const watcher of [...watchers]) {
        if (watcher.directory === directory) {
          watchers.delete(watcher)
          watcher.onEnd()
        }
      }
    },

    clone() {
      return build(new Map(nodes), options)
    },
  }
}
