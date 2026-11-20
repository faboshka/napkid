import { z } from "zod"
import { parseIssueFileName } from "../issues/issue-id"
import { writeFileDurable } from "../persistence/durable-write"
import { type FileSystem, isFileSystemError, listIfPresent } from "../persistence/file-system"
import type { Environment } from "./environment"
import { WORKSPACE_PATHS } from "./paths"

const StateSchema = z.object({
  format: z.literal(1),
  workspace_id: z.string().min(1),
  next_id: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
})

/** The internal state of a workspace (spec 5.4). */
export interface WorkspaceState {
  readonly workspaceId: string
  /** The next issue ID to hand out. It only grows (INV-8). */
  readonly nextId: number
}

export function renderState(state: WorkspaceState): Uint8Array {
  const value = { format: 1, workspace_id: state.workspaceId, next_id: state.nextId }
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)
}

/** Reads `state.json`. `null` when it is missing or cannot be understood. */
export async function readState(fs: FileSystem): Promise<{ state: WorkspaceState; bytes: Uint8Array } | null> {
  let bytes: Uint8Array
  try {
    bytes = await fs.readFile(WORKSPACE_PATHS.state)
  } catch (error) {
    if (isFileSystemError(error, "not-found")) {
      return null
    }
    throw error
  }
  try {
    const value = StateSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)))
    return { state: { workspaceId: value.workspace_id, nextId: value.next_id }, bytes }
  } catch {
    return null
  }
}

/**
 * The highest issue ID that any name in the workspace stands for (spec 5.4): files in the root, in the
 * archive, and in the trash, and directories in the history. 0 when there is none.
 */
export async function highestSeenId(fs: FileSystem): Promise<number> {
  let highest = 0
  const consider = (id: number): void => {
    if (Number.isSafeInteger(id) && id > highest) {
      highest = id
    }
  }
  for (const directory of ["", WORKSPACE_PATHS.archive, WORKSPACE_PATHS.trash]) {
    for (const entry of await listIfPresent(fs, directory)) {
      const name = parseIssueFileName(entry.name)
      if (name.kind === "canonical" || name.kind === "non-canonical") {
        consider(name.id)
      }
    }
  }
  for (const entry of await listIfPresent(fs, WORKSPACE_PATHS.history)) {
    if (/^[0-9]+$/.test(entry.name)) {
      consider(Number(entry.name))
    }
  }
  return highest
}

/**
 * Loads the state when a workspace opens (spec 5.4): the next ID moves past every ID in use, and a file
 * that is missing or unreadable is rebuilt and written again. The file is not touched otherwise.
 */
export async function loadState(fs: FileSystem, environment: Environment): Promise<WorkspaceState> {
  const stored = await readState(fs)
  const floor = (await highestSeenId(fs)) + 1
  if (stored !== null) {
    return { workspaceId: stored.state.workspaceId, nextId: Math.max(stored.state.nextId, floor) }
  }
  const state: WorkspaceState = { workspaceId: environment.randomId(), nextId: floor }
  environment.log("warn", "state.json was missing or unreadable and has been rebuilt from the files in the workspace.")
  await writeFileDurable(fs, WORKSPACE_PATHS.state, renderState(state), { token: environment.randomId() })
  return state
}
