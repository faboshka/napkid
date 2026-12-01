import { MigratorError } from "../errors.ts"
import type { ExtractedField } from "../github/types.ts"
import type { Mapping } from "./mapping-file.ts"
import { plainName } from "./names.ts"

// Which fields of the project become the status, the priority, and the due date (migrator spec 10).
// A field is found by its name and its type; from then on it is known by its ID.

export interface FieldMapping {
  /** Null for a project without a status field: the workspace gets napkid's own statuses (spec 12.5). */
  readonly status: ExtractedField | null
  readonly priority: ExtractedField | null
  readonly dueDate: ExtractedField | null
  /** What was left unmapped although it might have been meant, with the way to settle it. */
  readonly notes: readonly string[]
  /** The field definitions of the project that nothing was mapped from (spec 10.4). */
  readonly unmapped: readonly ExtractedField[]
}

type Role = "status" | "priority" | "due date"

const KEY: Readonly<Record<Role, string>> = { status: "status", priority: "priority", "due date": "due_date" }
const TYPE: Readonly<Record<Role, string>> = {
  status: "SINGLE_SELECT",
  priority: "SINGLE_SELECT",
  "due date": "DATE",
}
const KIND: Readonly<Record<string, string>> = { SINGLE_SELECT: "a single-select field", DATE: "a date field" }
/** The names a field usually has (spec 10.2), as `plainName` gives them. */
const USUAL: Readonly<Record<Role, readonly string[]>> = {
  status: ["status"],
  priority: ["priority"],
  "due date": ["due date", "target date"],
}

const quoted = (fields: readonly ExtractedField[]) => fields.map((field) => `"${field.name}"`).join(", ")

/** The field that the mapping file names. It must be there, once, and of a type that fits (spec 10.3, 11.2). */
function named(fields: readonly ExtractedField[], role: Role, name: string): ExtractedField {
  const exact = fields.filter((field) => field.name === name)
  const found = exact.length > 0 ? exact : fields.filter((field) => field.name.toLowerCase() === name.toLowerCase())
  const [field] = found
  if (field === undefined || found.length > 1) {
    const problem = field === undefined ? "the project has no field of that name" : "several fields have that name"
    throw new MigratorError(
      "MAPPING_INVALID",
      `The mapping file names "${name}" as the ${role} field (fields.${KEY[role]}), and ${problem}.`,
    )
  }
  if (field.dataType !== TYPE[role]) {
    throw new MigratorError(
      "MAPPING_INVALID",
      `The mapping file names "${name}" as the ${role} field (fields.${KEY[role]}), and that is not ${KIND[TYPE[role]]}.`,
    )
  }
  return field
}

/**
 * The word that makes a field a candidate when none has a usual name. A date field has none: a
 * project has many dates, and "due" in a name does not make one the date an issue is due.
 */
const WORD: Readonly<Record<Role, string | null>> = { status: "status", priority: "priority", "due date": null }

/**
 * The candidates for a role: fields of the fitting type with one of the usual names, or, failing
 * that, with the word in their name. A field of another type is never one, whatever it is called.
 */
function candidates(fields: readonly ExtractedField[], role: Role): ExtractedField[] {
  const fitting = fields.filter((field) => field.dataType === TYPE[role])
  const usual = fitting.filter((field) => USUAL[role].includes(plainName(field.name)))
  const word = WORD[role]
  if (usual.length > 0 || word === null) {
    return usual
  }
  return fitting.filter((field) => plainName(field.name).split(" ").includes(word))
}

/**
 * Settles the three fields. What the mapping file names wins; the rest is discovered where that is
 * safe. Several plausible status fields stop the migration (the status is essential); several
 * plausible priority or date fields leave that field unmapped, with a note.
 */
export function resolveFields(fields: readonly ExtractedField[], mapping: Mapping): FieldMapping {
  const notes: string[] = []
  const resolve = (role: Role, name: string | undefined, taken: readonly (ExtractedField | null)[]) => {
    if (name !== undefined) {
      return named(fields, role, name)
    }
    const found = candidates(fields, role).filter((field) => !taken.includes(field))
    if (found.length <= 1) {
      return found[0] ?? null
    }
    const advice = `Name the one that is meant in a mapping file, as fields.${KEY[role]}.`
    if (role === "status") {
      throw new MigratorError(
        "MAPPING_NEEDED",
        `Several fields of the project could be its status: ${quoted(found)}. ${advice}`,
      )
    }
    notes.push(`Several fields could be the ${role}: ${quoted(found)}. None was mapped. ${advice}`)
    return null
  }

  const status = resolve("status", mapping.fields.status, [])
  const priority = resolve("priority", mapping.fields.priority, [status])
  if (priority !== null && priority === status) {
    throw new MigratorError(
      "MAPPING_INVALID",
      `The mapping file names "${priority.name}" as the status field and as the priority field. One field cannot be both.`,
    )
  }
  const dueDate = resolve("due date", mapping.fields.dueDate, [])
  const mapped = [status, priority, dueDate]
  return { status, priority, dueDate, notes, unmapped: fields.filter((field) => !mapped.includes(field)) }
}
