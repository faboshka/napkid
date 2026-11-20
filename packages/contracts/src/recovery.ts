import { z } from "zod"
import { HashSchema, IssueIdSchema, TimestampSchema } from "./fields"

/** The hash of an empty region: what a draft of a new update starts from. */
export const EMPTY_REGION_HASH = "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

const UpdateIdSchema = z.string().min(1)

/**
 * Unsaved text that is kept against a crash (spec 10.7). It is not a saved change: it never reaches the
 * issue file or the history until the user saves it. A draft belongs to one region of one issue: the
 * description, an existing update, or the update that is being written (`updateId` is `null`).
 */
export const EmergencyDraftSchema = z.discriminatedUnion("type", [
  z.strictObject({
    issueId: IssueIdSchema,
    type: z.literal("description"),
    /** The hash of the region as it was when the user started to change it (spec 8.1). */
    baseHash: HashSchema,
    savedAt: TimestampSchema,
    text: z.string(),
  }),
  z.strictObject({
    issueId: IssueIdSchema,
    type: z.literal("update"),
    updateId: UpdateIdSchema.nullable(),
    baseHash: HashSchema,
    savedAt: TimestampSchema,
    text: z.string(),
  }),
])
export type EmergencyDraft = z.infer<typeof EmergencyDraftSchema>

export const SaveDraftRequestSchema = z.discriminatedUnion("type", [
  z.strictObject({ issueId: IssueIdSchema, type: z.literal("description"), baseHash: HashSchema, text: z.string() }),
  z.strictObject({
    issueId: IssueIdSchema,
    type: z.literal("update"),
    updateId: UpdateIdSchema.nullable(),
    baseHash: HashSchema,
    text: z.string(),
  }),
])
export type SaveDraftRequest = z.infer<typeof SaveDraftRequestSchema>

export const DiscardDraftRequestSchema = z.discriminatedUnion("type", [
  z.strictObject({ issueId: IssueIdSchema, type: z.literal("description") }),
  z.strictObject({ issueId: IssueIdSchema, type: z.literal("update"), updateId: UpdateIdSchema.nullable() }),
])
export type DiscardDraftRequest = z.infer<typeof DiscardDraftRequestSchema>
