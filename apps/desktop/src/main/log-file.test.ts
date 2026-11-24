import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createLogFile, LOG_FILE_NAME, LOG_MAX_ENTRY_LENGTH, OLD_LOG_FILE_NAME } from "./log-file"

let home: string

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "napkid-log-"))
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

const at = (time: string) => () => new Date(time)
const read = (directory: string, name = LOG_FILE_NAME) => readFile(join(directory, name), "utf8")

describe("the log file (spec 12.13)", () => {
  it("writes each entry as a line with its time and level, in a folder it makes itself", async () => {
    const directory = join(home, "logs")
    const log = createLogFile({ directory, now: at("2026-11-24T10:00:00.000Z") })
    expect(log.directory).toBe(directory)
    expect(await stat(directory).catch(() => null)).toBeNull()

    log.write("info", "napkid 1.0.0 started on win32 x64")
    log.write("warn", "The workspace lock could not be refreshed: In use by another program: .napkid/lock")
    log.write("error", "refresh: Error: boom\n    at somewhere (file.js:1:1)\r\n    at elsewhere")

    // Written when `write` returns: nothing is held back that a crash could take along.
    expect(await read(directory)).toBe(
      [
        "2026-11-24T10:00:00.000Z INFO  napkid 1.0.0 started on win32 x64",
        "2026-11-24T10:00:00.000Z WARN  The workspace lock could not be refreshed: In use by another program: .napkid/lock",
        "2026-11-24T10:00:00.000Z ERROR refresh: Error: boom",
        "        at somewhere (file.js:1:1)",
        "        at elsewhere",
        "",
      ].join("\n"),
    )
    expect(await readdir(directory)).toEqual([LOG_FILE_NAME])
  })

  it("goes on in the file of an earlier run", async () => {
    const directory = join(home, "logs")
    createLogFile({ directory, now: at("2026-11-23T08:00:00.000Z") }).write("info", "first run")
    createLogFile({ directory, now: at("2026-11-24T08:00:00.000Z") }).write("info", "second run")
    expect((await read(directory)).split("\n")).toEqual([
      "2026-11-23T08:00:00.000Z INFO  first run",
      "2026-11-24T08:00:00.000Z INFO  second run",
      "",
    ])
  })

  it("is limited in size: a full file is put aside, and the one put aside before it goes", async () => {
    const directory = join(home, "logs")
    const log = createLogFile({ directory, now: at("2026-11-24T10:00:00.000Z"), maxBytes: 200 })
    // Each entry is 61 bytes: three fit below the limit, the fourth starts a new file.
    for (let number = 1; number <= 8; number += 1) {
      log.write("info", `entry ${number} ${"x".repeat(22)}`)
    }
    expect((await readdir(directory)).sort()).toEqual([OLD_LOG_FILE_NAME, LOG_FILE_NAME].sort())
    const numbers = (text: string) => [...text.matchAll(/entry (\d)/g)].map((found) => Number(found[1]))
    expect(numbers(await read(directory, OLD_LOG_FILE_NAME))).toEqual([4, 5, 6])
    expect(numbers(await read(directory))).toEqual([7, 8])
    for (const name of await readdir(directory)) {
      expect((await stat(join(directory, name))).size).toBeLessThanOrEqual(200)
    }

    // A run that starts with a full file puts it aside as well.
    const next = createLogFile({ directory, now: at("2026-11-25T10:00:00.000Z"), maxBytes: 200 })
    next.write("info", `entry 9 ${"y".repeat(22)}`)
    next.write("info", `entry 0 ${"y".repeat(22)}`)
    expect(numbers(await read(directory, OLD_LOG_FILE_NAME))).toEqual([7, 8, 9])
    expect(numbers(await read(directory))).toEqual([0])
  })

  it("cuts an entry that is longer than any entry should be, and says that it did", async () => {
    const directory = join(home, "logs")
    const log = createLogFile({ directory, now: at("2026-11-24T10:00:00.000Z") })
    log.write("error", "z".repeat(LOG_MAX_ENTRY_LENGTH + 500))
    const text = await read(directory)
    expect(text.endsWith(" [cut]\n")).toBe(true)
    expect(text.length).toBe("2026-11-24T10:00:00.000Z ERROR ".length + LOG_MAX_ENTRY_LENGTH + " [cut]\n".length)
  })

  it("never fails the app when it cannot be written, says so once, and writes again when it can", async () => {
    // A file where the folder belongs.
    const directory = join(home, "logs")
    await writeFile(directory, "in the way")
    const failures: unknown[] = []
    const log = createLogFile({
      directory,
      now: at("2026-11-24T10:00:00.000Z"),
      onFailure: (error) => failures.push(error),
    })
    expect(() => log.write("warn", "lost one")).not.toThrow()
    expect(() => log.write("warn", "lost two")).not.toThrow()
    expect(failures).toHaveLength(1)

    await rm(directory)
    log.write("info", "written again")
    expect(await read(directory)).toBe("2026-11-24T10:00:00.000Z INFO  written again\n")
    // Trouble that comes back is said again.
    await rm(directory, { recursive: true })
    await writeFile(directory, "in the way again")
    log.write("warn", "lost three")
    expect(failures).toHaveLength(2)
  })
})
