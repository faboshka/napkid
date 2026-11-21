import type { WorkspaceConfig } from "@napkid/contracts"
import type { IssueFields } from "./issue-file"

const DAY_MS = 24 * 60 * 60 * 1000

export type ArchiveTimes = Pick<IssueFields, "status" | "completedAt" | "unarchivedAt" | "restoredAt">

/**
 * The moment from which a completed issue is archived automatically (spec 8.9), in milliseconds since
 * the epoch. `null` when it is not waiting for that at all: automatic archiving is off, its status is
 * not a completed one, or no completion time is recorded.
 *
 * The waiting period counts from the latest of completion, unarchive, and restore, so an issue that
 * was brought back is not taken away again at once, and its completion time stays what it was.
 */
export function archiveDueAt(fields: ArchiveTimes, config: WorkspaceConfig): number | null {
  const { enabled, after_days: afterDays } = config.archiving.automatic
  const category = config.statuses.options.find((option) => option.id === fields.status)?.category
  if (!enabled || category !== "completed" || fields.completedAt === null) {
    return null
  }
  const since = [fields.completedAt, fields.unarchivedAt, fields.restoredAt]
    .filter((time) => time !== null)
    .map((time) => Date.parse(time))
  return Math.max(...since) + afterDays * DAY_MS
}

export function isDueForArchive(fields: ArchiveTimes, config: WorkspaceConfig, now: number): boolean {
  const dueAt = archiveDueAt(fields, config)
  return dueAt !== null && now >= dueAt
}
