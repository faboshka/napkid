import { parseDocument } from "yaml"
import { z } from "zod"
import { MigratorError } from "../errors.ts"

// The optional file that says what discovery cannot know (migrator spec 11). It belongs to the
// migrator: it is not `config.yaml`, and nothing of it is copied into the workspace.

const Name = z.string().refine((value) => value.trim() !== "", { message: "A name is needed here." })

/** A list of names in which none comes twice. */
const Names = z.array(Name).refine((names) => new Set(names).size === names.length, {
  message: "A name is listed more than once.",
})

const MappingSchema = z.strictObject({
  fields: z
    .strictObject({
      status: Name.optional(),
      priority: Name.optional(),
      due_date: Name.optional(),
    })
    .optional(),
  statuses: z.strictObject({ default: Name.optional(), completed: Names.optional() }).optional(),
  priorities: z.strictObject({ order: Names.optional() }).optional(),
})

/** What a mapping file says. A key that is left out is discovered (spec 11.3). */
export interface Mapping {
  readonly fields: { readonly status?: string; readonly priority?: string; readonly dueDate?: string }
  readonly statuses: { readonly default?: string; readonly completed?: readonly string[] }
  /** From the lowest to the highest, as napkid lists them. */
  readonly priorities: { readonly order?: readonly string[] }
}

/** No mapping file: everything is discovered. */
export const NO_MAPPING: Mapping = { fields: {}, statuses: {}, priorities: {} }

function invalid(message: string): MigratorError {
  return new MigratorError("MAPPING_INVALID", `The mapping file is not valid. ${message}`)
}

/** Reads the text of a mapping file. An unknown key, a wrong type, and a repeated name are refused (spec 11.2). */
export function parseMapping(text: string): Mapping {
  const document = parseDocument(text, { version: "1.2", uniqueKeys: true, merge: false })
  const [error] = document.errors
  if (error !== undefined) {
    const line = error.linePos?.[0].line
    const reason = (error.message.split("\n")[0] ?? "").replace(/ at line \d+, column \d+:?$/, "").replace(/\.$/, "")
    throw invalid(`It is not valid YAML${line === undefined ? "" : ` on line ${line}`}: ${reason}.`)
  }
  let value: unknown
  try {
    value = document.toJS()
  } catch {
    throw invalid("It is not valid YAML: an alias refers to a missing anchor.")
  }
  // An empty file says nothing, which is allowed: everything is discovered then.
  const parsed = MappingSchema.safeParse(value ?? {})
  if (!parsed.success) {
    const [issue] = parsed.error.issues
    const where = issue === undefined || issue.path.length === 0 ? "" : `${issue.path.join(".")}: `
    const unknown = issue?.code === "unrecognized_keys" ? `Unknown: ${issue.keys.join(", ")}. ` : ""
    throw invalid(`${where}${unknown}${issue?.message ?? ""}`.trim())
  }
  const { fields, statuses, priorities } = parsed.data
  const name = (given: string | undefined) => given?.trim()
  const names = (given: readonly string[] | undefined) => given?.map((one) => one.trim())
  const status = name(fields?.status)
  const priority = name(fields?.priority)
  const dueDate = name(fields?.due_date)
  const standard = name(statuses?.default)
  const completed = names(statuses?.completed)
  const order = names(priorities?.order)
  return {
    fields: {
      ...(status === undefined ? {} : { status }),
      ...(priority === undefined ? {} : { priority }),
      ...(dueDate === undefined ? {} : { dueDate }),
    },
    statuses: {
      ...(standard === undefined ? {} : { default: standard }),
      ...(completed === undefined ? {} : { completed }),
    },
    priorities: order === undefined ? {} : { order },
  }
}
