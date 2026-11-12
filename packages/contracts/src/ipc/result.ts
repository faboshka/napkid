import { z } from "zod"
import { type ErrorCode, ErrorCodeSchema } from "../errors"

export const IpcErrorSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: z.string(),
  details: z.unknown().exactOptional(),
})
export type IpcError = z.infer<typeof IpcErrorSchema>

// Handlers return this envelope instead of throwing: an error thrown across IPC loses its structure (spec 13.1).
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError }

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data }
}

export function err(code: ErrorCode, message: string, details?: unknown): IpcResult<never> {
  return { ok: false, error: details === undefined ? { code, message } : { code, message, details } }
}
