import { err, type IpcCall, type IpcResult } from "@napkid/contracts"

export interface IpcHandlerOptions<Request, Response> {
  readonly call: IpcCall<Request, Response>
  readonly handle: (request: Request) => IpcResult<Response> | Promise<IpcResult<Response>>
  /** Receives what must not reach the renderer: thrown errors and responses that break the contract. */
  readonly reportInternalError: (channel: string, error: unknown) => void
}

export type IpcHandler<Response> = (senderIsTrusted: boolean, args: readonly unknown[]) => Promise<IpcResult<Response>>

const INTERNAL_ERROR_MESSAGE = "Something went wrong inside the application."

/**
 * Wraps an operation so that it can be exposed over IPC (spec 13.1): the sender is checked, the request is
 * validated, and every outcome, including a thrown error, comes back as a result envelope.
 */
export function createIpcHandler<Request, Response>(
  options: IpcHandlerOptions<Request, Response>,
): IpcHandler<Response> {
  const { call, handle, reportInternalError } = options
  return async (senderIsTrusted, args) => {
    if (!senderIsTrusted) {
      return err("PERMISSION_DENIED", "The request did not come from the application window.")
    }
    if (args.length > 1) {
      return err("VALIDATION_ERROR", "The request has more than one argument.")
    }
    const request = call.request.safeParse(args[0])
    if (!request.success) {
      const issues = request.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
      return err("VALIDATION_ERROR", "The request is not valid.", issues)
    }
    try {
      const result = await handle(request.data)
      if (!result.ok) {
        return result
      }
      // The response is checked too, so a handler cannot hand the renderer anything the contract does not name.
      const response = call.response.safeParse(result.data)
      if (!response.success) {
        reportInternalError(call.channel, response.error)
        return err("INTERNAL_ERROR", INTERNAL_ERROR_MESSAGE)
      }
      return { ok: true, data: response.data }
    } catch (error) {
      reportInternalError(call.channel, error)
      return err("INTERNAL_ERROR", INTERNAL_ERROR_MESSAGE)
    }
  }
}

export interface IpcSender {
  readonly isMainWindow: boolean
  readonly isTopFrame: boolean
  readonly frameUrl: string
}

/** A request is trusted only when it comes from the top frame of the main window, showing the app's own content. */
export function isTrustedSender(sender: IpcSender | null, isAppContentUrl: (url: string) => boolean): boolean {
  return sender?.isMainWindow === true && sender.isTopFrame && isAppContentUrl(sender.frameUrl)
}
