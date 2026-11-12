import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { DEFAULT_PREFERENCES, openPreferencesStore } from "./preferences-store"

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "napkid-preferences-"))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

const filePath = () => join(directory, "preferences.json")

describe("preferences store", () => {
  it("starts with the defaults when there is no file, and does not create one by reading", async () => {
    const store = await openPreferencesStore(directory)
    expect(store.current()).toEqual(DEFAULT_PREFERENCES)
    expect(store.current().theme).toBe("system")
    expect(await readdir(directory)).toEqual([])
  })

  it("keeps a written preference across a reopen", async () => {
    const first = await openPreferencesStore(directory)
    await first.write({ theme: "dark" })
    expect(first.current()).toEqual({ theme: "dark" })

    const second = await openPreferencesStore(directory)
    expect(second.current()).toEqual({ theme: "dark" })
  })

  it("writes a readable, versioned file and leaves no temporary file behind", async () => {
    const store = await openPreferencesStore(directory)
    await store.write({ theme: "light" })
    expect(JSON.parse(await readFile(filePath(), "utf8"))).toEqual({ format: 1, theme: "light" })
    expect(await readFile(filePath(), "utf8")).toMatch(/\}\n$/)
    expect(await readdir(directory)).toEqual(["preferences.json"])
  })

  it("creates the directory when it does not exist yet", async () => {
    const nested = join(directory, "not", "yet", "there")
    const store = await openPreferencesStore(nested)
    await store.write({ theme: "dark" })
    expect((await openPreferencesStore(nested)).current()).toEqual({ theme: "dark" })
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
    expect((await openPreferencesStore(directory)).current()).toEqual({ theme: "dark" })
  })

  it("applies concurrent writes in order, so the last one wins", async () => {
    const store = await openPreferencesStore(directory)
    await Promise.all([
      store.write({ theme: "light" }),
      store.write({ theme: "dark" }),
      store.write({ theme: "system" }),
    ])
    expect(store.current()).toEqual({ theme: "system" })
    expect((await openPreferencesStore(directory)).current()).toEqual({ theme: "system" })
  })

  it("INV-4: reports a failed write, keeps the previous value, and accepts later writes", async () => {
    const store = await openPreferencesStore(directory)
    await store.write({ theme: "dark" })

    // A directory where the temporary file should go makes the write fail on every operating system.
    await mkdir(`${filePath()}.tmp`)
    await expect(store.write({ theme: "light" })).rejects.toThrow()
    expect(store.current()).toEqual({ theme: "dark" })
    expect((await openPreferencesStore(directory)).current()).toEqual({ theme: "dark" })

    await rm(`${filePath()}.tmp`, { recursive: true })
    await store.write({ theme: "light" })
    expect(store.current()).toEqual({ theme: "light" })
  })
})
