import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Preferences, ThemePreference } from "@napkid/contracts"
import { createNodeFileSystem } from "@napkid/core"
import { createFaultFileSystem } from "@napkid/core/testing"
import { DEFAULT_PREFERENCES, openPreferencesStore } from "./preferences-store"

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "napkid-preferences-"))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

const filePath = () => join(directory, "preferences.json")

/** The preferences of somebody who chose a theme, and perhaps a width for the side panel. */
const chosen = (theme: ThemePreference, panelWidth: number | null = null): Preferences => ({
  ...DEFAULT_PREFERENCES,
  theme,
  panelWidth,
})

describe("preferences store", () => {
  it("starts with the defaults when there is no file, and does not create one by reading", async () => {
    const store = await openPreferencesStore(directory)
    expect(store.current()).toEqual(DEFAULT_PREFERENCES)
    expect(store.current().theme).toBe("system")
    expect(await readdir(directory)).toEqual([])
  })

  it("keeps a written preference across a reopen", async () => {
    const first = await openPreferencesStore(directory)
    await first.write(chosen("dark"))
    expect(first.current()).toEqual(chosen("dark"))

    const second = await openPreferencesStore(directory)
    expect(second.current()).toEqual(chosen("dark"))
  })

  it("writes a readable, versioned file and leaves no temporary file behind", async () => {
    const store = await openPreferencesStore(directory)
    await store.write(chosen("light"))
    expect(JSON.parse(await readFile(filePath(), "utf8"))).toEqual({ format: 1, theme: "light" })
    expect(await readFile(filePath(), "utf8")).toMatch(/\}\n$/)
    expect(await readdir(directory)).toEqual(["preferences.json"])
  })

  it("creates the directory when it does not exist yet", async () => {
    const nested = join(directory, "not", "yet", "there")
    const store = await openPreferencesStore(nested)
    await store.write(chosen("dark"))
    expect((await openPreferencesStore(nested)).current()).toEqual(chosen("dark"))
  })

  it("falls back to the defaults for a file that is not valid, without touching it", async () => {
    for (const content of ["", "{ not json", "null", "[]", '"dark"', '{"theme":"purple"}', '{"theme":42}']) {
      await writeFile(filePath(), content)
      const store = await openPreferencesStore(directory)
      expect(store.current()).toEqual(DEFAULT_PREFERENCES)
      expect(await readFile(filePath(), "utf8")).toBe(content)
    }
  })

  it("reads a valid value even when the file has keys it does not know", async () => {
    await writeFile(filePath(), JSON.stringify({ format: 1, theme: "dark", somethingNewer: true }))
    expect((await openPreferencesStore(directory)).current()).toEqual(chosen("dark"))
  })

  it("applies concurrent writes in order, so the last one wins", async () => {
    const store = await openPreferencesStore(directory)
    await Promise.all([store.write(chosen("light")), store.write(chosen("dark")), store.write(chosen("system"))])
    expect(store.current()).toEqual(chosen("system"))
    expect((await openPreferencesStore(directory)).current()).toEqual(chosen("system"))
  })

  it("INV-4: reports a failed write, keeps the previous value, and accepts later writes", async () => {
    // Another program holds the file for longer than the retries last, once.
    const files = createFaultFileSystem(createNodeFileSystem(directory), {
      failures: [{ operation: "rename", path: "preferences.json", reason: "busy", times: 1 }],
    })
    const store = await openPreferencesStore(directory, files)
    await store.write(chosen("dark")).catch(() => undefined)
    await store.write(chosen("dark"))

    const blocked = createFaultFileSystem(createNodeFileSystem(directory), {
      failures: [{ operation: "rename", path: "preferences.json", reason: "busy", times: 1 }],
    })
    const second = await openPreferencesStore(directory, blocked)
    await expect(second.write(chosen("light"))).rejects.toMatchObject({ reason: "busy" })
    expect(second.current()).toEqual(chosen("dark"))
    expect((await openPreferencesStore(directory)).current()).toEqual(chosen("dark"))
    expect(await readdir(directory)).toEqual(["preferences.json"])

    await second.write(chosen("light"))
    expect(second.current()).toEqual(chosen("light"))
    expect((await openPreferencesStore(directory)).current()).toEqual(chosen("light"))
  })

  it("keeps the recent workspaces next to the theme, newest first, at most ten, and only in the main process", async () => {
    const store = await openPreferencesStore(directory)
    expect(store.recent()).toEqual([])
    const entries = Array.from({ length: 12 }, (_, index) => ({
      path: join(directory, `board-${index}`),
      name: `Board ${index}`,
      lastOpenedAt: "2026-11-12T09:00:00Z",
    }))
    await store.writeRecent(entries)
    await store.write(chosen("dark"))
    expect(store.recent()).toHaveLength(10)

    const reopened = await openPreferencesStore(directory)
    expect(reopened.current()).toEqual(chosen("dark"))
    expect(reopened.recent().map((entry) => entry.name)).toEqual(entries.slice(0, 10).map((entry) => entry.name))
    await reopened.writeRecent([])
    expect(JSON.parse(await readFile(filePath(), "utf8"))).toEqual({ format: 1, theme: "dark" })
  })

  it("drops a damaged recent list without losing the theme", async () => {
    await writeFile(filePath(), JSON.stringify({ format: 1, theme: "dark", recent: [{ path: 5 }, "x"] }))
    const store = await openPreferencesStore(directory)
    expect(store.current()).toEqual(chosen("dark"))
    expect(store.recent()).toEqual([])
  })

  it("keeps the width of the side panel and the place of the window across a reopen (spec 12.13)", async () => {
    const first = await openPreferencesStore(directory)
    expect(first.windowState()).toBeNull()
    const window = { width: 1400, height: 900, x: 60, y: 40, maximized: false }
    await first.write(chosen("dark", 640))
    await first.writeWindowState(window)
    expect(first.windowState()).toEqual(window)
    expect(JSON.parse(await readFile(filePath(), "utf8"))).toEqual({
      format: 1,
      theme: "dark",
      panelWidth: 640,
      window,
    })

    const second = await openPreferencesStore(directory)
    expect(second.current()).toEqual(chosen("dark", 640))
    expect(second.windowState()).toEqual(window)

    // One of them changes, and the others stay.
    await second.writeWindowState({ ...window, x: null, y: null, maximized: true })
    await second.write(chosen("light", 640))
    const third = await openPreferencesStore(directory)
    expect(third.current()).toEqual(chosen("light", 640))
    expect(third.windowState()).toEqual({ width: 1400, height: 900, x: null, y: null, maximized: true })
  })

  it("drops a width or a window that makes no sense, each by itself, and keeps the rest", async () => {
    const window = { width: 1400, height: 900, x: 60, y: 40, maximized: false }
    const recent = [{ path: join(directory, "board"), name: "Board", lastOpenedAt: "2026-11-12T09:00:00Z" }]
    const stored = (content: Record<string, unknown>) =>
      writeFile(filePath(), JSON.stringify({ format: 1, theme: "dark", panelWidth: 640, window, recent, ...content }))

    for (const panelWidth of [12, 640.5, "640", 99_999, {}]) {
      await stored({ panelWidth })
      const store = await openPreferencesStore(directory)
      expect(store.current(), JSON.stringify(panelWidth)).toEqual(chosen("dark"))
      expect(store.windowState()).toEqual(window)
      expect(store.recent()).toHaveLength(1)
    }
    for (const broken of [
      { ...window, width: 0 },
      { ...window, height: -5 },
      { ...window, x: 1e9 },
      { ...window, y: "40" },
      { ...window, maximized: "yes" },
      { width: 1400 },
      "1400x900",
    ]) {
      await stored({ window: broken })
      const store = await openPreferencesStore(directory)
      expect(store.windowState(), JSON.stringify(broken)).toBeNull()
      expect(store.current()).toEqual(chosen("dark", 640))
      expect(store.recent()).toHaveLength(1)
    }
  })

  it("keeps the order of updates across a reopen, and writes it only when it is not the default (spec 12.13)", async () => {
    const first = await openPreferencesStore(directory)
    expect(first.current().updatesOrder).toBe("oldest-first")
    await first.write({ ...chosen("dark", 640), updatesOrder: "newest-first" })
    expect(JSON.parse(await readFile(filePath(), "utf8"))).toEqual({
      format: 1,
      theme: "dark",
      panelWidth: 640,
      updatesOrder: "newest-first",
    })

    const second = await openPreferencesStore(directory)
    expect(second.current()).toEqual({ theme: "dark", panelWidth: 640, updatesOrder: "newest-first" })

    await second.write({ ...second.current(), updatesOrder: "oldest-first" })
    expect(JSON.parse(await readFile(filePath(), "utf8"))).toEqual({ format: 1, theme: "dark", panelWidth: 640 })
    expect((await openPreferencesStore(directory)).current()).toEqual(chosen("dark", 640))
  })

  it("gives the default order to a file from before it and to a value that makes no sense, and keeps the rest", async () => {
    for (const content of [{}, { updatesOrder: "newest" }, { updatesOrder: 1 }, { updatesOrder: null }]) {
      await writeFile(filePath(), JSON.stringify({ format: 1, theme: "dark", panelWidth: 640, ...content }))
      const store = await openPreferencesStore(directory)
      expect(store.current(), JSON.stringify(content)).toEqual(chosen("dark", 640))
    }
  })

  it("removes a staged file that a crash left behind, with the next write", async () => {
    await writeFile(join(directory, "preferences.json.0000.tmp"), "half")
    await writeFile(join(directory, "unrelated.tmp"), "not ours")
    const store = await openPreferencesStore(directory)
    await store.write(chosen("dark"))
    expect((await readdir(directory)).sort()).toEqual(["preferences.json", "unrelated.tmp"])
  })
})
