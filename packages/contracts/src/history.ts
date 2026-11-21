import { z } from "zod"
import { HashSchema, IssueIdSchema, TimestampSchema } from "./fields"
import { IssueUpdateSchema } from "./issues"

/** Who made the change a revision records (spec 9.2). */
export const RevisionSourceSchema = z.enum(["application", "external", "automatic", "migration"])
export type RevisionSource = z.infer<typeof RevisionSourceSchema>

const FieldValueSchema = z.union([z.string(), z.array(z.string()), z.null()])

/**
 * What a revision changed (spec 9.2), as the history views need it. An event the app does not know,
 * written by a newer version or by hand, is passed on as `unknown` and never hidden.
 */
export const RevisionEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("issue_created") }),
  z.strictObject({ type: z.literal("external_change") }),
  z.strictObject({ type: z.literal("description_changed") }),
  z.strictObject({
    type: z.literal("rank_changed"),
    from: z.string().nullable(),
    to: z.string().nullable(),
  }),
  z.strictObject({
    type: z.literal("field_changed"),
    // `completed_at` is named only by a change of the category of a status, which changes nothing else.
    field: z.enum(["title", "status", "priority", "due_date", "tags", "completed_at"]),
    from: FieldValueSchema,
    to: FieldValueSchema,
  }),
  z.strictObject({
    type: z.enum(["update_added", "update_edited", "update_deleted", "update_restored"]),
    updateId: z.string(),
  }),
  z.strictObject({ type: z.literal("revision_restored"), revision: z.number().int().min(1) }),
  // The lifecycle of spec 8.7. Where the issue went is in the name of the event.
  z.strictObject({ type: z.enum(["archived", "unarchived", "trashed", "restored_from_trash"]) }),
  z.strictObject({ type: z.literal("unknown"), name: z.string() }),
])
export type RevisionEvent = z.infer<typeof RevisionEventSchema>

/** A revision as its metadata describes it. The Activity view needs nothing else (spec 9.4). */
export const RevisionInfoSchema = z.strictObject({
  revision: z.number().int().min(1),
  /** `null` when the metadata of the revision cannot be read. */
  timestamp: TimestampSchema.nullable(),
  source: RevisionSourceSchema.nullable(),
  events: z.array(RevisionEventSchema),
  /**
   * The metadata is missing or unreadable, or the snapshot is not the content the metadata recorded.
   * A damaged revision is shown as such and never restored (spec 9.2).
   */
  damaged: z.boolean(),
})
export type RevisionInfo = z.infer<typeof RevisionInfoSchema>

/** What a snapshot says about the issue, when it can be read as an issue file. */
export const RevisionIssueSchema = z.strictObject({
  title: z.string(),
  status: z.string(),
  priority: z.string().nullable(),
  dueDate: z.string().nullable(),
  tags: z.array(z.string()),
  description: z.string(),
  updates: z.array(IssueUpdateSchema),
})
export type RevisionIssue = z.infer<typeof RevisionIssueSchema>

export const RevisionSchema = RevisionInfoSchema.extend({
  /** The snapshot: the whole issue file as it was. */
  markdown: z.string(),
  issue: RevisionIssueSchema.nullable(),
})
export type Revision = z.infer<typeof RevisionSchema>

export const GetRevisionRequestSchema = z.strictObject({ id: IssueIdSchema, revision: z.number().int().min(1) })
export type GetRevisionRequest = z.infer<typeof GetRevisionRequestSchema>

/**
 * Sets an issue back to what a revision holds (spec 9.6). `seenVersion` is the version of the issue
 * file the user was looking at. A status or priority of the revision that the configuration no longer
 * has must be replaced; a priority may also be cleared with `null`.
 */
export const RestoreRevisionRequestSchema = z.strictObject({
  id: IssueIdSchema,
  revision: z.number().int().min(1),
  seenVersion: HashSchema,
  status: z.string().exactOptional(),
  priority: z.string().nullable().exactOptional(),
})
export type RestoreRevisionRequest = z.infer<typeof RestoreRevisionRequestSchema>
