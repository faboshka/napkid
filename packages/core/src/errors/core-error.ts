import type { ErrorCode } from "@napkid/contracts"

/**
 * A failure the core reports on purpose. The code is stable (spec 13.4) and the message is safe to show:
 * it names workspace-relative paths only.
 */
export class CoreError extends Error {
  override readonly name = "CoreError"
  readonly code: ErrorCode
  readonly details: unknown

  constructor(code: ErrorCode, message: string, options: { details?: unknown; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.code = code
    this.details = options.details
  }
}
