import { type EmergencyDraft, HashSchema, IssueIdSchema, TimestampSchema } from "@napkid/contracts"
import { z } from "zod"
import { formatIssueId } from "../issues/issue-id"
import { writeFileDurable } from "../persistence/durable-write"
import { type FileSystem, isFileSystemError, listIfPresent, removeIfPresent } from "../persistence/file-system"
import type { Environment } from "./environment"
import { WORKSPACE_PATHS } from "./paths"

// Emergency drafts (spec 10.7): one small file per issue and region, below `.napkid/recovery/drafts/`.
// They protect unsaved text against a crash. They are not issue data and never reach the history.

const StoredDraftSchema = z.object({
  format: z.literal(1),
  issue_id: IssueIdSchema,
  type: z.literal("description"),
  base_hash: HashSchema,
  saved_at: TimestampSchema,
  text: z.string(),
})

const DRAFT_FILE_NAME = /^([0-9]{6,})-(description)\.json$/

export function draftPath(issueId: number, type: EmergencyDraft["type"]): string {
  return `${WORKSPACE_PATHS.drafts}/${formatIssueId(issueId)}-${type}.json`
}

export function renderDraft(draft: EmergencyDraft): Uint8Array {
  const value = {
    format: 1,
    issue_id: draft.issueId,
    type: draft.type,
    base_hash: draft.baseHash,
    saved_at: draft.savedAt,
    text: draft.text,
  }
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)
}

function parseDraft(bytes: Uint8Array, name: string): EmergencyDraft | null {
  try {
    const value = StoredDraftSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)))
    // The name is what the app looks for when it replaces or removes a draft, so the two have to agree.
    if (name !== `${formatIssueId(value.issue_id)}-${value.type}.json`) {
      return null
    }
    return {
      issueId: value.issue_id,
      type: value.type,
      baseHash: value.base_hash,
      savedAt: value.saved_at,
      text: value.text,
    }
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
  return drafts.sort((a, b) => a.issueId - b.issueId)
}

/** Writes a draft, replacing the one for the same issue and region. Old or new after a crash, never half. */
export async function writeDraft(fs: FileSystem, draft: EmergencyDraft, token: string): Promise<void> {
  await fs.makeDir(WORKSPACE_PATHS.drafts)
  await writeFileDurable(fs, draftPath(draft.issueId, draft.type), renderDraft(draft), { token })
}

export async function removeDraft(fs: FileSystem, issueId: number, type: EmergencyDraft["type"]): Promise<void> {
  await removeIfPresent(fs, draftPath(issueId, type))
}
