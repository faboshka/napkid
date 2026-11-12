import type { z } from "zod"

/** One request/response operation: its channel and the schemas the main process validates against. */
export interface IpcCall<Request, Response> {
  readonly channel: string
  readonly request: z.ZodType<Request>
  readonly response: z.ZodType<Response>
}
