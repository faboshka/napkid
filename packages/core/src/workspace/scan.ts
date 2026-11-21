import {
  formatTimestamp,
  type IssueDetail,
  type IssueSummary,
  type WorkspaceConfig,
  type WorkspaceProblem,
} from "@napkid/contracts"
import { referencedAttachments } from "../issues/attachment-names"
import { issueWarnings, statusProblem } from "../issues/classify"
import { type IssueDocument, parseIssueFile } from "../issues/issue-file"
import { parseIssueFileName } from "../issues/issue-id"
import { compareRanks } from "../issues/rank"
import { type FileSystem, FileSystemError, listIfPresent } from "../persistence/file-system"
import { attachmentNames, linkedAttachmentFolders, withAttachmentWarning } from "./attachments"
import { WORKSPACE_PATHS } from "./paths"

export type FileReading =
  | { readonly kind: "issue"; readonly document: IssueDocument; readonly mtimeMs: number }
  | { readonly kind: "problem"; readonly problem: WorkspaceProblem }
  | { readonly kind: "missing" }

function problem(path: string, id: number | null, code: WorkspaceProblem["code"], message: string, line?: number) {
  return {
    path,
    code,
    message,
    ...(id === null ? {} : { id }),
    ...(line === undefined ? {} : { line }),
  } satisfies WorkspaceProblem
}

export interface ReadOptions {
  /** Returns the issue although its status is not configured: the one fault the app can fix (spec 6.8). */
  readonly allowUnknownStatus?: boolean
}

/**
 * Reads one active issue file and judges everything that the file and the configuration decide
 * (spec 6.8). Duplicate IDs are judged by the scan, which sees the other files.
 */
export async function readIssueFile(
  fs: FileSystem,
  path: string,
  id: number,
  config: WorkspaceConfig,
  options: ReadOptions = {},
): Promise<FileReading> {
  let bytes: Uint8Array
  let mtimeMs: number
  try {
    const stat = await fs.stat(path)
    if (stat === null) {
      return { kind: "missing" }
    }
    if (stat.kind === "symlink") {
      return {
        kind: "problem",
        problem: problem(path, id, "symlink", "This is a symbolic link. napkid does not follow links."),
      }
    }
    if (stat.kind !== "file") {
      return { kind: "missing" }
    }
    mtimeMs = stat.mtimeMs
    bytes = await fs.readFile(path)
  } catch (error) {
    if (error instanceof FileSystemError && error.reason === "not-found") {
      return { kind: "missing" }
    }
    if (error instanceof FileSystemError) {
      return { kind: "problem", problem: problem(path, id, "unreadable", `The file cannot be read. ${error.message}.`) }
    }
    throw error
  }
  const parsed = parseIssueFile(bytes)
  if (!parsed.ok) {
    return {
      kind: "problem",
      problem: problem(path, id, parsed.problem.code, parsed.problem.message, parsed.problem.line),
    }
  }
  const { document } = parsed
  if (document.fields.id !== id) {
    return {
      kind: "problem",
      problem: problem(
        path,
        id,
        "id-mismatch",
        `The file name stands for issue ${id}, but the "id" in the file is ${document.fields.id}.`,
      ),
    }
  }
  const unknownStatus = options.allowUnknownStatus === true ? null : statusProblem(document.fields, config)
  if (unknownStatus !== null) {
    return { kind: "problem", problem: problem(path, id, unknownStatus.code, unknownStatus.message) }
  }
  return { kind: "issue", document, mtimeMs }
}

/**
 * Where else an issue ID is in use: another file that stands for it, in the root, in the archive, or
 * in the trash. `ownPath` is the file that is asked about. `null` when it is the only one (spec 5.3).
 */
export async function findDuplicate(fs: FileSystem, id: number, ownPath: string): Promise<string | null> {
  for (const directory of ["", WORKSPACE_PATHS.archive, WORKSPACE_PATHS.trash]) {
    for (const entry of await listIfPresent(fs, directory)) {
      const name = parseIssueFileName(entry.name)
      const isFile = entry.kind === "file" || entry.kind === "symlink"
      const same = (name.kind === "canonical" || name.kind === "non-canonical") && name.id === id
      const path = directory === "" ? entry.name : `${directory}/${entry.name}`
      if (same && isFile && path !== ownPath) {
        return path
      }
    }
  }
  return null
}

export function duplicateProblem(path: string, id: number, other: string): WorkspaceProblem {
  return problem(path, id, "duplicate-id", `Issue ${id} exists more than once: also as "${other}".`)
}

/** The board's view of an issue. Times the file does not hold come from its modification time (spec 6.7). */
export function summarize(document: IssueDocument, mtimeMs: number, config: WorkspaceConfig): IssueSummary {
  const { fields } = document
  const fallback = formatTimestamp(mtimeMs)
  return {
    id: fields.id,
    title: fields.title,
    status: fields.status,
    rank: fields.rank,
    priority: fields.priority,
    dueDate: fields.dueDate,
    tags: [...fields.tags],
    createdAt: fields.createdAt ?? fallback,
    updatedAt: fields.updatedAt ?? fallback,
    completedAt: fields.completedAt,
    warnings: issueWarnings(document, config),
    version: document.version,
  }
}

export function describeIssue(document: IssueDocument, summary: IssueSummary): IssueDetail {
  return {
    ...summary,
    description: { text: document.body.description.text, hash: document.body.description.hash },
    updates: document.body.updates.map((update) => ({
      id: update.id,
      at: update.at,
      editedAt: update.editedAt,
      deletedAt: update.deletedAt,
      text: update.text,
      hash: update.hash,
    })),
    archivedAt: document.fields.archivedAt,
    unarchivedAt: document.fields.unarchivedAt,
    trashedAt: document.fields.trashedAt,
    restoredAt: document.fields.restoredAt,
  }
}

/** Board order within a column: by rank, issues without one first, ties by ID (spec 6.7, 8.4). */
export function compareIssues(a: Pick<IssueSummary, "id" | "rank">, b: Pick<IssueSummary, "id" | "rank">): number {
  if (a.rank === null || b.rank === null) {
    return a.rank === b.rank ? a.id - b.id : a.rank === null ? -1 : 1
  }
  return compareRanks(a.rank, b.rank) || a.id - b.id
}

/** Marks issues that share a rank with another issue in their column (spec 6.8). */
export function withDuplicateRanks(issues: readonly IssueSummary[]): IssueSummary[] {
  const counts = new Map<string, number>()
  const key = (issue: IssueSummary): string => `${issue.status}\n${issue.rank}`
  for (const issue of issues) {
    if (issue.rank !== null) {
      counts.set(key(issue), (counts.get(key(issue)) ?? 0) + 1)
    }
  }
  return issues.map((issue) => {
    const warnings = issue.warnings.filter((warning) => warning.code !== "rank-duplicate")
    if (issue.rank !== null && (counts.get(key(issue)) ?? 0) > 1) {
      warnings.push({
        code: "rank-duplicate",
        field: "rank",
        message: "Another issue in this column has the same rank; the two are ordered by ID.",
      })
    }
    return { ...issue, warnings }
  })
}

/** An active issue as the index holds it: what the board shows, and what the file looked like when it was read. */
export interface IndexedIssue {
  readonly summary: IssueSummary
  readonly size: number
  readonly mtimeMs: number
  /** When the file was last compared with the index, in the clock of the session. */
  readonly checkedAt: number
  /** The attachments the text refers to. Whether they exist is looked up again at every scan. */
  readonly references: readonly string[]
}

export interface ScanResult {
  readonly issues: readonly IndexedIssue[]
  readonly problems: readonly WorkspaceProblem[]
  /** The highest ID that a name in the root stands for; 0 when there is none. */
  readonly highestId: number
}

/**
 * A modification time this close to the last look is not proof that the file is unchanged: some file
 * systems keep times in steps of two seconds, and a second write can land within the same step.
 */
const UNSETTLED_MS = 2000

/**
 * Reads the workspace root and builds the index of active issues (spec 5.2, 5.8 step 7). Every file
 * that looks like an issue ends up either in the index or in the problems; nothing is dropped quietly
 * (INV-13). Archive and trash are not read, only their file names, to find IDs used twice.
 *
 * With `known`, the index of an earlier scan, this is a reconciliation (spec 11.3): a file whose size
 * and modification time have not changed is not read again.
 */
export async function scanActiveIssues(
  fs: FileSystem,
  config: WorkspaceConfig,
  now: number,
  known: ReadonlyMap<number, IndexedIssue> = new Map(),
): Promise<ScanResult> {
  const problems: WorkspaceProblem[] = []
  const candidates: { name: string; id: number; canonical: boolean; link: boolean }[] = []
  for (const entry of await fs.list("")) {
    const name = parseIssueFileName(entry.name)
    if (name.kind === "not-a-candidate" || (entry.kind !== "file" && entry.kind !== "symlink")) {
      continue
    }
    if (name.kind === "invalid-id") {
      problems.push(problem(entry.name, null, "id-invalid", "The number in the file name cannot be an issue ID."))
      continue
    }
    candidates.push({
      name: entry.name,
      id: name.id,
      canonical: name.kind === "canonical",
      link: entry.kind === "symlink",
    })
  }

  const elsewhere = new Map<number, string>()
  for (const directory of [WORKSPACE_PATHS.archive, WORKSPACE_PATHS.trash]) {
    for (const entry of await listIfPresent(fs, directory)) {
      const name = parseIssueFileName(entry.name)
      if (name.kind === "canonical" || name.kind === "non-canonical") {
        elsewhere.set(name.id, `${directory}/${entry.name}`)
      }
    }
  }

  const issues: IndexedIssue[] = []
  for (const candidate of candidates.sort((a, b) => a.id - b.id || (a.name < b.name ? -1 : 1))) {
    const found: WorkspaceProblem[] = []
    const others = candidates.filter((other) => other.id === candidate.id && other.name !== candidate.name)
    const other = others[0]?.name ?? elsewhere.get(candidate.id)
    if (other !== undefined) {
      found.push(duplicateProblem(candidate.name, candidate.id, other))
    }
    if (candidate.link) {
      found.push(
        problem(candidate.name, candidate.id, "symlink", "This is a symbolic link. napkid does not follow links."),
      )
    } else if (!candidate.canonical) {
      found.push(
        problem(
          candidate.name,
          candidate.id,
          "name-not-canonical",
          "The file name is not in the standard form: the ID with at least six digits, then .md in lower case.",
        ),
      )
    } else {
      const before = known.get(candidate.id)
      const stat = before === undefined ? null : await fs.stat(candidate.name).catch(() => null)
      const unchanged =
        before !== undefined &&
        stat?.kind === "file" &&
        stat.size === before.size &&
        stat.mtimeMs === before.mtimeMs &&
        before.mtimeMs < before.checkedAt - UNSETTLED_MS
      if (unchanged) {
        if (found.length === 0) {
          issues.push({ ...before, checkedAt: now })
        }
      } else {
        const reading = await readIssueFile(fs, candidate.name, candidate.id, config)
        if (reading.kind === "problem") {
          found.push(reading.problem)
        } else if (reading.kind === "issue" && found.length === 0) {
          issues.push({
            summary: summarize(reading.document, reading.mtimeMs, config),
            size: reading.document.bytes.byteLength,
            mtimeMs: reading.mtimeMs,
            checkedAt: now,
            references: referencedAttachments(reading.document),
          })
        }
      }
    }
    problems.push(...found)
  }
  // Attachments are not watched, so whether a referenced file exists is looked up at every scan, also
  // for an issue whose own file has not changed. An issue without references costs nothing here.
  const checked: IssueSummary[] = []
  for (const issue of issues) {
    const names = issue.references.length === 0 ? new Set<string>() : await attachmentNames(fs, issue.summary.id)
    checked.push(withAttachmentWarning(issue.summary, issue.references, names))
  }
  problems.push(...(await linkedAttachmentFolders(fs)))
  const ranked = withDuplicateRanks(checked)
  return {
    issues: issues.map((issue, position) => ({ ...issue, summary: ranked[position] as IssueSummary })),
    problems,
    highestId: candidates.reduce((highest, candidate) => Math.max(highest, candidate.id), 0),
  }
}
