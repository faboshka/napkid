import {
  type DiscardDraftRequest,
  type EmergencyDraft,
  HashSchema,
  IssueIdSchema,
  TimestampSchema,
} from "@napkid/contracts"
import { z } from "zod"
import { formatIssueId } from "../issues/issue-id"
import { writeFileDurable } from "../persistence/durable-write"
import { contentHash } from "../persistence/hash"
import { type FileSystem, isFileSystemError, listIfPresent, removeIfPresent } from "../persistence/file-system"
import type { Environment } from "./environment"
import { WORKSPACE_PATHS } from "./paths"

// Emergency drafts (spec 10.7): one small file per issue and region, below `.napkid/recovery/drafts/`.
// They protect unsaved text against a crash. They are not issue data and never reach the history.

const StoredDraftSchema = z.object({
  format: z.literal(1),
  issue_id: IssueIdSchema,
  type: z.enum(["description", "update"]),
  /** For an update: its ID, or `null` for the one that is being written. Absent for a description. */
  update_id: z.string().min(1).nullable().optional(),
  base_hash: HashSchema,
  saved_at: TimestampSchema,
  text: z.string(),
})

const DRAFT_FILE_NAME = /^[0-9]{6,}-(description|update-.+)\.json$/

/** The region a draft belongs to: what names its file. */
export type DraftRegion = DiscardDraftRequest

/**
 * The part of the file name that stands for an update. The app's own IDs are used as they are. An ID
 * from a hand-written file can hold anything, so one that is not plainly safe in a file name is
 * replaced by a hash of itself.
 */
function updateNamePart(updateId: string | null): string {
  if (updateId === null) {
    return "new"
  }
  // "new" is taken by the update that is being written.
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(updateId) && updateId !== "new"
    ? updateId
    : `h-${contentHash(updateId).slice("sha256:".length, "sha256:".length + 32)}`
}

function draftFileName(region: DraftRegion): string {
  const part = region.type === "description" ? "description" : `update-${updateNamePart(region.updateId)}`
  return `${formatIssueId(region.issueId)}-${part}.json`
}

export function draftPath(region: DraftRegion): string {
  return `${WORKSPACE_PATHS.drafts}/${draftFileName(region)}`
}

export function renderDraft(draft: EmergencyDraft): Uint8Array {
  const value = {
    format: 1,
    issue_id: draft.issueId,
    type: draft.type,
    ...(draft.type === "update" ? { update_id: draft.updateId } : {}),
    base_hash: draft.baseHash,
    saved_at: draft.savedAt,
    text: draft.text,
  }
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)
}

function parseDraft(bytes: Uint8Array, name: string): EmergencyDraft | null {
  try {
    const value = StoredDraftSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)))
    const common = { issueId: value.issue_id, baseHash: value.base_hash, savedAt: value.saved_at, text: value.text }
    let draft: EmergencyDraft
    if (value.type === "description") {
      draft = { ...common, type: "description" }
    } else if (value.update_id !== undefined) {
      draft = { ...common, type: "update", updateId: value.update_id }
    } else {
      return null
    }
    // The name is what the app looks for when it replaces or removes a draft, so the two have to agree.
    return name === draftFileName(draft) ? draft : null
  } catch {
    return null
  }
}

/**
 * The drafts that are on disk, by issue ID. A file that is not a draft the app wrote is left where it
 * is and reported in the log: nothing here is ever deleted because it could not be read (INV-9).
 */
export async function readDrafts(fs: FileSystem, log: Environment["log"]): Promise<EmergencyDraft[]> {
  const drafts: EmergencyDraft[] = []
  for (const entry of await listIfPresent(fs, WORKSPACE_PATHS.drafts)) {
    if (entry.kind !== "file" || !DRAFT_FILE_NAME.test(entry.name)) {
      continue
    }
    const path = `${WORKSPACE_PATHS.drafts}/${entry.name}`
    let bytes: Uint8Array
    try {
      bytes = await fs.readFile(path)
    } catch (error) {
      if (isFileSystemError(error, "not-found")) {
        continue
      }
      throw error
    }
    const draft = parseDraft(bytes, entry.name)
    if (draft === null) {
      log("warn", `The draft file "${path}" could not be understood and was left in place.`)
    } else {
      drafts.push(draft)
    }
  }
  // By issue; within an issue the description, then the updates by ID, then the one being written.
  const place = (draft: EmergencyDraft): [number, string] =>
    draft.type === "description" ? [0, ""] : draft.updateId === null ? [2, ""] : [1, draft.updateId]
  return drafts.sort((a, b) => {
    const [first, second] = [place(a), place(b)]
    return a.issueId - b.issueId || first[0] - second[0] || (first[1] < second[1] ? -1 : first[1] > second[1] ? 1 : 0)
  })
}

/** Writes a draft, replacing the one for the same issue and region. Old or new after a crash, never half. */
export async function writeDraft(fs: FileSystem, draft: EmergencyDraft, token: string): Promise<void> {
  await fs.makeDir(WORKSPACE_PATHS.drafts)
  await writeFileDurable(fs, draftPath(draft), renderDraft(draft), { token })
}

export async function removeDraft(fs: FileSystem, region: DraftRegion): Promise<void> {
  await removeIfPresent(fs, draftPath(region))
}
