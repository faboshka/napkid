import {
  formatTimestamp,
  HashSchema,
  type RevisionEvent as DescribedEvent,
  RevisionEventSchema,
  type RevisionInfo,
  RevisionSourceSchema,
  TimestampSchema,
} from "@napkid/contracts"
import { z } from "zod"
import { type FileSystem, isFileSystemError, listIfPresent } from "../persistence/file-system"
import { contentHash } from "../persistence/hash"
import { historyDirectory, revisionPaths } from "../workspace/paths"

/** Who made the change a revision records (spec 9.2). */
export type RevisionSource = "application" | "external" | "automatic" | "migration"

/** What a revision changed, in enough detail to describe it without reading snapshots (spec 9.2). */
export type RevisionEvent =
  | { readonly type: "issue_created" }
  | { readonly type: "external_change" }
  | { readonly type: "description_changed" }
  | { readonly type: "rank_changed"; readonly from: string | null; readonly to: string | null }
  | {
      readonly type: "field_changed"
      readonly field: "title" | "status" | "priority" | "due_date" | "tags" | "completed_at"
      readonly from: string | readonly string[] | null
      readonly to: string | readonly string[] | null
    }
  | {
      readonly type: "update_added" | "update_edited" | "update_deleted" | "update_restored"
      readonly update_id: string
    }
  /** The issue was set back to what an earlier revision holds; that revision is named. */
  | { readonly type: "revision_restored"; readonly revision: number }
  /** The issue file moved between the board, the archive, and the trash (spec 8.7). */
  | { readonly type: "archived" | "unarchived" | "trashed" | "restored_from_trash" }

export const REVISION_META_VERSION = 1

const SNAPSHOT_NAME = /^([0-9]{6,})\.md$/

/** The metadata file of a revision (spec 9.2), as bytes. */
export function renderRevisionMetadata(revision: {
  readonly number: number
  readonly timestampMs: number
  readonly source: RevisionSource
  readonly events: readonly RevisionEvent[]
  readonly snapshot: Uint8Array
}): Uint8Array {
  const metadata = {
    meta_version: REVISION_META_VERSION,
    revision: revision.number,
    timestamp: formatTimestamp(revision.timestampMs),
    source: revision.source,
    events: revision.events,
    content_hash: contentHash(revision.snapshot),
  }
  return new TextEncoder().encode(`${JSON.stringify(metadata, null, 2)}\n`)
}

/** The number of the newest revision of an issue, 0 when it has none. */
export async function newestRevision(fs: FileSystem, id: number): Promise<number> {
  let newest = 0
  for (const entry of await listIfPresent(fs, historyDirectory(id))) {
    const match = SNAPSHOT_NAME.exec(entry.name)
    if (match !== null && entry.kind === "file") {
      newest = Math.max(newest, Number(match[1]))
    }
  }
  return newest
}

/** How many revisions the history of an issue holds. Reads no file. */
export async function revisionCount(fs: FileSystem, id: number): Promise<number> {
  const entries = await listIfPresent(fs, historyDirectory(id))
  return entries.filter((entry) => entry.kind === "file" && SNAPSHOT_NAME.test(entry.name)).length
}

const MetadataSchema = z.object({
  meta_version: z.literal(REVISION_META_VERSION),
  revision: z.number().int().min(1),
  timestamp: TimestampSchema,
  source: RevisionSourceSchema,
  events: z.array(z.looseObject({ type: z.string() })),
  content_hash: HashSchema,
})

/** An event as the metadata file holds it, in the shape the history views read (spec 9.4). */
function describeEvent(raw: { type: string; [key: string]: unknown }): DescribedEvent {
  // The file names an update by `update_id`; everything else has the same names in both shapes.
  const { update_id: updateId, ...rest } = raw
  const known = RevisionEventSchema.safeParse(updateId === undefined ? rest : { ...rest, updateId })
  return known.success && known.data.type !== "unknown" ? known.data : { type: "unknown", name: raw.type }
}

/** A revision as its files describe it, with the hash its snapshot is expected to have. */
export interface RevisionRecord extends RevisionInfo {
  readonly contentHash: string | null
}

async function readIfPresent(fs: FileSystem, path: string): Promise<Uint8Array | null> {
  try {
    return await fs.readFile(path)
  } catch (error) {
    if (isFileSystemError(error, "not-found")) {
      return null
    }
    throw error
  }
}

function recordOf(revision: number, metadata: Uint8Array | null): RevisionRecord {
  const unreadable: RevisionRecord = {
    revision,
    timestamp: null,
    source: null,
    events: [],
    damaged: true,
    contentHash: null,
  }
  if (metadata === null) {
    return unreadable
  }
  try {
    const parsed = MetadataSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(metadata)))
    // A metadata file that describes another revision than its name says is not trusted.
    if (parsed.revision !== revision) {
      return unreadable
    }
    return {
      revision,
      timestamp: parsed.timestamp,
      source: parsed.source,
      events: parsed.events.map(describeEvent),
      damaged: false,
      contentHash: parsed.content_hash,
    }
  } catch {
    return unreadable
  }
}

/**
 * The revisions of an issue, oldest first, from their metadata alone (spec 9.4): no snapshot is read.
 * A revision whose metadata is missing or cannot be understood is listed as damaged, not left out.
 */
export async function listRevisions(fs: FileSystem, id: number): Promise<RevisionRecord[]> {
  const numbers: number[] = []
  for (const entry of await listIfPresent(fs, historyDirectory(id))) {
    const match = SNAPSHOT_NAME.exec(entry.name)
    if (match !== null && entry.kind === "file") {
      numbers.push(Number(match[1]))
    }
  }
  numbers.sort((a, b) => a - b)
  const records: RevisionRecord[] = []
  for (const revision of numbers) {
    records.push(recordOf(revision, await readIfPresent(fs, revisionPaths(id, revision).metadata)))
  }
  return records
}

/**
 * One revision with its snapshot. The hash of the snapshot is checked against the metadata here, when
 * the revision is read (spec 9.2). `null` when there is no such revision.
 */
export async function readRevision(
  fs: FileSystem,
  id: number,
  revision: number,
): Promise<{ record: RevisionRecord; bytes: Uint8Array } | null> {
  const paths = revisionPaths(id, revision)
  const bytes = await readIfPresent(fs, paths.snapshot)
  if (bytes === null) {
    return null
  }
  const record = recordOf(revision, await readIfPresent(fs, paths.metadata))
  return { record: { ...record, damaged: record.damaged || record.contentHash !== contentHash(bytes) }, bytes }
}

/** The snapshot of the newest revision: the head (INV-6). `null` when the issue has no history. */
export async function readHead(fs: FileSystem, id: number): Promise<{ revision: number; bytes: Uint8Array } | null> {
  const revision = await newestRevision(fs, id)
  if (revision === 0) {
    return null
  }
  return { revision, bytes: await fs.readFile(revisionPaths(id, revision).snapshot) }
}
