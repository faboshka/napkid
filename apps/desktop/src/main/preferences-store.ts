import { mkdir, open, readFile, rename } from "node:fs/promises"
import { join } from "node:path"
import { type Preferences, ThemePreferenceSchema } from "@napkid/contracts"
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

async function flushDirectory(directory: string): Promise<void> {
  // Windows cannot open a directory for flushing; the rename itself is the best it offers.
  if (process.platform === "win32") {
    return
  }
  const handle = await open(directory, "r")
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/** Writes through a temporary file and a rename, so the file is never left half-written. */
async function writeDurably(directory: string, preferences: Preferences): Promise<void> {
  await mkdir(directory, { recursive: true })
  const filePath = join(directory, FILE_NAME)
  const temporaryPath = `${filePath}.tmp`
  const handle = await open(temporaryPath, "w")
  try {
    await handle.writeFile(`${JSON.stringify({ format: FORMAT, ...preferences }, null, 2)}\n`, "utf8")
    await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(temporaryPath, filePath)
  await flushDirectory(directory)
}

/**
 * Opens the application preferences kept in the given directory (spec 12.13).
 * A missing or unreadable file yields the defaults; it is replaced by the next successful write.
 */
export async function openPreferencesStore(directory: string): Promise<PreferencesStore> {
  let current = await load(join(directory, FILE_NAME))
  let lastWrite: Promise<void> = Promise.resolve()

  return {
    current: () => current,
    write(next) {
      // Writes run one at a time; a failed write does not block the ones after it.
      const write = lastWrite.then(async () => {
        await writeDurably(directory, next)
        current = next
      })
      lastWrite = write.catch(() => undefined)
      return write
    },
  }
}
