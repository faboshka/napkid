import { describe, expect, it } from "vitest"
import { ERROR_CODES, ErrorCodeSchema } from "./errors"

describe("error codes", () => {
  it("are exactly the stable codes of spec 13.4", () => {
    expect([...ERROR_CODES].sort()).toEqual(
      [
        "CONFIG_CONFLICT",
        "CONFIG_INVALID",
        "DISK_FULL",
        "FILE_BUSY",
        "INTERNAL_ERROR",
        "INVALID_MARKDOWN",
        "INVALID_PATH",
        "ISSUE_CONFLICT",
        "ISSUE_NOT_FOUND",
        "ISSUE_READ_ONLY",
        "OPERATION_PENDING",
        "PERMISSION_DENIED",
        "TRANSACTION_FAILED",
        "VALIDATION_ERROR",
        "WORKSPACE_LOCKED",
        "WORKSPACE_LOCK_LOST",
        "WORKSPACE_NOT_FOUND",
        "WORKSPACE_RECOVERY_REQUIRED",
        "WORKSPACE_UNSUPPORTED_VERSION",
      ].sort(),
    )
  })

  it("contain no duplicates", () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length)
  })

  it("reject a code that is not in the list", () => {
    expect(ErrorCodeSchema.safeParse("NOT_A_CODE").success).toBe(false)
    expect(ErrorCodeSchema.safeParse("validation_error").success).toBe(false)
  })
})
