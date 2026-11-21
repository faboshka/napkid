import { z } from "zod"
import { hasLineBreakOrControl, OptionIdSchema } from "./fields"

/** The only on-disk schema this version reads and writes (spec 7.9). */
export const SCHEMA_VERSION = 1

const NAME_MAX_LENGTH = 40
const WORKSPACE_NAME_MAX_LENGTH = 100

function oneLine(max: number) {
  return z.string().refine(
    (value) => {
      const length = Array.from(value.trim()).length
      return length >= 1 && length <= max && !hasLineBreakOrControl(value)
    },
    { message: `Must be one line of 1 to ${max} characters.` },
  )
}

const DAYS = "A whole number of days from 1 to 3650."
const REVISIONS = "A whole number from 1, or no limit."

const ColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, { message: "A color is written as #RRGGBB." })

export const StatusCategorySchema = z.enum(["active", "completed"])
export type StatusCategory = z.infer<typeof StatusCategorySchema>

export const StatusOptionSchema = z.object({
  id: OptionIdSchema,
  name: oneLine(NAME_MAX_LENGTH),
  category: StatusCategorySchema,
  color: ColorSchema,
})
export type StatusOption = z.infer<typeof StatusOptionSchema>

export const PriorityOptionSchema = z.object({
  id: OptionIdSchema,
  name: oneLine(NAME_MAX_LENGTH),
  color: ColorSchema,
})
export type PriorityOption = z.infer<typeof PriorityOptionSchema>

export const FieldModeSchema = z.enum(["off", "optional", "required"])
export type FieldMode = z.infer<typeof FieldModeSchema>

export const FieldSettingSchema = z.object({
  mode: FieldModeSchema,
  visibility: z.enum(["details_only", "card_and_details"]),
})
export type FieldSetting = z.infer<typeof FieldSettingSchema>

export const CONFIGURABLE_FIELDS = ["priority", "due_date", "tags"] as const
export type ConfigurableField = (typeof CONFIGURABLE_FIELDS)[number]

function duplicates(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))]
}

/**
 * A workspace configuration, shaped exactly like `config.yaml` (spec 7.1) and valid by every rule of
 * spec 7.2. Keys the app does not know are dropped from this value; they stay in the file.
 */
export const WorkspaceConfigSchema = z
  .object({
    schema_version: z.literal(SCHEMA_VERSION),
    workspace: z.object({ name: oneLine(WORKSPACE_NAME_MAX_LENGTH) }),
    fields: z.object({
      priority: FieldSettingSchema,
      due_date: FieldSettingSchema,
      tags: FieldSettingSchema,
    }),
    statuses: z.object({
      default: z.string(),
      options: z.array(StatusOptionSchema).min(1, { message: "At least one status is needed." }),
    }),
    priorities: z.object({
      default: z.string().nullable(),
      options: z.array(PriorityOptionSchema),
    }),
    archiving: z.object({
      automatic: z.object({
        enabled: z.boolean(),
        after_days: z.int({ message: DAYS }).min(1, { message: DAYS }).max(3650, { message: DAYS }),
      }),
    }),
    configuration_history: z.object({
      max_revisions: z.int({ message: REVISIONS }).min(1, { message: REVISIONS }).nullable(),
    }),
  })
  .superRefine((config, context) => {
    const report = (path: (string | number)[], message: string) => context.addIssue({ code: "custom", path, message })
    const statusIds = config.statuses.options.map((option) => option.id)
    const priorityIds = config.priorities.options.map((option) => option.id)
    for (const id of duplicates(statusIds)) {
      report(["statuses", "options"], `The status ID "${id}" is used more than once.`)
    }
    for (const id of duplicates(priorityIds)) {
      report(["priorities", "options"], `The priority ID "${id}" is used more than once.`)
    }
    if (!config.statuses.options.some((option) => option.category === "active")) {
      report(["statuses", "options"], "At least one status must be in the active category.")
    }
    const defaultStatus = config.statuses.options.find((option) => option.id === config.statuses.default)
    if (defaultStatus === undefined) {
      report(["statuses", "default"], `The default status "${config.statuses.default}" does not exist.`)
    } else if (defaultStatus.category !== "active") {
      report(["statuses", "default"], "The default status must be in the active category.")
    }
    if (config.priorities.default !== null && !priorityIds.includes(config.priorities.default)) {
      report(["priorities", "default"], `The default priority "${config.priorities.default}" does not exist.`)
    }
  })
export type WorkspaceConfig = z.infer<typeof WorkspaceConfigSchema>

/** One thing wrong with a configuration, addressed by its position in `config.yaml`. */
export const ConfigIssueSchema = z.strictObject({
  path: z.string(),
  message: z.string(),
})
export type ConfigIssue = z.infer<typeof ConfigIssueSchema>

/** Validates a parsed `config.yaml` value. Returns the configuration, or everything that is wrong with it. */
export function validateWorkspaceConfig(
  value: unknown,
): { ok: true; config: WorkspaceConfig } | { ok: false; issues: ConfigIssue[] } {
  const result = WorkspaceConfigSchema.safeParse(value)
  if (result.success) {
    return { ok: true, config: result.data }
  }
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
  }
}

/** The configuration a new workspace starts with (spec 7.1). */
export function defaultWorkspaceConfig(name: string): WorkspaceConfig {
  return {
    schema_version: SCHEMA_VERSION,
    workspace: { name },
    fields: {
      priority: { mode: "optional", visibility: "card_and_details" },
      due_date: { mode: "optional", visibility: "details_only" },
      tags: { mode: "optional", visibility: "card_and_details" },
    },
    statuses: {
      default: "backlog",
      options: [
        { id: "backlog", name: "Backlog", category: "active", color: "#8893A4" },
        { id: "todo", name: "Todo", category: "active", color: "#64748B" },
        { id: "in-progress", name: "In Progress", category: "active", color: "#D6A13C" },
        { id: "in-review", name: "In Review", category: "active", color: "#8B78C8" },
        { id: "done", name: "Done", category: "completed", color: "#399C75" },
      ],
    },
    priorities: {
      default: null,
      options: [
        { id: "low", name: "Low", color: "#64748B" },
        { id: "medium", name: "Medium", color: "#5086D8" },
        { id: "high", name: "High", color: "#D6A13C" },
        { id: "urgent", name: "Urgent", color: "#D35D5D" },
      ],
    },
    archiving: { automatic: { enabled: true, after_days: 30 } },
    configuration_history: { max_revisions: 30 },
  }
}
