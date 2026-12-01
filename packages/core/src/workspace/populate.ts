import {
  hasLineBreakOrControl,
  type IpcResult,
  normalizeTimestamp,
  ok,
  validateWorkspaceConfig,
  type WorkspaceConfig,
} from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import { renderRevisionMetadata } from "../history/revisions"
import { attachmentDirectory, attachmentFileName } from "../issues/attachment-names"
import { issueWarnings } from "../issues/classify"
import { editIssueFile, type ExtraValue, renderNewIssue } from "../issues/issue-file"
import { isValidIssueId } from "../issues/issue-id"
import { INITIAL_RANK, spreadRanks } from "../issues/rank"
import { checkRegionContent, type MarkerAttribute, normalizeRegionContent } from "../markdown/body"
import type { FileSystem } from "../persistence/file-system"
import { renderDefaultConfig } from "./config"
import { editConfig } from "./config-edit"
import type { Environment } from "./environment"
import { historyDirectory, issuePath, revisionPaths, WORKSPACE_PATHS } from "./paths"
import { failure } from "./session"
import { renderState } from "./state"
import { storedAttachmentDirectory, storedIssuePath } from "./stored"
import { GITIGNORE, writeFirstConfig } from "./workspace"

// A whole workspace written in one go, from a description of it (migrator spec 5.5, ADR 0029). This is
// for a program that brings issues from elsewhere: they come with times, updates, and a history of
// their own that the session, which stamps everything with its clock, cannot write. Nothing here
// knows where the issues come from.

export interface PopulateUpdate {
  /** Any text without a double quote, unique in the issue (spec 6.7). */
  readonly id: string
  readonly at: string
  readonly editedAt: string | null
  /** Attributes of the marker besides napkid's own. It keeps them and never reads them (INV-2). */
  readonly attributes: readonly MarkerAttribute[]
  readonly text: string
}

export interface PopulateAttachment {
  readonly name: string
  /**
   * The content, or what reads it. A function is called when the file is written and not before,
   * one attachment at a time, so that a caller with many large files never holds them all.
   */
  readonly data: Uint8Array | (() => Promise<Uint8Array>)
}

export interface PopulateIssue {
  readonly id: number
  readonly title: string
  readonly status: string
  readonly priority: string | null
  readonly dueDate: string | null
  readonly tags: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
  readonly completedAt: string | null
  /** With a time here the issue is written into the archive; without one, onto the board. */
  readonly archivedAt: string | null
  readonly description: string
  /** In the order they are to stand in the file. */
  readonly updates: readonly PopulateUpdate[]
  /** Keys of the frontmatter that napkid does not know (spec 6.7). */
  readonly extra: Readonly<Record<string, ExtraValue>>
  /** Each under the name it is given, which must be one that `attachmentFileName` would give. */
  readonly attachments: readonly PopulateAttachment[]
}

export interface PopulateRequest {
  readonly config: WorkspaceConfig
  /** In the order they are to stand in their columns. */
  readonly issues: readonly PopulateIssue[]
}

const NAPKIDS_ATTRIBUTES = ["id", "at", "edited_at", "deleted_at"]
const ATTRIBUTE_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

function refuse(message: string, code: "VALIDATION_ERROR" | "INVALID_MARKDOWN" = "VALIDATION_ERROR"): never {
  throw new CoreError(code, message)
}

function checkText(where: string, what: "description" | "update", content: string): void {
  const refusal = checkRegionContent(normalizeRegionContent(content))
  if (refusal !== null) {
    refuse(`${where}: The ${what} cannot be saved. ${refusal}`, "INVALID_MARKDOWN")
  }
}

function checkUpdates(where: string, updates: readonly PopulateUpdate[]): void {
  const seen = new Set<string>()
  for (const update of updates) {
    if (update.id === "" || update.id.includes('"') || hasLineBreakOrControl(update.id)) {
      refuse(`${where}: an update needs an ID without a double quote or a line break.`)
    }
    if (seen.has(update.id)) {
      refuse(`${where}: the update "${update.id}" is given more than once.`)
    }
    seen.add(update.id)
    for (const time of [update.at, update.editedAt]) {
      if (time !== null && normalizeTimestamp(time) !== time) {
        refuse(`${where}: the update "${update.id}" needs a time such as 2026-11-12T09:00:00Z.`)
      }
    }
    const names = new Set<string>()
    for (const { name, value } of update.attributes) {
      if (!ATTRIBUTE_NAME.test(name) || NAPKIDS_ATTRIBUTES.includes(name) || names.has(name)) {
        refuse(`${where}: "${name}" is not a name for a further attribute of an update, or is given twice.`)
      }
      names.add(name)
      if (value.includes('"') || hasLineBreakOrControl(value)) {
        refuse(`${where}: the attribute "${name}" holds a double quote or a line break.`)
      }
    }
    checkText(where, "update", update.text)
  }
}

/** The bytes of the file of one issue. Everything about it is settled here, before anything is written. */
function issueBytes(issue: PopulateIssue, rank: string, config: WorkspaceConfig): Uint8Array {
  const where = `Issue ${issue.id}`
  if (!config.statuses.options.some((option) => option.id === issue.status)) {
    refuse(`${where}: "${issue.status}" is not a status of the configuration.`)
  }
  checkText(where, "description", issue.description)
  checkUpdates(where, issue.updates)
  const names: string[] = []
  for (const { name } of issue.attachments) {
    if (attachmentFileName(name, names) !== name) {
      refuse(`${where}: the attachment "${name}" needs a name that is safe on every system and not taken.`)
    }
    names.push(name)
  }

  const rendered = renderNewIssue({ ...issue, rank })
  if (!rendered.ok) {
    refuse(`${where}: ${rendered.message}`)
  }
  let document = rendered.document
  for (const update of issue.updates) {
    const added = editIssueFile(document, { update: { kind: "add", ...update } })
    if (!added.ok) {
      refuse(`${where}: ${added.message}`)
    }
    document = added.document
  }
  // What the board would warn about is not written: a workspace that is made in one go starts clean.
  const warning = issueWarnings(document, config, issue.archivedAt === null ? "board" : "archive")[0]
  if (warning !== undefined) {
    refuse(`${where}: ${warning.message}`)
  }
  return document.bytes
}

/** Ranks for every issue: each column in the order its issues are given, evenly spread (spec 8.4). */
function ranksOf(issues: readonly PopulateIssue[]): Map<number, string> {
  const columns = new Map<string, number[]>()
  for (const issue of issues) {
    columns.set(issue.status, [...(columns.get(issue.status) ?? []), issue.id])
  }
  const ranks = new Map<number, string>()
  for (const ids of columns.values()) {
    const spread = spreadRanks(ids.length)
    ids.forEach((id, index) => {
      ranks.set(id, spread[index] ?? INITIAL_RANK)
    })
  }
  return ranks
}

/**
 * Turns an empty directory into a complete workspace: the issue files with the times, the updates,
 * and the extra keys they are given, each with a first revision that records it as found
 * (spec 9.3), attachments, archived issues in the archive, `state.json`, and `config.yaml` last.
 *
 * Every file is settled before the first one is written, by the functions that write an issue
 * everywhere else, which read their result back (W3, W4): a request that cannot be written as it
 * stands is refused and leaves the directory empty. Every file is created, none replaced. Until
 * `config.yaml` is there the directory is not a workspace (spec 5.7), so a call that is cut off
 * cannot be taken for one that finished; what it wrote is the caller's to remove.
 */
export async function populateWorkspace(
  fs: FileSystem,
  environment: Environment,
  request: PopulateRequest,
): Promise<IpcResult<{ active: number; archived: number }>> {
  try {
    if ((await fs.list("")).length > 0) {
      refuse("A workspace is written into an empty folder only. This one holds something already.")
    }
    const validation = validateWorkspaceConfig(request.config)
    if (!validation.ok) {
      const [first] = validation.issues
      throw new CoreError("VALIDATION_ERROR", `The configuration is not valid. ${first?.path}: ${first?.message}`, {
        details: validation.issues,
      })
    }
    const config = validation.config
    const base = new TextEncoder().encode(renderDefaultConfig(config.workspace.name))
    const configFile = editConfig(base, config)
    if (!configFile.ok) {
      refuse(configFile.message)
    }

    const ids = new Set<number>()
    for (const { id } of request.issues) {
      if (!isValidIssueId(id)) {
        refuse(`An issue ID is a whole number of 1 or more: ${id}.`)
      }
      if (ids.has(id)) {
        refuse(`Issue ${id} is given more than once.`)
      }
      ids.add(id)
    }
    const ranks = ranksOf(request.issues)
    const files = request.issues.map((issue) => ({
      issue,
      bytes: issueBytes(issue, ranks.get(issue.id) ?? INITIAL_RANK, config),
    }))

    const now = environment.now()
    await fs.makeDir(WORKSPACE_PATHS.internal)
    await fs.createExclusive(WORKSPACE_PATHS.gitignore, new TextEncoder().encode(GITIGNORE))
    if (files.some(({ issue }) => issue.archivedAt !== null)) {
      await fs.makeDir(WORKSPACE_PATHS.archive)
    }
    for (const { issue, bytes } of files) {
      const archived = issue.archivedAt !== null
      await fs.createExclusive(archived ? storedIssuePath("archive", issue.id) : issuePath(issue.id), bytes)
      // The file as it is found, at the time it is found: its history does not pretend to be older.
      const revision = revisionPaths(issue.id, 1)
      const metadata = renderRevisionMetadata({
        number: 1,
        timestampMs: now,
        source: "external",
        events: [{ type: "issue_created" }],
        snapshot: bytes,
      })
      await fs.makeDir(historyDirectory(issue.id))
      await fs.createExclusive(revision.snapshot, bytes)
      await fs.createExclusive(revision.metadata, metadata)
      if (issue.attachments.length > 0) {
        const directory = archived ? storedAttachmentDirectory("archive", issue.id) : attachmentDirectory(issue.id)
        await fs.makeDir(directory)
        for (const { name, data } of issue.attachments) {
          const content =
            typeof data === "function"
              ? await data().catch(() => {
                  throw new CoreError(
                    "INTERNAL_ERROR",
                    `The attachment "${name}" of issue ${issue.id} could not be read when it was to be written.`,
                  )
                })
              : data
          await fs.createExclusive(`${directory}/${name}`, content)
        }
      }
    }
    const state = { workspaceId: environment.randomId(), nextId: Math.max(0, ...ids) + 1 }
    await fs.createExclusive(WORKSPACE_PATHS.state, renderState(state))
    await writeFirstConfig(fs, environment, configFile.bytes, config.configuration_history.max_revisions)

    const archived = files.filter(({ issue }) => issue.archivedAt !== null).length
    return ok({ active: files.length - archived, archived })
  } catch (error) {
    return failure(error, environment.log)
  }
}
