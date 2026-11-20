import { randomUUID } from "node:crypto"
import { mkdir, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { type Preferences, ThemePreferenceSchema } from "@napkid/contracts"
import { createNodeFileSystem, type FileSystem, writeFileDurable } from "@napkid/core"
import { z } from "zod"

const FILE_NAME = "preferences.json"
const FORMAT = 1

export const DEFAULT_PREFERENCES: Preferences = { theme: "system" }

// Each field falls back on its own, so one damaged value does not reset the others.
const StoredPreferencesSchema = z.object({
  theme: ThemePreferenceSchema.catch(DEFAULT_PREFERENCES.theme),
})

export interface PreferencesStore {
  /** The preferences as last loaded or durably written. */
  current(): Preferences
  /** Resolves only after the new preferences are durably on disk. */
  write(next: Preferences): Promise<void>
}

async function load(filePath: string): Promise<Preferences> {
  let text: string
  try {
    text = await readFile(filePath, "utf8")
  } catch {
    return DEFAULT_PREFERENCES
  }
  let stored: unknown
  try {
    stored = JSON.parse(text)
  } catch {
    return DEFAULT_PREFERENCES
  }
  const parsed = StoredPreferencesSchema.safeParse(stored)
  return parsed.success ? parsed.data : DEFAULT_PREFERENCES
}

const STAGED_FILE = /^preferences\.json\..+\.tmp$/

/**
 * Replaces the file through the core's durable write: staged beside the target, flushed, renamed over
 * it, with retries while another program holds the file (spec 10.3). It is never left half-written.
 */
async function writeDurably(directory: string, files: FileSystem, preferences: Preferences): Promise<void> {
  await mkdir(directory, { recursive: true })
  // A staged file that a crash left behind would otherwise stay forever.
  for (const name of await readdir(directory)) {
    if (STAGED_FILE.test(name)) {
      await rm(join(directory, name), { force: true })
    }
  }
  const data = new TextEncoder().encode(`${JSON.stringify({ format: FORMAT, ...preferences }, null, 2)}\n`)
  await writeFileDurable(files, FILE_NAME, data, {
    stagingDirectory: "",
    token: `${FILE_NAME}.${randomUUID()}`,
  })
}

/**
 * Opens the application preferences kept in the given directory (spec 12.13).
 * A missing or unreadable file yields the defaults; it is replaced by the next successful write.
 */
export async function openPreferencesStore(
  directory: string,
  files: FileSystem = createNodeFileSystem(directory),
): Promise<PreferencesStore> {
  let current = await load(join(directory, FILE_NAME))
  let lastWrite: Promise<void> = Promise.resolve()

  return {
    current: () => current,
    write(next) {
      // Writes run one at a time; a failed write does not block the ones after it.
      const write = lastWrite.then(async () => {
        await writeDurably(directory, files, next)
        current = next
      })
      lastWrite = write.catch(() => undefined)
      return write
    },
  }
}
