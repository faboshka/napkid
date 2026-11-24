import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs"
import { join } from "node:path"

export const LOG_FILE_NAME = "napkid.log"
export const OLD_LOG_FILE_NAME = "napkid.1.log"
/** A log file that has reached this size is put aside, and the one put aside before it goes. */
export const LOG_MAX_BYTES = 1024 * 1024
/** One entry is cut after this many characters, so that a single one cannot fill a file. */
export const LOG_MAX_ENTRY_LENGTH = 16 * 1024

export type LogLevel = "info" | "warn" | "error"

export interface LogFile {
  /** Where the log files are, for the Help menu. */
  readonly directory: string
  write(level: LogLevel, message: string): void
}

export interface LogFileOptions {
  readonly directory: string
  readonly now?: () => Date
  readonly maxBytes?: number
  /** Told when the log cannot be written, once for each stretch of trouble. */
  readonly onFailure?: (error: unknown) => void
}

/**
 * The log of the main process (spec 12.13): local, never uploaded, and limited in size. There are at
 * most two files, the current one and the one before it.
 *
 * An entry is written before `write` returns. Entries are rare, and the last ones before a crash are
 * the ones that matter, so nothing is held back to be written later.
 */
export function createLogFile(options: LogFileOptions): LogFile {
  const { directory } = options
  const now = options.now ?? (() => new Date())
  const maxBytes = options.maxBytes ?? LOG_MAX_BYTES
  const current = join(directory, LOG_FILE_NAME)
  /** The size of the current file, or `null` while it has to be looked at first. */
  let size: number | null = null
  let failing = false

  return {
    directory,
    write(level, message) {
      const cut = message.length > LOG_MAX_ENTRY_LENGTH ? `${message.slice(0, LOG_MAX_ENTRY_LENGTH)} [cut]` : message
      // An entry starts a line with its time. The further lines of a message are set in below it.
      const entry = `${now().toISOString()} ${level.toUpperCase().padEnd(5)} ${cut.replaceAll(/\r?\n/g, "\n    ")}\n`
      const bytes = Buffer.byteLength(entry)
      try {
        if (size === null) {
          mkdirSync(directory, { recursive: true })
          size = statSync(current, { throwIfNoEntry: false })?.size ?? 0
        }
        if (size > 0 && size + bytes > maxBytes) {
          renameSync(current, join(directory, OLD_LOG_FILE_NAME))
          size = 0
        }
        appendFileSync(current, entry)
        size += bytes
        failing = false
      } catch (error) {
        // A log that cannot be written must not stop the app. The next entry looks at the folder anew.
        size = null
        if (!failing) {
          failing = true
          options.onFailure?.(error)
        }
      }
    },
  }
}
