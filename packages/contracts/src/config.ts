import { z } from "zod"
import { HashSchema, IssueIdSchema, TimestampSchema } from "./fields"
import { WorkspaceConfigSchema } from "./workspace"

// Changing the configuration, its history, and tags (spec 7.6 to 7.8). A change that rewrites issue
// files is a "bulk change": it covers the active and the archived issues, never the trash.

/** How many issues carry a status or a priority. Trashed issues are not counted: they are never touched. */
export const UsageCountSchema = z.strictObject({
  active: z.number().int().min(0),
  archived: z.number().int().min(0),
})
export type UsageCount = z.infer<typeof UsageCountSchema>

/**
 * The statuses and priorities that issue files carry, by ID, with how often (spec 7.7). An ID the
 * configuration does not have is listed too when a file carries it.
 */
export const ConfigUsageSchema = z.strictObject({
  statuses: z.record(z.string(), UsageCountSchema),
  priorities: z.record(z.string(), UsageCountSchema),
})
export type ConfigUsage = z.infer<typeof ConfigUsageSchema>

/** The issues with unsaved text in the window. A change that would rewrite one of them is refused (spec 7.7). */
const UnsavedSchema = z.array(IssueIdSchema)

export const UpdateConfigRequestSchema = z.strictObject({
  config: WorkspaceConfigSchema,
  /** The version of the configuration this change was made from. Another one by now is a conflict (INV-1). */
  seen: HashSchema,
  /** For a status that is deleted while issues carry it: the status those issues get. */
  statusReplacements: z.record(z.string(), z.string()),
  /** For a priority that is deleted while issues carry it: the priority those issues get, or `null` for none. */
  priorityReplacements: z.record(z.string(), z.string().nullable()),
  unsaved: UnsavedSchema,
})
export type UpdateConfigRequest = z.infer<typeof UpdateConfigRequestSchema>

/** What a change did besides what it was asked for: the number of issue files it rewrote. */
export const BulkChangeResultSchema = z.strictObject({ rewritten: z.number().int().min(0) })
export type BulkChangeResult = z.infer<typeof BulkChangeResultSchema>

/** Who wrote a version of the configuration (spec 7.8, 7.10). */
export const ConfigSourceSchema = z.enum(["application", "external"])
export type ConfigSource = z.infer<typeof ConfigSourceSchema>

/** A snapshot of the configuration as its metadata describes it (spec 7.8). */
export const ConfigRevisionInfoSchema = z.strictObject({
  revision: z.number().int().min(1),
  /** `null` when the metadata of the snapshot cannot be read. */
  timestamp: TimestampSchema.nullable(),
  source: ConfigSourceSchema.nullable(),
  /** The metadata is missing or unreadable. Such a snapshot is shown and never restored. */
  damaged: z.boolean(),
  /** It holds exactly what `config.yaml` holds now. */
  current: z.boolean(),
})
export type ConfigRevisionInfo = z.infer<typeof ConfigRevisionInfoSchema>

/** A snapshot with its content, for the preview (spec 7.8). */
export const ConfigRevisionSchema = z.strictObject({
  ...ConfigRevisionInfoSchema.shape,
  /** The file as it was, as text. */
  text: z.string(),
  /** What it says, or `null` when it is not a configuration this version can use. */
  config: WorkspaceConfigSchema.nullable(),
})
export type ConfigRevision = z.infer<typeof ConfigRevisionSchema>

export const GetConfigRevisionRequestSchema = z.strictObject({ revision: z.number().int().min(1) })
export type GetConfigRevisionRequest = z.infer<typeof GetConfigRevisionRequestSchema>

/**
 * Makes a snapshot the configuration again (spec 7.8). Refused when an active or archived issue
 * carries a status or a priority that the snapshot does not have.
 */
export const RestoreConfigRequestSchema = z.strictObject({
  revision: z.number().int().min(1),
  seen: HashSchema,
  unsaved: UnsavedSchema,
})
export type RestoreConfigRequest = z.infer<typeof RestoreConfigRequestSchema>

/** A tag that issue files carry, with how often (spec 7.6). */
export const TagInfoSchema = z.strictObject({
  tag: z.string(),
  active: z.number().int().min(0),
  archived: z.number().int().min(0),
})
export type TagInfo = z.infer<typeof TagInfoSchema>

/** Gives a tag another name in every active and archived issue. The new name must not be in use. */
export const RenameTagRequestSchema = z.strictObject({ from: z.string(), to: z.string(), unsaved: UnsavedSchema })
export type RenameTagRequest = z.infer<typeof RenameTagRequestSchema>

/** Replaces several tags by one in every active and archived issue. */
export const MergeTagsRequestSchema = z.strictObject({
  from: z.array(z.string()).min(1),
  into: z.string(),
  unsaved: UnsavedSchema,
})
export type MergeTagsRequest = z.infer<typeof MergeTagsRequestSchema>

/** How far a bulk change has come: files written, of the files it writes (spec 7.7). */
export const BulkProgressEventSchema = z.strictObject({
  done: z.number().int().min(0),
  total: z.number().int().min(0),
})
export type BulkProgressEvent = z.infer<typeof BulkProgressEventSchema>
