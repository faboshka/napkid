import type { IssueSummary, IssueWarning, WorkspaceProblem } from "@napkid/contracts"
import { attachmentDirectory } from "../issues/attachment-names"
import { type DirEntry, type FileSystem, isFileSystemError, listIfPresent } from "../persistence/file-system"

/** The files in the attachment directory of an active issue, by name. */
export function attachmentNames(fs: FileSystem, id: number): Promise<Set<string>> {
  return attachmentNamesIn(fs, attachmentDirectory(id))
}

/** The files in an attachment directory, by name. Directories and links are not attachments. */
export async function attachmentNamesIn(fs: FileSystem, directory: string): Promise<Set<string>> {
  const names = new Set<string>()
  let entries: DirEntry[]
  try {
    entries = await listIfPresent(fs, directory)
  } catch (error) {
    // A link or a file where the folder belongs is never followed or replaced (INV-10): for napkid
    // there are no attachments then. The issue stays readable, and adding a file says what is in the way.
    if (isFileSystemError(error, "symlink") || isFileSystemError(error, "not-a-directory")) {
      return names
    }
    throw error
  }
  for (const entry of entries) {
    if (entry.kind === "file") {
      names.add(entry.name)
    }
  }
  return names
}

const LINK_MESSAGE = "This is a symbolic link. napkid does not follow links."

/**
 * The symbolic links where attachment folders belong (spec 5.2): each is a Problem, and none is
 * followed. A link inside the folder of an issue is simply not an attachment and is not listed here.
 */
export async function linkedAttachmentFolders(fs: FileSystem): Promise<WorkspaceProblem[]> {
  const root = "attachments"
  let entries: DirEntry[]
  try {
    entries = await listIfPresent(fs, root)
  } catch (error) {
    if (isFileSystemError(error, "symlink")) {
      return [{ path: root, code: "symlink", message: LINK_MESSAGE }]
    }
    // A file with that name is none of napkid's business until something is attached.
    if (isFileSystemError(error, "not-a-directory")) {
      return []
    }
    throw error
  }
  return entries
    .filter((entry) => entry.kind === "symlink")
    .map((entry) => ({ path: `${root}/${entry.name}`, code: "symlink" as const, message: LINK_MESSAGE }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * Every name in the attachment directory of an issue, whatever it names: a folder or a link has its
 * name as much as a file has, and none of them is free for a file that is added (INV-9).
 */
export async function takenAttachmentNames(fs: FileSystem, id: number): Promise<string[]> {
  return (await listIfPresent(fs, attachmentDirectory(id))).map((entry) => entry.name)
}

/**
 * The summary with the Warning that only the attachment directory can cause: a reference to a file
 * that is not there (spec 6.8). The match is exact, also in case, so that a workspace that works on
 * one system works on all of them (INV-12).
 */
export function withAttachmentWarning(
  summary: IssueSummary,
  references: readonly string[],
  names: ReadonlySet<string>,
): IssueSummary {
  const others = summary.warnings.filter((warning) => warning.code !== "attachment-missing")
  const missing = references.filter((name) => !names.has(name))
  if (missing.length === 0) {
    return others.length === summary.warnings.length ? summary : { ...summary, warnings: others }
  }
  const warning: IssueWarning = {
    code: "attachment-missing",
    message:
      missing.length === 1
        ? `The text refers to the attachment "${missing[0]}", which is not in the attachment folder.`
        : `The text refers to attachments that are not in the attachment folder: ${missing.join(", ")}.`,
  }
  return { ...summary, warnings: [...others, warning] }
}
