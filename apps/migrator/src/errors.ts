/** Why the migrator stopped. Stable, so that the command line can turn a code into an exit code and a message. */
export type MigratorErrorCode =
  /** The address given for the project is not one of the supported forms (spec 6.4). */
  | "PROJECT_URL_INVALID"
  | "GH_NOT_FOUND"
  /** A `.cmd` or `.bat` file, which cannot be started without a shell (spec 7.1). */
  | "GH_UNSUPPORTED_EXECUTABLE"
  /** The executable was there and did not run to its end. */
  | "GH_FAILED"
  | "GH_TIMEOUT"
  | "GH_CANCELLED"
  | "GH_OUTPUT_TOO_LARGE"
  | "GH_NOT_AUTHENTICATED"
  | "GH_INSUFFICIENT_SCOPES"
  | "GH_FORBIDDEN"
  | "PROJECT_NOT_FOUND"
  | "API_RATE_LIMITED"
  /** A failure that is expected to pass: the network, or a server error. */
  | "API_TRANSIENT"
  | "API_ERROR"
  /** An answer that is not what the queries of the migrator ask for. */
  | "API_UNEXPECTED_RESPONSE"
  /** Something required could not be read completely (spec 8.4, 8.6, 24.3). */
  | "EXTRACTION_INCOMPLETE"

export class MigratorError extends Error {
  readonly code: MigratorErrorCode

  constructor(code: MigratorErrorCode, message: string) {
    super(message)
    this.name = "MigratorError"
    this.code = code
  }
}
