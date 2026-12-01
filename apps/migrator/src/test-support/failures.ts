import { MigratorError } from "../errors.ts"

/** The error a call ends with. Anything else, and no error at all, fails the test. */
export function failureOf(run: () => unknown): MigratorError {
  try {
    run()
  } catch (error) {
    if (error instanceof MigratorError) {
      return error
    }
    throw error
  }
  throw new Error("Expected a MigratorError, and nothing was thrown.")
}

/** The error a promise is rejected with. Anything else, and a promise that is kept, fails the test. */
export async function rejectionOf(promise: Promise<unknown>): Promise<MigratorError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof MigratorError) {
      return error
    }
    throw error
  }
  throw new Error("Expected a MigratorError, and the promise was kept.")
}
