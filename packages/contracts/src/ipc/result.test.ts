import { describe, expect, it } from "vitest"
import { err, IpcErrorSchema, ok } from "./result"

describe("result envelope", () => {
  it("wraps data in a success envelope", () => {
    expect(ok({ value: 1 })).toEqual({ ok: true, data: { value: 1 } })
  })

  it("wraps a code and a message in a failure envelope", () => {
    expect(err("ISSUE_NOT_FOUND", "Issue 42 does not exist.")).toEqual({
      ok: false,
      error: { code: "ISSUE_NOT_FOUND", message: "Issue 42 does not exist." },
    })
  })

  it("leaves the details key out when there are no details", () => {
    const result = err("INTERNAL_ERROR", "Something went wrong.")
    expect(result.ok === false && "details" in result.error).toBe(false)
  })

  it("carries details when given", () => {
    const result = err("VALIDATION_ERROR", "Invalid request.", { path: ["value"] })
    expect(result).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "Invalid request.", details: { path: ["value"] } },
    })
  })
})

describe("error schema", () => {
  it("accepts the errors the helpers produce", () => {
    const withDetails = err("VALIDATION_ERROR", "Invalid request.", ["a"])
    const withoutDetails = err("INTERNAL_ERROR", "Something went wrong.")
    expect(withDetails.ok === false && IpcErrorSchema.safeParse(withDetails.error).success).toBe(true)
    expect(withoutDetails.ok === false && IpcErrorSchema.safeParse(withoutDetails.error).success).toBe(true)
  })

  it("rejects an unknown code and an unknown key", () => {
    expect(IpcErrorSchema.safeParse({ code: "NOPE", message: "x" }).success).toBe(false)
    expect(IpcErrorSchema.safeParse({ code: "INTERNAL_ERROR", message: "x", stack: "at main" }).success).toBe(false)
  })
})
