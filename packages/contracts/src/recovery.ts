import { z } from "zod"
import { HashSchema, IssueIdSchema, TimestampSchema } from "./fields"

/**
 * Unsaved text that is kept against a crash (spec 10.7). It is not a saved change: it never reaches the
 * issue file or the history until the user saves it.
 */
export const EmergencyDraftSchema = z.strictObject({
  issueId: IssueIdSchema,
  /** The region the text belongs to. Descriptions are the only region with drafts so far. */
  type: z.literal("description"),
  /** The hash of the region as it was when the user started to change it (spec 8.1). */
  baseHash: HashSchema,
  savedAt: TimestampSchema,
  text: z.string(),
})
export type EmergencyDraft = z.infer<typeof EmergencyDraftSchema>

export const SaveDraftRequestSchema = EmergencyDraftSchema.omit({ savedAt: true })
export type SaveDraftRequest = z.infer<typeof SaveDraftRequestSchema>

export const DiscardDraftRequestSchema = EmergencyDraftSchema.pick({ issueId: true, type: true })
export type DiscardDraftRequest = z.infer<typeof DiscardDraftRequestSchema>
