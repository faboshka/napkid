import { z } from "zod"
import { IssueIdSchema, TimestampSchema } from "./fields"
import { IssueDetailSchema } from "./issues"

// Archive and trash (spec 8.7 to 8.11). An issue is named by its ID and by where it is kept; no path
// of a file crosses to the page (spec 14.4).

/** Where an issue that is not on the board is kept. */
export const StoredLocationSchema = z.enum(["archive", "trash"])
export type StoredLocation = z.infer<typeof StoredLocationSchema>

/** A row of the Archive view or of the Trash view (spec 8.8, 8.10). */
export const StoredIssueSchema = z.strictObject({
  id: IssueIdSchema,
  /** The name of the file, which is all there is to show when the file cannot be read as an issue. */
  name: z.string(),
  title: z.string().nullable(),
  status: z.string().nullable(),
  archivedAt: TimestampSchema.nullable(),
  trashedAt: TimestampSchema.nullable(),
  /** Why napkid cannot use the file, when it cannot (spec 11.1). Such a file is never repaired. */
  problem: z.string().nullable(),
})
export type StoredIssue = z.infer<typeof StoredIssueSchema>

/** An archived or trashed issue in full, read when the user looks at it (spec 12.5). */
export const StoredIssueDetailSchema = z.strictObject({
  location: StoredLocationSchema,
  issue: IssueDetailSchema,
  /** The names of the files in the attachment folder that went with the issue. */
  attachments: z.array(z.string()),
  /** How many revisions the history holds: part of what a permanent deletion removes (spec 8.11). */
  revisions: z.number().int().min(0),
})
export type StoredIssueDetail = z.infer<typeof StoredIssueDetailSchema>

export const StoredIssueRequestSchema = z.strictObject({ id: IssueIdSchema, location: StoredLocationSchema })
export type StoredIssueRequest = z.infer<typeof StoredIssueRequestSchema>

/** Moves an issue to the trash, from the board or from the archive (spec 8.7). */
export const TrashIssueRequestSchema = z.strictObject({ id: IssueIdSchema, from: z.enum(["board", "archive"]) })
export type TrashIssueRequest = z.infer<typeof TrashIssueRequestSchema>

/**
 * Brings an issue back to the board, from the archive or from the trash (spec 8.8, 8.10). A status or
 * a priority that the configuration no longer has must be replaced; a priority may also be cleared
 * with `null`. Without a replacement the answer says which value is missing, and nothing has moved.
 */
export const ReturnIssueRequestSchema = z.strictObject({
  id: IssueIdSchema,
  status: z.string().exactOptional(),
  priority: z.string().nullable().exactOptional(),
})
export type ReturnIssueRequest = z.infer<typeof ReturnIssueRequestSchema>

/** What the trash holds, in bytes, counted when the Trash view asks (spec 8.10). */
export const TrashUsageSchema = z.strictObject({
  count: z.number().int().min(0),
  markdownBytes: z.number().int().min(0),
  historyBytes: z.number().int().min(0),
  attachmentBytes: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
})
export type TrashUsage = z.infer<typeof TrashUsageSchema>

/**
 * Asks for the completed issues that are due to be archived (spec 8.9). The window names the issues
 * that have unsaved text, which only it knows; those are left on the board.
 */
export const ArchiveCompletedRequestSchema = z.strictObject({ unsaved: z.array(IssueIdSchema) })
export type ArchiveCompletedRequest = z.infer<typeof ArchiveCompletedRequestSchema>

export const ArchiveCompletedResultSchema = z.strictObject({ archived: z.array(IssueIdSchema) })
export type ArchiveCompletedResult = z.infer<typeof ArchiveCompletedResultSchema>

export const EmptyTrashResultSchema = z.strictObject({ deleted: z.number().int().min(0) })
export type EmptyTrashResult = z.infer<typeof EmptyTrashResultSchema>

/** The archive or the trash holds something else than before. A prompt to ask again (spec 13.3). */
export const LifecycleChangedEventSchema = z.strictObject({ location: StoredLocationSchema })
export type LifecycleChangedEvent = z.infer<typeof LifecycleChangedEventSchema>
