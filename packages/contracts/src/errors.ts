import { z } from "zod"

// The codes are part of the IPC contract (spec 13.4): a code is never renamed or given a second meaning.
export const ERROR_CODES = [
  "VALIDATION_ERROR",
  "ISSUE_NOT_FOUND",
  "ISSUE_CONFLICT",
  "ISSUE_READ_ONLY",
  "INVALID_MARKDOWN",
  "INVALID_PATH",
  "CONFIG_INVALID",
  "CONFIG_CONFLICT",
  "WORKSPACE_NOT_FOUND",
  "WORKSPACE_LOCKED",
  "WORKSPACE_LOCK_LOST",
  "WORKSPACE_UNSUPPORTED_VERSION",
  "WORKSPACE_RECOVERY_REQUIRED",
  "OPERATION_PENDING",
  "PERMISSION_DENIED",
  "DISK_FULL",
  "FILE_BUSY",
  "TRANSACTION_FAILED",
  "INTERNAL_ERROR",
] as const

export const ErrorCodeSchema = z.enum(ERROR_CODES)
export type ErrorCode = z.infer<typeof ErrorCodeSchema>
