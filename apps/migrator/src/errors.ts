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
  /** What was typed on the command line cannot be used (spec 6.3). */
  | "ARGUMENTS_INVALID"
  /** The mapping file is not one, or says something the project does not have (spec 11.2). */
  | "MAPPING_INVALID"
  /** Something essential that discovery cannot settle: the answer belongs into a mapping file (spec 6.7, 10.3). */
  | "MAPPING_NEEDED"
  /** Something is at the path of the new workspace, or its parent is not a folder to write in (spec 6.5). */
  | "OUTPUT_UNUSABLE"
  /** The workspace could not be written (spec 22.3). */
  | "WRITE_FAILED"
  /** The workspace was written and does not open as it should (spec 23). */
  | "WORKSPACE_INVALID"
  /** The user ended the run (spec 22.4). */
  | "CANCELLED"

export class MigratorError extends Error {
  readonly code: MigratorErrorCode

  constructor(code: MigratorErrorCode, message: string) {
    super(message)
    this.name = "MigratorError"
    this.code = code
  }
}
