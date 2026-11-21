import { type ConfigSource, ConfigSourceSchema, formatTimestamp, HashSchema, TimestampSchema } from "@napkid/contracts"
import { z } from "zod"
import { type FileSystem, isFileSystemError, listIfPresent } from "../persistence/file-system"
import { contentHash } from "../persistence/hash"
import type { PlannedStep } from "../persistence/transaction"
import { WORKSPACE_PATHS } from "./paths"

// The versions of `config.yaml` (spec 7.8): each one a copy of the file as it was, `NNNNNN.yaml`, with
// a `NNNNNN.json` beside it that says when it was written and by whom. Numbers only ever go up, also
// after the oldest snapshots have been removed.

export const CONFIG_META_VERSION = 1

const SNAPSHOT_NAME = /^([0-9]{6,})\.yaml$/

export function configSnapshotPaths(revision: number): { snapshot: string; metadata: string } {
  const name = String(revision).padStart(6, "0")
  return {
    snapshot: `${WORKSPACE_PATHS.configHistory}/${name}.yaml`,
    metadata: `${WORKSPACE_PATHS.configHistory}/${name}.json`,
  }
}

/** The metadata file of a snapshot, as bytes. */
export function renderConfigSnapshotMetadata(snapshot: {
  readonly number: number
  readonly timestampMs: number
  readonly source: ConfigSource
  readonly bytes: Uint8Array
}): Uint8Array {
  const metadata = {
    meta_version: CONFIG_META_VERSION,
    revision: snapshot.number,
    timestamp: formatTimestamp(snapshot.timestampMs),
    source: snapshot.source,
    content_hash: contentHash(snapshot.bytes),
  }
  return new TextEncoder().encode(`${JSON.stringify(metadata, null, 2)}\n`)
}

const MetadataSchema = z.object({
  meta_version: z.literal(CONFIG_META_VERSION),
  revision: z.number().int().min(1),
  timestamp: TimestampSchema,
  source: ConfigSourceSchema,
  content_hash: HashSchema,
})

/** A snapshot as its metadata describes it, with the hash its content is expected to have. */
export interface ConfigSnapshotRecord {
  readonly revision: number
  readonly timestamp: string | null
  readonly source: ConfigSource | null
  /** The metadata is missing or cannot be understood. */
  readonly damaged: boolean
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

function recordOf(revision: number, metadata: Uint8Array | null): ConfigSnapshotRecord {
  const unreadable: ConfigSnapshotRecord = {
    revision,
    timestamp: null,
    source: null,
    damaged: true,
    contentHash: null,
  }
  if (metadata === null) {
    return unreadable
  }
  try {
    const parsed = MetadataSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(metadata)))
    // A metadata file that describes another snapshot than its name says is not trusted.
    if (parsed.revision !== revision) {
      return unreadable
    }
    return {
      revision,
      timestamp: parsed.timestamp,
      source: parsed.source,
      damaged: false,
      contentHash: parsed.content_hash,
    }
  } catch {
    return unreadable
  }
}

/** The numbers of the snapshots that exist, lowest first. Other files in the folder are not napkid's. */
async function snapshotNumbers(fs: FileSystem): Promise<number[]> {
  const numbers: number[] = []
  for (const entry of await listIfPresent(fs, WORKSPACE_PATHS.configHistory)) {
    const match = SNAPSHOT_NAME.exec(entry.name)
    if (match !== null && entry.kind === "file") {
      numbers.push(Number(match[1]))
    }
  }
  return numbers.sort((a, b) => a - b)
}

/** The snapshots, oldest first, from their metadata alone. One without usable metadata is listed as damaged. */
export async function listConfigSnapshots(fs: FileSystem): Promise<ConfigSnapshotRecord[]> {
  const records: ConfigSnapshotRecord[] = []
  for (const revision of await snapshotNumbers(fs)) {
    records.push(recordOf(revision, await readIfPresent(fs, configSnapshotPaths(revision).metadata)))
  }
  return records
}

/**
 * One snapshot with its content. The content is compared with the hash in the metadata here, when it
 * is read; one that does not match is damaged. `null` when there is no such snapshot.
 */
export async function readConfigSnapshot(
  fs: FileSystem,
  revision: number,
): Promise<{ record: ConfigSnapshotRecord; bytes: Uint8Array } | null> {
  const paths = configSnapshotPaths(revision)
  const bytes = await readIfPresent(fs, paths.snapshot)
  if (bytes === null) {
    return null
  }
  const record = recordOf(revision, await readIfPresent(fs, paths.metadata))
  return { record: { ...record, damaged: record.damaged || record.contentHash !== contentHash(bytes) }, bytes }
}

/** The hash of what the newest snapshot holds, from its content. `null` when there is no snapshot. */
export async function newestConfigSnapshotHash(fs: FileSystem): Promise<string | null> {
  const newest = (await snapshotNumbers(fs)).at(-1)
  if (newest === undefined) {
    return null
  }
  const bytes = await readIfPresent(fs, configSnapshotPaths(newest).snapshot)
  return bytes === null ? null : contentHash(bytes)
}

export interface NewConfigSnapshot {
  readonly bytes: Uint8Array
  readonly timestampMs: number
  readonly source: ConfigSource
}

/**
 * The steps that add snapshots, oldest first, and remove the oldest ones beyond the limit (spec 7.8,
 * the exception of INV-9). `maxRevisions` is the limit that holds once the change is through; `null`
 * keeps everything. Only files that are snapshots by their name are ever removed.
 */
export async function configSnapshotSteps(
  fs: FileSystem,
  snapshots: readonly NewConfigSnapshot[],
  maxRevisions: number | null,
): Promise<PlannedStep[]> {
  const existing = await snapshotNumbers(fs)
  // A new snapshot that would be removed at once is not written at all.
  const added = maxRevisions === null ? snapshots : snapshots.slice(Math.max(0, snapshots.length - maxRevisions))
  const surplus = maxRevisions === null ? 0 : Math.max(0, existing.length + added.length - maxRevisions)
  const steps: PlannedStep[] = []
  let number = (existing.at(-1) ?? 0) + 1
  for (const snapshot of added) {
    const paths = configSnapshotPaths(number)
    steps.push(
      { op: "put", target: paths.snapshot, data: snapshot.bytes, before: null },
      { op: "put", target: paths.metadata, data: renderConfigSnapshotMetadata({ ...snapshot, number }), before: null },
    )
    number += 1
  }
  for (const revision of existing.slice(0, surplus)) {
    const paths = configSnapshotPaths(revision)
    for (const path of [paths.snapshot, paths.metadata]) {
      if ((await fs.stat(path))?.kind === "file") {
        steps.push({ op: "remove", path, entry: { kind: "file", hash: contentHash(await fs.readFile(path)) } })
      }
    }
  }
  return steps
}
