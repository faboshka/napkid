import { formatTimestamp } from "@napkid/contracts"
import { type FileSystem, listIfPresent } from "../persistence/file-system"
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
      readonly field: "title" | "status" | "priority" | "due_date" | "tags"
      readonly from: string | readonly string[] | null
      readonly to: string | readonly string[] | null
    }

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

/** The snapshot of the newest revision: the head (INV-6). `null` when the issue has no history. */
export async function readHead(fs: FileSystem, id: number): Promise<{ revision: number; bytes: Uint8Array } | null> {
  const revision = await newestRevision(fs, id)
  if (revision === 0) {
    return null
  }
  return { revision, bytes: await fs.readFile(revisionPaths(id, revision).snapshot) }
}
