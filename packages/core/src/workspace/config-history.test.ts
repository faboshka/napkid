import { describe, expect, it } from "vitest"
import type { FileSystem } from "../persistence/file-system"
import { contentHash } from "../persistence/hash"
import { createMemoryFileSystem } from "../persistence/memory-file-system"
import { runTransaction } from "../persistence/transaction"
import { bytes, text } from "../test-support/bytes"
import { snapshot } from "../test-support/workspace"
import {
  configSnapshotPaths,
  configSnapshotSteps,
  listConfigSnapshots,
  type NewConfigSnapshot,
  newestConfigSnapshotHash,
  readConfigSnapshot,
} from "./config-history"

const T0 = Date.UTC(2026, 10, 12, 9, 0, 0)
const DIRECTORY = ".napkid/config-history"

let transactions = 0

function version(content: string, minutes = 0, source: NewConfigSnapshot["source"] = "application"): NewConfigSnapshot {
  return { bytes: bytes(content), timestampMs: T0 + minutes * 60_000, source }
}

/** Records snapshots the way the session does: as the steps of one transaction. */
async function record(fs: FileSystem, snapshots: NewConfigSnapshot[], maxRevisions: number | null): Promise<void> {
  const steps = await configSnapshotSteps(fs, snapshots, maxRevisions)
  transactions += 1
  const outcome = await runTransaction({ fs, id: `tx-${transactions}`, now: T0 }, { operation: "Test", steps })
  expect(outcome.status).toBe("applied")
}

async function names(fs: FileSystem): Promise<string[]> {
  return Object.keys(await snapshot(fs, DIRECTORY)).map((path) => path.slice(DIRECTORY.length + 1))
}

describe("configuration history", () => {
  it("names snapshots by a number of at least six digits", () => {
    expect(configSnapshotPaths(1)).toEqual({
      snapshot: `${DIRECTORY}/000001.yaml`,
      metadata: `${DIRECTORY}/000001.json`,
    })
    expect(configSnapshotPaths(1234567).snapshot).toBe(`${DIRECTORY}/1234567.yaml`)
  })

  it("has nothing to list, and no newest snapshot, before the first one", async () => {
    const fs = createMemoryFileSystem()
    expect(await listConfigSnapshots(fs)).toEqual([])
    expect(await newestConfigSnapshotHash(fs)).toBeNull()
    expect(await readConfigSnapshot(fs, 1)).toBeNull()
  })

  it("stores a snapshot as the file it was, with when, by whom, and the hash of its content", async () => {
    const fs = createMemoryFileSystem()
    await record(fs, [version("name: one\n", 0, "external")], 30)

    expect(text(await fs.readFile(`${DIRECTORY}/000001.yaml`))).toBe("name: one\n")
    expect(JSON.parse(text(await fs.readFile(`${DIRECTORY}/000001.json`)))).toEqual({
      meta_version: 1,
      revision: 1,
      timestamp: "2026-11-12T09:00:00Z",
      source: "external",
      content_hash: contentHash("name: one\n"),
    })
    expect(await listConfigSnapshots(fs)).toEqual([
      {
        revision: 1,
        timestamp: "2026-11-12T09:00:00Z",
        source: "external",
        damaged: false,
        contentHash: contentHash("name: one\n"),
      },
    ])
    expect(await newestConfigSnapshotHash(fs)).toBe(contentHash("name: one\n"))
    const read = await readConfigSnapshot(fs, 1)
    expect(read?.record.damaged).toBe(false)
    expect(read === null ? "" : text(read.bytes)).toBe("name: one\n")
  })

  it("numbers snapshots upwards and lists them oldest first", async () => {
    const fs = createMemoryFileSystem()
    await record(fs, [version("one\n")], null)
    await record(fs, [version("two\n", 1), version("three\n", 2)], null)
    expect((await listConfigSnapshots(fs)).map((entry) => [entry.revision, entry.timestamp])).toEqual([
      [1, "2026-11-12T09:00:00Z"],
      [2, "2026-11-12T09:01:00Z"],
      [3, "2026-11-12T09:02:00Z"],
    ])
    expect(await newestConfigSnapshotHash(fs)).toBe(contentHash("three\n"))
  })

  it("INV-9: keeps the newest snapshots up to the limit, removes the older ones, and never reuses a number", async () => {
    const fs = createMemoryFileSystem()
    for (const content of ["one\n", "two\n", "three\n"]) {
      await record(fs, [version(content)], 3)
    }
    expect(await names(fs)).toEqual([
      "000001.json",
      "000001.yaml",
      "000002.json",
      "000002.yaml",
      "000003.json",
      "000003.yaml",
    ])

    await record(fs, [version("four\n")], 3)
    expect(await names(fs)).toEqual([
      "000002.json",
      "000002.yaml",
      "000003.json",
      "000003.yaml",
      "000004.json",
      "000004.yaml",
    ])

    // A limit that was lowered removes down to it.
    await record(fs, [version("five\n")], 1)
    expect(await names(fs)).toEqual(["000005.json", "000005.yaml"])
    await record(fs, [version("six\n")], 1)
    expect(await names(fs)).toEqual(["000006.json", "000006.yaml"])
  })

  it("keeps everything when there is no limit", async () => {
    const fs = createMemoryFileSystem()
    for (let count = 1; count <= 40; count += 1) {
      await record(fs, [version(`${count}\n`)], null)
    }
    expect(await listConfigSnapshots(fs)).toHaveLength(40)
  })

  it("does not write a snapshot that the limit would remove at once", async () => {
    const fs = createMemoryFileSystem()
    await record(fs, [version("found\n", 0, "external"), version("saved\n", 1)], 1)
    expect(await names(fs)).toEqual(["000001.json", "000001.yaml"])
    expect(text(await fs.readFile(`${DIRECTORY}/000001.yaml`))).toBe("saved\n")
    expect((await listConfigSnapshots(fs))[0]).toMatchObject({ source: "application" })
  })

  it("removes only what is a snapshot by its name", async () => {
    const fs = createMemoryFileSystem()
    await record(fs, [version("one\n")], 5)
    await fs.createExclusive(`${DIRECTORY}/notes.txt`, bytes("mine"))
    await fs.createExclusive(`${DIRECTORY}/000001.yaml.bak`, bytes("mine too"))
    await fs.createExclusive(`${DIRECTORY}/000000.json`, bytes("{}"))
    await fs.makeDir(`${DIRECTORY}/000009.yaml`)

    await record(fs, [version("two\n")], 1)

    // The folder that is named like a snapshot is neither counted nor removed, and its number is not skipped.
    expect(await names(fs)).toEqual(["000000.json", "000001.yaml.bak", "000002.json", "000002.yaml", "notes.txt"])
    expect((await fs.stat(`${DIRECTORY}/000009.yaml`))?.kind).toBe("directory")
  })

  it.each([
    ["is missing", null],
    ["is not JSON", "not json"],
    [
      "names another snapshot",
      '{"meta_version":1,"revision":7,"timestamp":"2026-11-12T09:00:00Z","source":"application","content_hash":"sha256:' +
        "0".repeat(64) +
        '"}',
    ],
    [
      "has a source napkid does not know",
      '{"meta_version":1,"revision":1,"timestamp":"2026-11-12T09:00:00Z","source":"robot","content_hash":"sha256:' +
        "0".repeat(64) +
        '"}',
    ],
    ["is of a newer kind", '{"meta_version":2,"revision":1}'],
  ])("lists a snapshot whose metadata %s as damaged, and does not leave it out", async (_name, metadata) => {
    const fs = createMemoryFileSystem()
    await record(fs, [version("one\n")], null)
    await fs.remove(`${DIRECTORY}/000001.json`)
    if (metadata !== null) {
      await fs.createExclusive(`${DIRECTORY}/000001.json`, bytes(metadata))
    }
    expect(await listConfigSnapshots(fs)).toEqual([
      { revision: 1, timestamp: null, source: null, damaged: true, contentHash: null },
    ])
    expect((await readConfigSnapshot(fs, 1))?.record.damaged).toBe(true)
  })

  it("finds a snapshot whose content is not what its metadata recorded", async () => {
    const fs = createMemoryFileSystem()
    await record(fs, [version("one\n")], null)
    await fs.remove(`${DIRECTORY}/000001.yaml`)
    await fs.createExclusive(`${DIRECTORY}/000001.yaml`, bytes("tampered\n"))

    // The list reads no content, so it cannot tell. Reading the snapshot can.
    expect((await listConfigSnapshots(fs))[0]?.damaged).toBe(false)
    const read = await readConfigSnapshot(fs, 1)
    expect(read?.record.damaged).toBe(true)
    expect(read === null ? "" : text(read.bytes)).toBe("tampered\n")
  })

  it("removes a snapshot that has lost its metadata without stumbling", async () => {
    const fs = createMemoryFileSystem()
    await record(fs, [version("one\n")], null)
    await fs.remove(`${DIRECTORY}/000001.json`)
    await record(fs, [version("two\n")], 1)
    expect(await names(fs)).toEqual(["000002.json", "000002.yaml"])
  })
})
