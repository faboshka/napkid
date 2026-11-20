import { describe, expect, it } from "vitest"
import { createMemoryFileSystem } from "../persistence/memory-file-system"
import { bytes } from "../test-support/bytes"
import { readText, snapshot, testEnvironment, writeExternally } from "../test-support/workspace"
import { highestSeenId, loadState, readState, renderState } from "./state"

const STATE = ".napkid/state.json"

async function workspace(files: string[] = []) {
  const fs = createMemoryFileSystem()
  await fs.makeDir(".napkid")
  for (const path of files) {
    if (path.endsWith("/")) {
      await fs.makeDir(path.slice(0, -1))
    } else {
      await fs.makeDir(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")
      await fs.createExclusive(path, bytes(""))
    }
  }
  return fs
}

describe("state.json (spec 5.4)", () => {
  it("is written in the documented shape and read back", async () => {
    const fs = await workspace()
    await fs.createExclusive(STATE, renderState({ workspaceId: "4c1f0c9e-5a0b-4d39-9c53-2f0d8b7e61aa", nextId: 154 }))
    expect(await readText(fs, STATE)).toBe(
      '{\n  "format": 1,\n  "workspace_id": "4c1f0c9e-5a0b-4d39-9c53-2f0d8b7e61aa",\n  "next_id": 154\n}\n',
    )
    expect((await readState(fs))?.state).toEqual({ workspaceId: "4c1f0c9e-5a0b-4d39-9c53-2f0d8b7e61aa", nextId: 154 })
  })

  it("INV-8 finds the highest ID in the root, the archive, the trash, and the history", async () => {
    expect(await highestSeenId(await workspace())).toBe(0)
    const fs = await workspace([
      "000003.md",
      "7.md",
      "000009.MD",
      "notes.md",
      "000010.txt",
      ".napkid/archive/000012.md",
      ".napkid/trash/000020.md",
      ".napkid/trash/attachments/000099/",
      ".napkid/history/000031/",
      ".napkid/history/not-an-id/",
      "99999999999999999999.md",
    ])
    expect(await highestSeenId(fs)).toBe(31)
    await fs.makeDir("000040.md")
    expect(await highestSeenId(fs)).toBe(40)
  })

  it("INV-8 moves the next ID past every ID in use without writing the file", async () => {
    const fs = await workspace(["000007.md", ".napkid/history/000012/"])
    await fs.createExclusive(STATE, renderState({ workspaceId: "w", nextId: 5 }))
    const before = await snapshot(fs)
    const environment = testEnvironment()
    expect(await loadState(fs, environment)).toEqual({ workspaceId: "w", nextId: 13 })
    expect(await snapshot(fs)).toEqual(before)
    expect(environment.logs).toEqual([])

    await writeExternally(fs, STATE, new TextDecoder().decode(renderState({ workspaceId: "w", nextId: 500 })))
    expect(await loadState(fs, environment)).toEqual({ workspaceId: "w", nextId: 500 })
  })

  it.each([
    ["missing", null],
    ["not JSON", "{"],
    ["another format", '{"format": 2, "workspace_id": "w", "next_id": 3}'],
    ["a counter that is not a positive whole number", '{"format": 1, "workspace_id": "w", "next_id": 0}'],
    ["not UTF-8", "\u0000"],
  ])("rebuilds a file that is %s, writes it, and logs a warning", async (_name, content) => {
    const fs = await workspace(["000007.md"])
    if (content !== null) {
      await fs.createExclusive(STATE, content === "\u0000" ? new Uint8Array([0xff]) : bytes(content))
    }
    const environment = testEnvironment()
    const state = await loadState(fs, environment)
    expect(state).toEqual({ workspaceId: "00000000-0000-4000-8000-000000000001", nextId: 8 })
    expect((await readState(fs))?.state).toEqual(state)
    expect(environment.logs).toEqual([
      "warn: state.json was missing or unreadable and has been rebuilt from the files in the workspace.",
    ])
  })
})
