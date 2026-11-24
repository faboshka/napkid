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

/**
 * A change that was interrupted and that the app cannot finish by itself (spec 10.5). A workspace
 * that holds one does not open; the `WORKSPACE_RECOVERY_REQUIRED` error carries this as its details.
 * Every path is relative to the workspace.
 */
export const InterruptedChangeSchema = z.strictObject({
  id: z.string().min(1),
  /** A short name of what was being done. `unknown` when the record of the change cannot be read. */
  operation: z.string(),
  /**
   * `blocked`: a file could not be reached, and trying again may help. `unexpected-state`: a file is
   * neither what it was before the change nor what the change makes of it. `unreadable-journal`: the
   * record of the change itself cannot be read.
   */
  reason: z.enum(["blocked", "unexpected-state", "unreadable-journal"]),
  /** The path that stopped it. */
  path: z.string(),
  message: z.string(),
  /** Every path the change touches, in order. Empty when its record cannot be read. */
  paths: z.array(z.string()),
  /** Where the content it was going to write is kept. */
  preservedIn: z.string(),
})
export type InterruptedChange = z.infer<typeof InterruptedChangeSchema>

/** Where a change that is given up goes, with what it was going to write (spec 10.5). */
export const SET_ASIDE_PATH = ".napkid/recovery/set-aside"
