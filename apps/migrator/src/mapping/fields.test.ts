import { describe, expect, it } from "vitest"
import type { ExtractedField } from "../github/types.ts"
import { failureOf } from "../test-support/failures.ts"
import { resolveFields } from "./fields.ts"
import { NO_MAPPING } from "./mapping-file.ts"

const select = (name: string, id = `F_${name}`): ExtractedField => ({
  id,
  name,
  dataType: "SINGLE_SELECT",
  options: [{ id: `${id}_1`, name: "One", color: "GRAY" }],
})
const date = (name: string): ExtractedField => ({ id: `F_${name}`, name, dataType: "DATE", options: null })
const other = (name: string, dataType = "TEXT"): ExtractedField => ({ id: `F_${name}`, name, dataType, options: null })

const names = (fields: readonly (ExtractedField | null)[]) => fields.map((field) => field?.name ?? null)

describe("the discovery of the fields (spec 10.2)", () => {
  it("finds the usual fields by name and type, and lists the rest as not mapped", () => {
    const fields = [other("Title", "TITLE"), select("Status"), select("Priority"), date("Target date"), select("Size")]
    const found = resolveFields(fields, NO_MAPPING)
    expect(names([found.status, found.priority, found.dueDate])).toEqual(["Status", "Priority", "Target date"])
    expect(names(found.unmapped)).toEqual(["Title", "Size"])
    expect(found.notes).toEqual([])
  })

  it("compares names without regard to case and to what stands around the words", () => {
    const found = resolveFields([select("STATUS"), select(" priority "), date("Due_Date")], NO_MAPPING)
    expect(names([found.status, found.priority, found.dueDate])).toEqual(["STATUS", " priority ", "Due_Date"])
  })

  it("never maps a field of another type because of its name", () => {
    const fields = [other("Status"), other("Priority", "NUMBER"), other("Due date"), select("Target date")]
    const found = resolveFields(fields, NO_MAPPING)
    expect(names([found.status, found.priority, found.dueDate])).toEqual([null, null, null])
    expect(found.unmapped).toHaveLength(4)
  })

  it("takes the field with the usual name, also when others have the word in theirs", () => {
    const fields = [
      select("PRR Status"),
      select("Status"),
      select("Doc Status"),
      select("Priority"),
      select("Old priority"),
    ]
    const found = resolveFields(fields, NO_MAPPING)
    expect(names([found.status, found.priority])).toEqual(["Status", "Priority"])
  })

  it("takes the one field that has the word in its name, when none has the usual name", () => {
    const found = resolveFields([select("Workflow status"), select("Task priority"), select("Statuses")], NO_MAPPING)
    expect(names([found.status, found.priority])).toEqual(["Workflow status", "Task priority"])
  })

  it("takes a date field for the due date by one of its two usual names only", () => {
    for (const name of ["Final due date", "Due", "Deadline", "Target", "Start date"]) {
      const found = resolveFields([date(name)], NO_MAPPING)
      expect(found.dueDate, name).toBeNull()
      expect(found.notes, name).toEqual([])
    }
    expect(resolveFields([date("Start date"), date("target-date")], NO_MAPPING).dueDate?.name).toBe("target-date")
  })

  it("MIG-E: stops at several plausible status fields, names them, and asks for a mapping file", () => {
    const failure = failureOf(() =>
      resolveFields([select("Dev status"), select("QA status"), select("Size")], NO_MAPPING),
    )
    expect(failure.code).toBe("MAPPING_NEEDED")
    expect(failure.message).toBe(
      'Several fields of the project could be its status: "Dev status", "QA status". Name the one that is meant in a mapping file, as fields.status.',
    )
  })

  it("leaves an optional field unmapped, with a note, when several could be it (spec 10.3)", () => {
    const fields = [
      select("Status"),
      select("Bug priority"),
      select("Feature priority"),
      date("Due date"),
      date("Target date"),
    ]
    const found = resolveFields(fields, NO_MAPPING)
    expect(names([found.status, found.priority, found.dueDate])).toEqual(["Status", null, null])
    expect(found.notes).toEqual([
      'Several fields could be the priority: "Bug priority", "Feature priority". None was mapped. Name the one that is meant in a mapping file, as fields.priority.',
      'Several fields could be the due date: "Due date", "Target date". None was mapped. Name the one that is meant in a mapping file, as fields.due_date.',
    ])
  })

  it("has no status field to give when the project has none (spec 12.5)", () => {
    expect(resolveFields([select("Size"), date("Start")], NO_MAPPING)).toMatchObject({ status: null, notes: [] })
  })
})

describe("the fields a mapping file names (spec 11.3)", () => {
  const fields = [
    select("Status"),
    select("Stage"),
    select("Priority"),
    select("Severity"),
    date("Due date"),
    date("Ship date"),
  ]

  it("win over discovery, and settle what is ambiguous", () => {
    const mapping = { ...NO_MAPPING, fields: { status: "Stage", priority: "Severity", dueDate: "Ship date" } }
    const found = resolveFields(fields, mapping)
    expect(names([found.status, found.priority, found.dueDate])).toEqual(["Stage", "Severity", "Ship date"])
    expect(names(found.unmapped)).toEqual(["Status", "Priority", "Due date"])

    const two = [select("Dev status"), select("QA status")]
    expect(resolveFields(two, { ...NO_MAPPING, fields: { status: "QA status" } }).status?.name).toBe("QA status")
  })

  it("are found without regard to case when the name as written is not there", () => {
    expect(resolveFields(fields, { ...NO_MAPPING, fields: { status: "stage" } }).status?.name).toBe("Stage")
    const twice = [select("Stage", "F_1"), select("STAGE", "F_2")]
    expect(resolveFields(twice, { ...NO_MAPPING, fields: { status: "STAGE" } }).status?.id).toBe("F_2")
  })

  it("must exist, once, and be of a type that fits (spec 10.3)", () => {
    const cases: [object, string][] = [
      [
        { status: "Phase" },
        'The mapping file names "Phase" as the status field (fields.status), and the project has no field of that name.',
      ],
      [
        { priority: "Due date" },
        'The mapping file names "Due date" as the priority field (fields.priority), and that is not a single-select field.',
      ],
      [
        { dueDate: "Status" },
        'The mapping file names "Status" as the due date field (fields.due_date), and that is not a date field.',
      ],
      [
        { status: "Stage", priority: "Stage" },
        'The mapping file names "Stage" as the status field and as the priority field. One field cannot be both.',
      ],
    ]
    for (const [named, message] of cases) {
      const failure = failureOf(() => resolveFields(fields, { ...NO_MAPPING, fields: named }))
      expect(failure.code).toBe("MAPPING_INVALID")
      expect(failure.message).toBe(message)
    }
    const twice = [select("Stage", "F_1"), select("STAGE", "F_2")]
    expect(failureOf(() => resolveFields(twice, { ...NO_MAPPING, fields: { status: "stage" } })).message).toContain(
      "several fields have that name",
    )
  })

  it("does not take the status field for the priority too, when only the status is named", () => {
    const found = resolveFields([select("Priority")], { ...NO_MAPPING, fields: { status: "Priority" } })
    expect(names([found.status, found.priority])).toEqual(["Priority", null])
  })
})
