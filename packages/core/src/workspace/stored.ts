import type { StoredIssue, StoredLocation, TrashUsage, WorkspaceConfig } from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import { attachmentDirectory } from "../issues/attachment-names"
import { formatIssueId, issueFileName, parseIssueFileName } from "../issues/issue-id"
import { type DirEntry, type FileSystem, isFileSystemError, listIfPresent } from "../persistence/file-system"
import { contentHash } from "../persistence/hash"
import type { PlannedStep } from "../persistence/transaction"
import { historyDirectory, WORKSPACE_PATHS } from "./paths"
import { type FileReading, readIssueFile } from "./scan"

// Issues that are not on the board (spec 5.1, 8.7): archived ones in `.napkid/archive/`, trashed ones
// in `.napkid/trash/`, each with its attachment folder beside it under the same relative path as in
// the root. That is what keeps a reference in the text valid wherever the issue is.

const DIRECTORIES: Readonly<Record<StoredLocation, string>> = {
  archive: WORKSPACE_PATHS.archive,
  trash: WORKSPACE_PATHS.trash,
}

export function storedIssuePath(location: StoredLocation, id: number): string {
  return `${DIRECTORIES[location]}/${issueFileName(id)}`
}

export function storedAttachmentDirectory(location: StoredLocation, id: number): string {
  return `${DIRECTORIES[location]}/${attachmentDirectory(id)}`
}

/**
 * Reads an archived or trashed issue file. Whether its status still exists is not judged here: that is
 * for the moment the issue comes back (spec 8.8, 8.10).
 */
export function readStoredIssue(
  fs: FileSystem,
  location: StoredLocation,
  id: number,
  config: WorkspaceConfig,
): Promise<FileReading> {
  return readIssueFile(fs, storedIssuePath(location, id), id, config, { allowUnknownStatus: true })
}

/** Where an issue is kept, when it is in the archive or in the trash. */
export async function storedLocationOf(fs: FileSystem, id: number): Promise<StoredLocation | null> {
  for (const location of ["archive", "trash"] as const) {
    if ((await fs.stat(storedIssuePath(location, id)))?.kind === "file") {
      return location
    }
  }
  return null
}

/**
 * The rows of the Archive view or of the Trash view (spec 8.8, 8.10), by ID. Other programs are not
 * meant to change these folders (spec 11.1), so what is found is judged here, when it is used: a file
 * that cannot be read as the issue its name stands for is listed with the reason, never left out
 * (INV-13). Names that are not issue file names are none of napkid's business.
 */
export async function listStoredIssues(
  fs: FileSystem,
  location: StoredLocation,
  config: WorkspaceConfig,
): Promise<StoredIssue[]> {
  const rows: StoredIssue[] = []
  for (const entry of await listIfPresent(fs, DIRECTORIES[location])) {
    const name = parseIssueFileName(entry.name)
    if ((name.kind !== "canonical" && name.kind !== "non-canonical") || entry.kind === "directory") {
      continue
    }
    const unusable = (problem: string): StoredIssue => ({
      id: name.id,
      name: entry.name,
      title: null,
      status: null,
      archivedAt: null,
      trashedAt: null,
      problem,
    })
    if (name.kind === "non-canonical") {
      rows.push(unusable("The file name is not in the standard form. napkid does not use this file."))
      continue
    }
    const reading = await readStoredIssue(fs, location, name.id, config)
    if (reading.kind === "problem") {
      rows.push(unusable(reading.problem.message))
    } else if (reading.kind === "issue") {
      const { fields } = reading.document
      rows.push({
        id: name.id,
        name: entry.name,
        title: fields.title,
        status: fields.status,
        archivedAt: fields.archivedAt,
        trashedAt: fields.trashedAt,
        problem: null,
      })
    }
  }
  return rows.sort((a, b) => a.id - b.id || (a.name < b.name ? -1 : 1))
}

/** The IDs of the trashed issues that a deletion can name: regular files under their canonical name. */
export async function trashedIds(fs: FileSystem): Promise<number[]> {
  const ids: number[] = []
  for (const entry of await listIfPresent(fs, DIRECTORIES.trash)) {
    const name = parseIssueFileName(entry.name)
    if (name.kind === "canonical" && entry.kind === "file") {
      ids.push(name.id)
    }
  }
  return ids.sort((a, b) => a - b)
}

/** The bytes of all files below a folder. A link is not followed and counts nothing. */
async function treeSize(fs: FileSystem, directory: string): Promise<number> {
  let entries: DirEntry[]
  try {
    entries = await listIfPresent(fs, directory)
  } catch (error) {
    if (isFileSystemError(error, "symlink") || isFileSystemError(error, "not-a-directory")) {
      return 0
    }
    throw error
  }
  let total = 0
  for (const entry of entries) {
    const path = `${directory}/${entry.name}`
    if (entry.kind === "directory") {
      total += await treeSize(fs, path)
    } else if (entry.kind === "file") {
      total += (await fs.stat(path))?.size ?? 0
    }
  }
  return total
}

/** What the trash takes on disk (spec 8.10). Counted when asked for, never kept. */
export async function trashUsage(fs: FileSystem): Promise<TrashUsage> {
  const ids = await trashedIds(fs)
  let markdownBytes = 0
  let historyBytes = 0
  let attachmentBytes = 0
  for (const id of ids) {
    markdownBytes += (await fs.stat(storedIssuePath("trash", id)))?.size ?? 0
    historyBytes += await treeSize(fs, historyDirectory(id))
    attachmentBytes += await treeSize(fs, storedAttachmentDirectory("trash", id))
  }
  return {
    count: ids.length,
    markdownBytes,
    historyBytes,
    attachmentBytes,
    totalBytes: markdownBytes + historyBytes + attachmentBytes,
  }
}

/**
 * The step that takes the attachment folder of an issue along when the issue moves (spec 8.7). No step
 * when the issue has no folder. Refused before anything is written when what is there is not a folder,
 * or when the place it would go to is taken: nothing is merged, replaced, or followed (INV-1, INV-10).
 */
export async function attachmentMoveSteps(fs: FileSystem, from: string, to: string): Promise<PlannedStep[]> {
  const source = await fs.stat(from)
  if (source === null) {
    return []
  }
  if (source.kind !== "directory") {
    throw new CoreError(
      "INVALID_PATH",
      `"${from}" is not a folder, so napkid does not move it. Nothing was changed. Remove it or put a folder there.`,
      { details: { path: from } },
    )
  }
  if ((await fs.stat(to)) !== null) {
    throw new CoreError(
      "INVALID_PATH",
      `"${to}" is in the way of the attachments of this issue. Nothing was changed.`,
      { details: { path: to } },
    )
  }
  return [{ op: "move", from, to, entry: { kind: "directory" } }]
}

/** The names of the emergency drafts of one issue (spec 10.7). */
function draftNamePattern(id: number): RegExp {
  return new RegExp(`^${formatIssueId(id)}-(description|update-.+)\\.json$`)
}

/**
 * The steps that delete a trashed issue for good (spec 8.11): its attachment folder, its history, its
 * drafts, and last the issue file. The file goes last so that an issue whose deletion was given up
 * half-way is still listed in the trash and can be deleted again.
 *
 * Only what is in the trash can be named, and only what napkid would have put there is removed: a
 * link or a file where a folder belongs stops the deletion before it starts (INV-10).
 */
export async function deletionSteps(fs: FileSystem, id: number): Promise<PlannedStep[]> {
  const path = storedIssuePath("trash", id)
  if ((await fs.stat(path))?.kind !== "file") {
    throw new CoreError("ISSUE_NOT_FOUND", `Issue ${id} is not in the trash.`)
  }
  const steps: PlannedStep[] = []
  for (const directory of [storedAttachmentDirectory("trash", id), historyDirectory(id)]) {
    const stat = await fs.stat(directory)
    if (stat === null) {
      continue
    }
    if (stat.kind !== "directory") {
      throw new CoreError(
        "INVALID_PATH",
        `"${directory}" is not a folder, so napkid does not delete it. Nothing was deleted.`,
        { details: { path: directory } },
      )
    }
    steps.push({ op: "remove", path: directory, entry: { kind: "directory" } })
  }
  const isDraft = draftNamePattern(id)
  for (const entry of await listIfPresent(fs, WORKSPACE_PATHS.drafts)) {
    if (entry.kind === "file" && isDraft.test(entry.name)) {
      const draft = `${WORKSPACE_PATHS.drafts}/${entry.name}`
      steps.push({ op: "remove", path: draft, entry: { kind: "file", hash: contentHash(await fs.readFile(draft)) } })
    }
  }
  steps.push({ op: "remove", path, entry: { kind: "file", hash: contentHash(await fs.readFile(path)) } })
  return steps
}
