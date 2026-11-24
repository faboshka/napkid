import { InterruptedChangeSchema } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { createFaultFileSystem, SimulatedCrash } from "../persistence/fault-file-system"
import { FileSystemError } from "../persistence/file-system"
import { contentHash } from "../persistence/hash"
import { createMemoryFileSystem } from "../persistence/memory-file-system"
import { bytes } from "../test-support/bytes"
import {
  expectError,
  expectOk,
  issueText,
  newWorkspace,
  readText,
  snapshot,
  testEnvironment,
  writeExternally,
} from "../test-support/workspace"
import { renderDefaultConfig } from "./config"
import { createWorkspace, inspectDirectory, openWorkspace } from "./workspace"

describe("creating a workspace (spec 5.7)", () => {
  it("writes the configuration with its first snapshot, the state, and the ignore file, and nothing else", async () => {
    const fs = createMemoryFileSystem()
    await fs.createExclusive("unrelated.txt", bytes("stays"))
    const environment = testEnvironment()
    expect(expectOk(await createWorkspace(fs, environment, { name: "  Project Alpha  " }))).toEqual({ created: true })
    expect(await snapshot(fs)).toEqual({
      ".napkid/.gitignore": "lock\nrecovery/\n",
      // The history of the configuration starts with the configuration (spec 7.8).
      ".napkid/config-history/000001.json": `{
  "meta_version": 1,
  "revision": 1,
  "timestamp": "2026-11-12T09:00:00Z",
  "source": "application",
  "content_hash": "${contentHash(renderDefaultConfig("Project Alpha"))}"
}
`,
      ".napkid/config-history/000001.yaml": renderDefaultConfig("Project Alpha"),
      ".napkid/config.yaml": renderDefaultConfig("Project Alpha"),
      ".napkid/state.json":
        '{\n  "format": 1,\n  "workspace_id": "00000000-0000-4000-8000-000000000002",\n  "next_id": 1\n}\n',
      "unrelated.txt": "stays",
    })
  })

  it("leaves an existing workspace exactly as it is", async () => {
    const { fs, environment, session } = await newWorkspace()
    await session.close()
    const before = await snapshot(fs)
    expect(expectOk(await createWorkspace(fs, environment, { name: "Another name" }))).toEqual({ created: false })
    expect(await snapshot(fs)).toEqual(before)
  })

  it("refuses a name that is empty, too long, or more than one line", async () => {
    for (const name of ["", "   ", "x".repeat(101), "two\nlines"]) {
      const fs = createMemoryFileSystem()
      expectError(await createWorkspace(fs, testEnvironment(), { name }), "VALIDATION_ERROR")
      expect(await fs.list("")).toEqual([])
    }
  })

  it("INV-5 INV-8 completes a creation that was interrupted, without moving the ID counter back", async () => {
    const counting = createFaultFileSystem(createMemoryFileSystem())
    await createWorkspace(counting, testEnvironment(), { name: "Test" })
    for (let mutation = 0; mutation < counting.mutations; mutation += 1) {
      for (const variant of ["before", "partial", "after"] as const) {
        const inner = createMemoryFileSystem()
        const crashing = createFaultFileSystem(inner, { crash: { mutation, variant } })
        const result = await createWorkspace(crashing, testEnvironment(), { name: "Test" })
        expect(result.ok || crashing.crashed).toBe(true)
        // Until the configuration exists the directory is not a workspace, and never a broken one.
        const opened = await openWorkspace(inner, testEnvironment({ idSeed: 500 }))
        const complete = (await inner.stat(".napkid/config.yaml")) !== null
        expect(opened.ok).toBe(complete)
        if (opened.ok) {
          await opened.data.close()
          continue
        }
        expectError(opened, "WORKSPACE_NOT_FOUND")
        const state = await readText(inner, ".napkid/state.json").catch(() => null)
        expectOk(await createWorkspace(inner, testEnvironment({ idSeed: 700 }), { name: "Test" }))
        const session = expectOk(await openWorkspace(inner, testEnvironment({ idSeed: 900 })))
        if (state?.includes('"next_id"') && state.trimEnd().endsWith("}")) {
          expect(await readText(inner, ".napkid/state.json")).toBe(state)
        }
        await session.close()
      }
    }
    expect(counting.mutations).toBeGreaterThanOrEqual(9)
  })

  it("describes a directory before anything is created in it", async () => {
    const fs = createMemoryFileSystem()
    expect(expectOk(await inspectDirectory(fs))).toEqual({ workspace: false, empty: true, issueCandidates: 0 })
    await fs.createExclusive("000001.md", bytes("x"))
    await fs.createExclusive("7.md", bytes("x"))
    await fs.createExclusive("notes.md", bytes("x"))
    await fs.makeDir(".napkid")
    expect(expectOk(await inspectDirectory(fs))).toEqual({ workspace: false, empty: false, issueCandidates: 2 })
    expectOk(await createWorkspace(fs, testEnvironment(), { name: "x" }))
    expect(expectOk(await inspectDirectory(fs)).workspace).toBe(true)
    const failing = createFaultFileSystem(fs, { failures: [{ operation: "list", reason: "permission-denied" }] })
    expectError(await inspectDirectory(failing), "PERMISSION_DENIED")
  })
})

describe("opening a workspace (spec 5.8)", () => {
  it("opens what it created, and opens it again after closing", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000003.md": issueText(3) } })
    expect(session.config().workspace.name).toBe("Test")
    expect(session.listActive().map((issue) => issue.id)).toEqual([3])
    expect(session.problems()).toEqual([])
    expect(environment.timers).toBe(1)
    await session.close()
    await session.close()
    expect(environment.timers).toBe(0)
    expect(await fs.stat(".napkid/lock")).toBeNull()
    const again = expectOk(await openWorkspace(fs, environment))
    expect(again.workspaceId).toBe(session.workspaceId)
    expect(again.listActive().map((issue) => issue.id)).toEqual([3])
    expectError(await session.getIssue(3), "WORKSPACE_NOT_FOUND")
  })

  it("INV-3 opening, listing, and reading change no file", async () => {
    const { fs, environment, session } = await newWorkspace({
      files: {
        "000001.md": issueText(1),
        "000002.md": "---\nid: 2\ntitle: By hand\nstatus: todo\n---\nText.\n",
        "000003.md": "broken",
      },
    })
    await session.close()
    const before = await snapshot(fs)
    const opened = expectOk(await openWorkspace(fs, environment))
    opened.listActive()
    opened.problems()
    expectOk(await opened.getIssue(1))
    expectOk(await opened.getIssue(2))
    expectError(await opened.getIssue(3), "ISSUE_READ_ONLY")
    expectError(await opened.getIssue(99), "ISSUE_NOT_FOUND")
    await environment.tick()
    await opened.close()
    expect(await snapshot(fs)).toEqual(before)
  })

  it("refuses a folder that is not a workspace", async () => {
    const fs = createMemoryFileSystem()
    await fs.makeDir(".napkid")
    const error = expectError(await openWorkspace(fs, testEnvironment()), "WORKSPACE_NOT_FOUND")
    expect(error.message).toContain(".napkid/config.yaml")
    expect(await snapshot(fs)).toEqual({})
  })

  it("scenario H: does not open a workspace with a newer schema, and changes nothing", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    await session.close()
    await writeExternally(
      fs,
      ".napkid/config.yaml",
      "schema_version: 2\nlayout: something this version does not know\n",
    )
    // Left by a crash: must not be touched either.
    await fs.makeDir(".napkid/recovery/transactions/tx-old")
    await fs.remove(".napkid/state.json")
    const before = await snapshot(fs)
    const entries = async () => (await fs.list(".napkid")).map((entry) => entry.name).sort()
    const listing = await entries()

    const error = expectError(await openWorkspace(fs, environment), "WORKSPACE_UNSUPPORTED_VERSION")
    expect(error.message).toBe(
      "This workspace was written by a newer version of napkid (format 2). Update napkid to open it. Nothing was changed.",
    )
    expect(error.details).toEqual({ version: 2 })
    expect(await snapshot(fs)).toEqual(before)
    expect(await entries()).toEqual(listing)
    expect(await fs.stat(".napkid/lock")).toBeNull()
    expect(await fs.stat(".napkid/recovery/transactions/tx-old")).not.toBeNull()
  })

  it("does not open with an invalid configuration, says what is wrong, and gives the lock back", async () => {
    const { fs, environment, session } = await newWorkspace()
    await session.close()
    const config = await readText(fs, ".napkid/config.yaml")
    await writeExternally(fs, ".napkid/config.yaml", config.replace("default: backlog", "default: nowhere"))
    const error = expectError(await openWorkspace(fs, environment), "CONFIG_INVALID")
    expect(error.details).toEqual([
      { path: "statuses.default", message: 'The default status "nowhere" does not exist.' },
    ])
    expect(await fs.stat(".napkid/lock")).toBeNull()
  })

  it("INV-14 refuses a second instance while the first one is running", async () => {
    const { fs, environment } = await newWorkspace()
    const second = testEnvironment({ processId: 200, idSeed: 500 })
    second.alive.add(environment.processId)
    const error = expectError(await openWorkspace(fs, second), "WORKSPACE_LOCKED")
    expect(error.message).toBe("This workspace is open in another napkid window.")
  })

  it("scenario O: opens after the app was killed, taking over the stale lock", async () => {
    const { fs, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    expectOk(await session.createIssue({ title: "Before the crash" }))
    // No close: the process is simply gone.
    const next = testEnvironment({ processId: 200, idSeed: 500 })
    const reopened = expectOk(await openWorkspace(fs, next))
    expect(reopened.listActive().map((issue) => issue.title)).toEqual(["Before the crash", "Issue 1"])
    expect(next.logs).toEqual(["warn: Took over the lock of process 100, which is no longer running."])
    expectOk(await reopened.createIssue({ title: "After the crash" }))
  })

  it("INV-13 does not open when an interrupted operation cannot be finished, until it is set aside", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    const crashing = createFaultFileSystem(fs, {
      intercept: (event) => {
        if (event.operation === "rename" && event.to === "000001.md") {
          throw new SimulatedCrash("killed")
        }
      },
    })
    await session.close()
    const doomed = expectOk(await openWorkspace(crashing, environment))
    expectError(await doomed.applyChange(1, { type: "set-title", value: "Renamed", seen: "Issue 1" }), "INTERNAL_ERROR")
    await writeExternally(fs, "000001.md", issueText(1).replace("Issue 1", "Edited while the app was down"))

    const next = testEnvironment({ processId: 200, idSeed: 500 })
    const error = expectError(await openWorkspace(fs, next), "WORKSPACE_RECOVERY_REQUIRED")
    // The details are what the recovery screen shows: all of it, and nothing the window could not read.
    const pending = InterruptedChangeSchema.parse(error.details)
    expect(pending).toMatchObject({
      operation: "Change issue 1",
      reason: "unexpected-state",
      path: "000001.md",
      message: "It was changed by something else.",
      preservedIn: `.napkid/recovery/transactions/${pending.id}`,
    })
    expect(pending.paths).toEqual(
      [
        "000001.md",
        ".napkid/history/000001/000001.md",
        ".napkid/history/000001/000001.json",
        ".napkid/history/000001/000002.md",
        ".napkid/history/000001/000002.json",
      ].sort((a, b) => pending.paths.indexOf(a) - pending.paths.indexOf(b)),
    )
    expect(await fs.stat(".napkid/lock")).toBeNull()
    expectError(await openWorkspace(fs, next), "WORKSPACE_RECOVERY_REQUIRED")

    const opened = expectOk(await openWorkspace(fs, next, { setAside: pending.id }))
    expect(expectOk(await opened.getIssue(1)).title).toBe("Edited while the app was down")
    const files = await snapshot(fs)
    const aside = Object.keys(files).filter((path) => path.startsWith(`.napkid/recovery/set-aside/${pending.id}/`))
    expect(aside.some((path) => path.endsWith("journal.json"))).toBe(true)
    expect(aside.some((path) => files[path]?.includes('title: "Renamed"'))).toBe(true)
    expect(next.logs.some((line) => line.includes("Set the interrupted operation"))).toBe(true)
  })

  it("INV-13 tells the recovery screen what it needs for a change that is blocked and for one whose record cannot be read", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    const crashing = createFaultFileSystem(fs, {
      intercept: (event) => {
        if (event.operation === "rename" && event.to === "000001.md") {
          throw new SimulatedCrash("killed")
        }
      },
    })
    await session.close()
    const doomed = expectOk(await openWorkspace(crashing, environment))
    expectError(await doomed.applyChange(1, { type: "set-title", value: "Renamed", seen: "Issue 1" }), "INTERNAL_ERROR")

    // Another program holds the issue file: the change is whole and waits for the file.
    const held = createFaultFileSystem(fs, {
      intercept: (event) => {
        if (event.operation === "rename" && event.to === "000001.md") {
          throw new FileSystemError("busy", "000001.md")
        }
      },
    })
    const next = testEnvironment({ processId: 200, idSeed: 500 })
    const blocked = InterruptedChangeSchema.parse(
      expectError(await openWorkspace(held, next), "WORKSPACE_RECOVERY_REQUIRED").details,
    )
    expect(blocked).toMatchObject({ operation: "Change issue 1", reason: "blocked", path: "000001.md" })
    expect(blocked.message).toContain("000001.md")
    expect([...blocked.paths].sort()).toEqual([
      ".napkid/history/000001/000001.json",
      ".napkid/history/000001/000001.md",
      ".napkid/history/000001/000002.json",
      ".napkid/history/000001/000002.md",
      "000001.md",
    ])
    expect(blocked.preservedIn).toBe(`.napkid/recovery/transactions/${blocked.id}`)

    // Its record is damaged: nothing is known of it but where it is.
    const journal = `.napkid/recovery/transactions/${blocked.id}.json`
    await writeExternally(fs, journal, "{ not a record")
    const unreadable = InterruptedChangeSchema.parse(
      expectError(await openWorkspace(fs, next), "WORKSPACE_RECOVERY_REQUIRED").details,
    )
    expect(unreadable).toEqual({
      id: blocked.id,
      operation: "unknown",
      reason: "unreadable-journal",
      path: journal,
      message: "The record of an interrupted operation cannot be read.",
      paths: [],
      preservedIn: blocked.preservedIn,
    })
    // Nothing was touched on the way: the file is what it was before the change.
    expect(await readText(fs, "000001.md")).toBe(issueText(1))
  })

  it("removes staged files that a crash left behind", async () => {
    const { fs, environment, session } = await newWorkspace()
    await session.close()
    await fs.makeDir(".napkid/recovery/staging")
    await fs.createExclusive(".napkid/recovery/staging/abc.tmp", bytes("half a lock file"))
    const opened = expectOk(await openWorkspace(fs, environment))
    expect(await fs.list(".napkid/recovery/staging")).toEqual([])
    await opened.close()
  })

  it("reports a failure of the filesystem with its code, and gives the lock back", async () => {
    const { fs, environment, session } = await newWorkspace({ files: { "000001.md": issueText(1) } })
    await session.close()
    const failing = createFaultFileSystem(fs, {
      failures: [{ operation: "list", path: "", reason: "permission-denied" }],
    })
    expectError(await openWorkspace(failing, environment), "PERMISSION_DENIED")
    expect(await fs.stat(".napkid/lock")).toBeNull()
  })
})
