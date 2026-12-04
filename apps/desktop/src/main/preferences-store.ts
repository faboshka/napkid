import { randomUUID } from "node:crypto"
import { mkdir, readdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { PanelWidthSchema, type Preferences, ThemePreferenceSchema, UpdatesOrderSchema } from "@napkid/contracts"
import { createNodeFileSystem, type FileSystem, writeFileDurable } from "@napkid/core"
import { z } from "zod"

const FILE_NAME = "preferences.json"
const FORMAT = 1

export const DEFAULT_PREFERENCES: Preferences = { theme: "system", panelWidth: null, updatesOrder: "oldest-first" }

/**
 * Where the window was and how large, when it was last closed (spec 12.13). The position and the size
 * are those of the window while it is not maximized. The main process alone reads and writes this.
 */
export interface WindowState {
  readonly width: number
  readonly height: number
  /** `null` when the system chose the place. */
  readonly x: number | null
  readonly y: number | null
  readonly maximized: boolean
}

const Pixels = z.number().int().min(-100_000).max(100_000)
const WindowStateSchema = z.object({
  width: Pixels.min(1),
  height: Pixels.min(1),
  x: Pixels.nullable(),
  y: Pixels.nullable(),
  maximized: z.boolean(),
})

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
  panelWidth: PanelWidthSchema.nullable().catch(null),
  // A file from before this preference existed has none: it gets the default, as a damaged value does.
  updatesOrder: UpdatesOrderSchema.catch(DEFAULT_PREFERENCES.updatesOrder),
  window: WindowStateSchema.nullable().catch(null),
  recent: z.array(RecentEntrySchema).catch([]),
})

interface Stored {
  readonly preferences: Preferences
  readonly window: WindowState | null
  readonly recent: readonly RecentEntry[]
}

const DEFAULTS: Stored = { preferences: DEFAULT_PREFERENCES, window: null, recent: [] }

export interface PreferencesStore {
  /** The preferences as last loaded or durably written. */
  current(): Preferences
  /** The recently opened workspaces, newest first. */
  recent(): readonly RecentEntry[]
  /** Where the window was when it was last closed, or `null` when that is not known. */
  windowState(): WindowState | null
  /** Resolves only after the new preferences are durably on disk. */
  write(next: Preferences): Promise<void>
  writeRecent(next: readonly RecentEntry[]): Promise<void>
  writeWindowState(next: WindowState): Promise<void>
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
  const { recent, window, ...preferences } = parsed.data
  return { preferences, window, recent: recent.slice(0, MAX_RECENT_WORKSPACES) }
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
  // What was never set is left out, so the file says only what somebody chose.
  const { panelWidth, updatesOrder, ...chosen } = stored.preferences
  const content = {
    format: FORMAT,
    ...chosen,
    ...(panelWidth === null ? {} : { panelWidth }),
    ...(updatesOrder === DEFAULT_PREFERENCES.updatesOrder ? {} : { updatesOrder }),
    ...(stored.window === null ? {} : { window: stored.window }),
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
    windowState: () => current.window,
    write: (preferences) => write((stored) => ({ ...stored, preferences })),
    writeWindowState: (window) => write((stored) => ({ ...stored, window })),
    writeRecent: (recent) => write((stored) => ({ ...stored, recent: recent.slice(0, MAX_RECENT_WORKSPACES) })),
  }
}
