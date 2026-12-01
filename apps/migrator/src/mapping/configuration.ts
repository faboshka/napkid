import { defaultWorkspaceConfig, type WorkspaceConfig } from "@napkid/contracts"
import { MigratorError } from "../errors.ts"
import type { ExtractedField, ExtractedOption } from "../github/types.ts"
import type { FieldMapping } from "./fields.ts"
import type { Mapping } from "./mapping-file.ts"
import { oneLine, optionColor, optionIds, plainName } from "./names.ts"

// The configuration of the new workspace (migrator spec 12, 13, 14.1, 19.3): the options of the
// mapped fields as statuses and priorities, in the form napkid accepts.

const OPTION_NAME_MAX = 40
const WORKSPACE_NAME_MAX = 100

/** Names that mean finished work (spec 12.2). The list is short on purpose: a name of the user's own is not guessed at. */
const COMPLETED_NAMES: readonly string[] = ["done", "completed", "complete", "closed"]
/** Names of the status that new work starts in (spec 12.3). */
const DEFAULT_NAMES: readonly string[] = ["backlog", "todo", "to do"]
/** The usual words for a priority, from the lowest to the highest (spec 13.2). */
const PRIORITY_WORDS: readonly string[] = ["low", "medium", "high", "urgent"]

export interface MappedOption {
  /** The ID of the option on GitHub: what the value of an item refers to. */
  readonly githubId: string
  /** The name on GitHub, whole. */
  readonly githubName: string
  readonly id: string
  readonly name: string
  readonly color: string
}

export interface MappedStatus extends MappedOption {
  readonly category: "active" | "completed"
}

/** A change that was made so that napkid accepts something (spec 12.1, 26.3). */
export interface NameChange {
  readonly what: "workspace name" | "status name" | "priority name" | "color"
  readonly from: string
  readonly to: string
}

export interface MappedConfiguration {
  readonly config: WorkspaceConfig
  /** Empty for a project without a status field. */
  readonly statuses: readonly MappedStatus[]
  /** From the lowest to the highest. Empty when no priority field is mapped. */
  readonly priorities: readonly MappedOption[]
  /** Where the order of the priorities comes from (spec 13.2). */
  readonly priorityOrder: "mapping file" | "recognized" | "as on GitHub" | null
  readonly changes: readonly NameChange[]
}

function invalid(message: string): MigratorError {
  return new MigratorError("MAPPING_INVALID", message)
}

/** The options that a list of the mapping file names, each found by its name. */
function optionsNamed(
  options: readonly ExtractedOption[],
  names: readonly string[],
  what: string,
  field: ExtractedField,
): ExtractedOption[] {
  return names.map((name) => {
    const exact = options.filter((option) => option.name === name)
    const found = exact.length > 0 ? exact : options.filter((option) => plainName(option.name) === plainName(name))
    const [option] = found
    if (option === undefined || found.length > 1) {
      const problem = option === undefined ? "has no such option" : "has several options of that name"
      throw invalid(`The mapping file names "${name}" under ${what}, and the field "${field.name}" ${problem}.`)
    }
    return option
  })
}

function mapped(options: readonly ExtractedOption[], kind: "status" | "priority", changes: NameChange[]) {
  const ids = optionIds(
    options.map((option) => option.name),
    kind,
  )
  return options.map((option, index): MappedOption => {
    const name = oneLine(option.name, OPTION_NAME_MAX) || `${kind === "status" ? "Status" : "Priority"} ${index + 1}`
    if (name !== option.name) {
      changes.push({ what: `${kind} name`, from: option.name, to: name })
    }
    const { color, known } = optionColor(option.color)
    if (!known) {
      changes.push({ what: "color", from: option.color, to: color })
    }
    return { githubId: option.id, githubName: option.name, id: ids[index] ?? `${kind}-${index + 1}`, name, color }
  })
}

function statusesOf(field: ExtractedField, mapping: Mapping, changes: NameChange[]) {
  const options = field.options ?? []
  if (options.length === 0) {
    throw new MigratorError(
      "MAPPING_NEEDED",
      `The status field "${field.name}" has no options, so no item can have a status. Name another field in a mapping file, as fields.status.`,
    )
  }
  // The file wins: with a list of its own, the usual names decide nothing (spec 12.2).
  const listed = mapping.statuses.completed
  const completed =
    listed === undefined
      ? options.filter((option) => COMPLETED_NAMES.includes(plainName(option.name)))
      : optionsNamed(options, listed, "statuses.completed", field)
  const statuses = mapped(options, "status", changes).map(
    (status, index): MappedStatus => ({
      ...status,
      category: completed.includes(options[index] as ExtractedOption) ? "completed" : "active",
    }),
  )
  const active = statuses.filter((status) => status.category === "active")
  const [firstActive] = active
  if (firstActive === undefined) {
    throw new MigratorError(
      "MAPPING_NEEDED",
      `Every status of "${field.name}" counts as completed, and a workspace needs one that is not. Say which statuses are completed in a mapping file, as statuses.completed.`,
    )
  }
  const named = mapping.statuses.default
  if (named === undefined) {
    const usual = active.find((status) => DEFAULT_NAMES.includes(plainName(status.githubName)))
    return { statuses, standard: (usual ?? firstActive).id }
  }
  const [option] = optionsNamed(options, [named], "statuses.default", field)
  const standard = statuses.find((status) => status.githubId === option?.id)
  if (standard === undefined || standard.category !== "active") {
    throw invalid(
      `The mapping file names "${named}" as the default status, and that status is a completed one. The default must be a status that work starts in.`,
    )
  }
  return { statuses, standard: standard.id }
}

/** The options of the priority field from the lowest to the highest, and where that order comes from. */
function ordered(field: ExtractedField, mapping: Mapping) {
  const options = field.options ?? []
  const listed = mapping.priorities.order
  if (listed !== undefined) {
    const named = optionsNamed(options, listed, "priorities.order", field)
    const missing = options.filter((option) => !named.includes(option))
    if (missing.length > 0 || new Set(named).size !== named.length) {
      const which = missing.map((option) => `"${option.name}"`).join(", ")
      throw invalid(
        `priorities.order of the mapping file must list every option of "${field.name}" once${which === "" ? "" : `; missing: ${which}`}.`,
      )
    }
    return { options: named, order: "mapping file" as const }
  }
  const names = options.map((option) => plainName(option.name))
  const distinct = new Set(names).size === names.length
  if (distinct && options.length > 0 && names.every((name) => /^p\d+$/.test(name))) {
    // P0 is the most urgent, so the highest number is the lowest priority.
    const byNumber = [...options].sort(
      (a, b) => Number(plainName(b.name).slice(1)) - Number(plainName(a.name).slice(1)),
    )
    return { options: byNumber, order: "recognized" as const }
  }
  if (distinct && options.length > 0 && names.every((name) => PRIORITY_WORDS.includes(name))) {
    const byWord = [...options].sort(
      (a, b) => PRIORITY_WORDS.indexOf(plainName(a.name)) - PRIORITY_WORDS.indexOf(plainName(b.name)),
    )
    return { options: byWord, order: "recognized" as const }
  }
  return { options: [...options], order: "as on GitHub" as const }
}

/**
 * The configuration for the fields that were settled. Automatic archiving is off, so that work
 * finished long ago stays on the board the first time it is opened (spec 19.3).
 */
export function mapConfiguration(projectTitle: string, fields: FieldMapping, mapping: Mapping): MappedConfiguration {
  const changes: NameChange[] = []
  const name = oneLine(projectTitle, WORKSPACE_NAME_MAX) || "GitHub project"
  if (name !== projectTitle) {
    changes.push({ what: "workspace name", from: projectTitle, to: name })
  }
  const base = defaultWorkspaceConfig(name)

  if (fields.status === null && (mapping.statuses.default !== undefined || mapping.statuses.completed !== undefined)) {
    throw invalid("The mapping file says something about statuses, and no status field of the project is mapped.")
  }
  if (fields.priority === null && mapping.priorities.order !== undefined) {
    throw invalid("The mapping file gives an order of priorities, and no priority field of the project is mapped.")
  }
  const status = fields.status === null ? null : statusesOf(fields.status, mapping, changes)
  const priority = fields.priority === null ? null : ordered(fields.priority, mapping)
  const priorities = priority === null ? [] : mapped(priority.options, "priority", changes)

  const config: WorkspaceConfig = {
    ...base,
    fields: {
      // Without a field on GitHub, the field is off, and can be switched on later (spec 13.4, 14.1).
      priority: priority === null ? { ...base.fields.priority, mode: "off" } : base.fields.priority,
      due_date: fields.dueDate === null ? { ...base.fields.due_date, mode: "off" } : base.fields.due_date,
      tags: base.fields.tags,
    },
    statuses:
      status === null
        ? base.statuses
        : {
            default: status.standard,
            options: status.statuses.map(({ id, name: label, category, color }) => ({
              id,
              name: label,
              category,
              color,
            })),
          },
    priorities:
      priority === null
        ? base.priorities
        : { default: null, options: priorities.map(({ id, name: label, color }) => ({ id, name: label, color })) },
    archiving: { automatic: { ...base.archiving.automatic, enabled: false } },
  }
  return {
    config,
    statuses: status?.statuses ?? [],
    priorities,
    priorityOrder: priority?.order ?? null,
    changes,
  }
}
