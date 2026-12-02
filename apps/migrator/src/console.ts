import type { Writable } from "node:stream"

/**
 * Writes lines to a stream of the process. When nobody reads them any more, because the program
 * they were piped into has ended, the writing fails. That must not end a migration in the middle
 * of its work, so the failure is taken here and the lines are lost.
 */
export function lineWriter(stream: Writable): (line: string) => void {
  stream.on("error", () => undefined)
  return (line) => {
    stream.write(`${line}\n`)
  }
}
