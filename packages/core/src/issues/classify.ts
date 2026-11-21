import type { ConfigurableField, IssueWarning, StoredLocation, WorkspaceConfig } from "@napkid/contracts"
import type { IssueDocument, IssueFields, IssueFileProblem } from "./issue-file"

/** A status that the configuration does not have makes the file a Problem (spec 6.8). */
export function statusProblem(fields: IssueFields, config: WorkspaceConfig): IssueFileProblem | null {
  if (config.statuses.options.some((option) => option.id === fields.status)) {
    return null
  }
  return {
    code: "status-unknown",
    message: `The status "${fields.status}" is not one of the statuses of this workspace.`,
  }
}

const FIELD_KEYS: Record<ConfigurableField, string> = { priority: "priority", due_date: "due_date", tags: "tags" }

/**
 * The Warnings of an issue (spec 6.8): what the file alone shows, plus what only the configuration
 * can tell. A field that is switched off produces none, because the app does not show it. Whether
 * the lifecycle times fit is judged against the place the file is in: the board unless said otherwise.
 */
export function issueWarnings(
  document: IssueDocument,
  config: WorkspaceConfig,
  location: "board" | StoredLocation = "board",
): IssueWarning[] {
  const { fields } = document
  const off = (field: ConfigurableField): boolean => config.fields[field].mode === "off"
  const isOff = (key: string | undefined): boolean =>
    (key === "priority" && off("priority")) ||
    (key === "due_date" && off("due_date")) ||
    (key === "tags" && off("tags"))
  const warnings = document.warnings.filter((warning) => !isOff(warning.field))
  const has = (key: string): boolean => warnings.some((warning) => warning.field === key)
  const add = (code: IssueWarning["code"], field: string, message: string): void => {
    warnings.push({ code, field, message })
  }

  if (!off("priority") && fields.priority !== null) {
    if (!config.priorities.options.some((option) => option.id === fields.priority)) {
      add(
        "priority-unknown",
        "priority",
        `The priority "${fields.priority}" is not one of the priorities of this workspace.`,
      )
    }
  }

  const empty: Record<ConfigurableField, boolean> = {
    priority: fields.priority === null,
    due_date: fields.dueDate === null,
    tags: fields.tags.length === 0,
  }
  for (const field of ["priority", "due_date", "tags"] as const) {
    if (config.fields[field].mode === "required" && empty[field] && !has(FIELD_KEYS[field])) {
      add("required-field-missing", FIELD_KEYS[field], `This workspace requires a value for "${FIELD_KEYS[field]}".`)
    }
  }

  const category = config.statuses.options.find((option) => option.id === fields.status)?.category
  if (!has("completed_at")) {
    if (category === "completed" && fields.completedAt === null) {
      add(
        "lifecycle-inconsistent",
        "completed_at",
        "The status is a completed one, but no completion time is recorded.",
      )
    } else if (category === "active" && fields.completedAt !== null) {
      add(
        "lifecycle-inconsistent",
        "completed_at",
        "A completion time is recorded, but the status is not a completed one.",
      )
    }
  }
  if (location !== "board") {
    return warnings
  }
  if (fields.archivedAt !== null) {
    add("lifecycle-inconsistent", "archived_at", "The file says it is archived, but it is among the active issues.")
  }
  if (fields.trashedAt !== null) {
    add("lifecycle-inconsistent", "trashed_at", "The file says it is in the trash, but it is among the active issues.")
  }
  return warnings
}
