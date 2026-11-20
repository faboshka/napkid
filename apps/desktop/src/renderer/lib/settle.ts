import { err, type IpcResult } from "@napkid/contracts"

/** A call that fails to reach the main process at all rejects instead of returning an envelope. */
export async function settle<T>(call: Promise<IpcResult<T>>): Promise<IpcResult<T>> {
  try {
    return await call
  } catch {
    return err("INTERNAL_ERROR", "The application did not answer.")
  }
}
