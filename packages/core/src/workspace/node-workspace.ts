import { constants } from "node:fs"
import { access, lstat } from "node:fs/promises"
import { CoreError } from "../errors/core-error"
import type { FileSystem } from "../persistence/file-system"
import { createNodeFileSystem } from "../persistence/node-file-system"
import type { Environment } from "./environment"

/**
 * The filesystem of a workspace directory on disk, given by its absolute path. This is the one place
 * where an absolute path enters the core, and it checks what spec 5.8 asks of the path: it exists, is a
 * directory, is not a symbolic link, and can be read and written.
 */
export async function workspaceDirectory(path: string, environment: Environment): Promise<FileSystem> {
  let entry: Awaited<ReturnType<typeof lstat>>
  try {
    entry = await lstat(path)
  } catch {
    throw new CoreError("WORKSPACE_NOT_FOUND", "The folder does not exist or cannot be reached.")
  }
  if (entry.isSymbolicLink()) {
    throw new CoreError("INVALID_PATH", "The folder is a symbolic link. Open the folder it points to instead.")
  }
  if (!entry.isDirectory()) {
    throw new CoreError("WORKSPACE_NOT_FOUND", "This is not a folder.")
  }
  try {
    await access(path, constants.R_OK | constants.W_OK)
  } catch {
    throw new CoreError("PERMISSION_DENIED", "napkid is not allowed to read and write in this folder.")
  }
  return createNodeFileSystem(path, { onWarning: (message) => environment.log("warn", message) })
}
