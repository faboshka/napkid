import { z } from "zod"
import { DueDateSchema, HashSchema, IssueIdSchema, TagsSchema, TimestampSchema, TitleSchema } from "./fields"

/** Why a file cannot be managed (spec 6.8). The codes are stable. */
export const PROBLEM_CODES = [
  "unreadable",
  "invalid-utf8",
  "symlink",
  "frontmatter-missing",
  "frontmatter-invalid",
  "id-invalid",
  "title-invalid",
  "status-invalid",
  "status-unknown",
  "id-mismatch",
  "name-not-canonical",
  "duplicate-id",
  "markers-invalid",
  // Not an issue file: `config.yaml`, changed by another program into something that cannot be used (spec 7.10).
  "config-invalid",
] as const
export const ProblemCodeSchema = z.enum(PROBLEM_CODES)
export type ProblemCode = z.infer<typeof ProblemCodeSchema>

export const WorkspaceProblemSchema = z.strictObject({
  /** Workspace-relative, with forward slashes. */
  path: z.string(),
  code: ProblemCodeSchema,
  message: z.string(),
  /** The ID the file name stands for, when it has one. */
  id: IssueIdSchema.exactOptional(),
  /** A line of the file that the message refers to, counted from 1. */
  line: z.number().int().min(1).exactOptional(),
})
export type WorkspaceProblem = z.infer<typeof WorkspaceProblemSchema>

/** What is wrong with an issue that is otherwise usable (spec 6.8). The codes are stable. */
export const WARNING_CODES = [
  "required-field-missing",
  "priority-unknown",
  "priority-invalid",
  "due-date-invalid",
  "tags-invalid",
  "rank-missing",
  "rank-invalid",
  "rank-duplicate",
  "title-invalid",
  "timestamp-invalid",
  "lifecycle-inconsistent",
  "attachment-missing",
] as const
export const WarningCodeSchema = z.enum(WARNING_CODES)
export type WarningCode = z.infer<typeof WarningCodeSchema>

export const IssueWarningSchema = z.strictObject({
  code: WarningCodeSchema,
  /** The frontmatter key the warning is about, when it is about one. */
  field: z.string().exactOptional(),
  message: z.string(),
})
export type IssueWarning = z.infer<typeof IssueWarningSchema>

/** What the board needs to know about an active issue. Values the file does not hold are `null`. */
export const IssueSummarySchema = z.strictObject({
  id: IssueIdSchema,
  title: z.string(),
  status: z.string(),
  /** `null` while the file has no usable rank; such an issue sorts first in its column (spec 6.7). */
  rank: z.string().nullable(),
  priority: z.string().nullable(),
  dueDate: z.string().nullable(),
  tags: z.array(z.string()),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  completedAt: TimestampSchema.nullable(),
  warnings: z.array(IssueWarningSchema),
  /** SHA-256 of the file bytes (spec 8.1). */
  version: HashSchema,
})
export type IssueSummary = z.infer<typeof IssueSummarySchema>

export const IssueUpdateSchema = z.strictObject({
  id: z.string(),
  at: TimestampSchema,
  editedAt: TimestampSchema.nullable(),
  deletedAt: TimestampSchema.nullable(),
  text: z.string(),
  hash: HashSchema,
})
export type IssueUpdate = z.infer<typeof IssueUpdateSchema>

export const IssueDetailSchema = IssueSummarySchema.extend({
  description: z.strictObject({
    text: z.string(),
    /** SHA-256 of the text with line endings normalized to LF (spec 8.1). */
    hash: HashSchema,
  }),
  updates: z.array(IssueUpdateSchema),
  /** The lifecycle times the file holds besides the completion time (spec 6.2, 12.5). */
  archivedAt: TimestampSchema.nullable(),
  unarchivedAt: TimestampSchema.nullable(),
  trashedAt: TimestampSchema.nullable(),
  restoredAt: TimestampSchema.nullable(),
})
export type IssueDetail = z.infer<typeof IssueDetailSchema>

export const CreateIssueInputSchema = z.strictObject({
  title: TitleSchema,
  /** Defaults to the default status of the configuration. */
  status: z.string().exactOptional(),
  priority: z.string().nullable().exactOptional(),
  dueDate: DueDateSchema.nullable().exactOptional(),
  tags: TagsSchema.exactOptional(),
  description: z.string().exactOptional(),
})
export type CreateIssueInput = z.input<typeof CreateIssueInputSchema>

/**
 * A change the user asks for, applied to the file as it is on disk at that moment (spec 8.1). A field
 * change carries the value the user saw; a change to the description or to an update carries the hash
 * of the text it started from. That is what a conflict is judged against. A new update conflicts with
 * nothing.
 */
export const IssueChangeSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("set-title"), value: TitleSchema, seen: z.string() }),
  z.strictObject({ type: z.literal("set-status"), value: z.string(), seen: z.string() }),
  z.strictObject({ type: z.literal("set-priority"), value: z.string().nullable(), seen: z.string().nullable() }),
  z.strictObject({ type: z.literal("set-due-date"), value: DueDateSchema.nullable(), seen: z.string().nullable() }),
  z.strictObject({ type: z.literal("set-tags"), value: TagsSchema, seen: z.array(z.string()) }),
  z.strictObject({ type: z.literal("set-description"), text: z.string(), baseHash: HashSchema }),
  // Updates (spec 8.5). A change to an existing update carries the hash of the update the user saw.
  z.strictObject({ type: z.literal("add-update"), text: z.string() }),
  z.strictObject({
    type: z.literal("edit-update"),
    updateId: z.string().min(1),
    text: z.string(),
    seenHash: HashSchema,
  }),
  z.strictObject({ type: z.literal("delete-update"), updateId: z.string().min(1), seenHash: HashSchema }),
  z.strictObject({ type: z.literal("restore-update"), updateId: z.string().min(1), seenHash: HashSchema }),
])
export type IssueChange = z.input<typeof IssueChangeSchema>

/**
 * Where a card was dropped (spec 8.1, 8.4): the column, and the cards directly above and below it there,
 * `null` at an end of the column. `seen` is the place the issue had when the user picked it up; a move
 * based on a place that has changed since is a conflict.
 */
export const MoveTargetSchema = z.strictObject({
  status: z.string(),
  previousId: IssueIdSchema.nullable(),
  nextId: IssueIdSchema.nullable(),
  seen: z.strictObject({ status: z.string(), rank: z.string().nullable() }),
})
export type MoveTarget = z.infer<typeof MoveTargetSchema>
