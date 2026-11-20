import { randomUUID } from "node:crypto"
import { mkdir, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { type Preferences, ThemePreferenceSchema } from "@napkid/contracts"
import { createNodeFileSystem, type FileSystem, writeFileDurable } from "@napkid/core"
import { z } from "zod"

const FILE_NAME = "preferences.json"
const FORMAT = 1

export const DEFAULT_PREFERENCES: Preferences = { theme: "system" }

/** A workspace that was opened on this computer (spec 5.9). The path never leaves the main process. */
export interface RecentEntry {
  readonly path: string
  readonly name: string
  readonly lastOpenedAt: string
}

export const MAX_RECENT_WORKSPACES = 10

const RecentEntrySchema = z.object({ path: z.string().min(1), name: z.string(), lastOpenedAt: z.string() })

// Each field falls back on its own, so one damaged value does not reset the others.
const StoredPreferencesSchema = z.object({
  theme: ThemePreferenceSchema.catch(DEFAULT_PREFERENCES.theme),
  recent: z.array(RecentEntrySchema).catch([]),
})

interface Stored {
  readonly preferences: Preferences
  readonly recent: readonly RecentEntry[]
}

const DEFAULTS: Stored = { preferences: DEFAULT_PREFERENCES, recent: [] }

export interface PreferencesStore {
  /** The preferences as last loaded or durably written. */
  current(): Preferences
  /** The recently opened workspaces, newest first. */
  recent(): readonly RecentEntry[]
  /** Resolves only after the new preferences are durably on disk. */
  write(next: Preferences): Promise<void>
  writeRecent(next: readonly RecentEntry[]): Promise<void>
}

async function load(filePath: string): Promise<Stored> {
  let text: string
  try {
    text = await readFile(filePath, "utf8")
  } catch {
    return DEFAULTS
  }
  let stored: unknown
  try {
    stored = JSON.parse(text)
  } catch {
    return DEFAULTS
  }
  const parsed = StoredPreferencesSchema.safeParse(stored)
  if (!parsed.success) {
    return DEFAULTS
  }
  const { recent, ...preferences } = parsed.data
  return { preferences, recent: recent.slice(0, MAX_RECENT_WORKSPACES) }
}

const STAGED_FILE = /^preferences\.json\..+\.tmp$/

/**
 * Replaces the file through the core's durable write: staged beside the target, flushed, renamed over
 * it, with retries while another program holds the file (spec 10.3). It is never left half-written.
 */
async function writeDurably(directory: string, files: FileSystem, stored: Stored): Promise<void> {
  await mkdir(directory, { recursive: true })
  // A staged file that a crash left behind would otherwise stay forever.
  for (const name of await readdir(directory)) {
    if (STAGED_FILE.test(name)) {
      await rm(join(directory, name), { force: true })
    }
  }
  const content = {
    format: FORMAT,
    ...stored.preferences,
    ...(stored.recent.length === 0 ? {} : { recent: stored.recent }),
  }
  const data = new TextEncoder().encode(`${JSON.stringify(content, null, 2)}\n`)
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

  // Writes run one at a time; a failed write does not block the ones after it.
  function write(change: (stored: Stored) => Stored): Promise<void> {
    const done = lastWrite.then(async () => {
      const next = change(current)
      await writeDurably(directory, files, next)
      current = next
    })
    lastWrite = done.catch(() => undefined)
    return done
  }

  return {
    current: () => current.preferences,
    recent: () => current.recent,
    write: (preferences) => write((stored) => ({ ...stored, preferences })),
    writeRecent: (recent) => write((stored) => ({ ...stored, recent: recent.slice(0, MAX_RECENT_WORKSPACES) })),
  }
}
