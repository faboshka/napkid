import { mkdir, readdir, writeFile } from "node:fs/promises"
import { join, relative, sep } from "node:path"
import { type FileSystem, FileSystemError, type PopulateIssue, populateWorkspace } from "@napkid/core"
import { createMemoryFileSystem } from "@napkid/core/testing"
import { afterEach, describe, expect, it } from "vitest"
import { mapConfiguration } from "../mapping/configuration.ts"
import { resolveFields } from "../mapping/fields.ts"
import { NO_MAPPING } from "../mapping/mapping-file.ts"
import { comment, fixedEnvironment, issue, MIGRATED_AT, projectOf, status } from "../test-support/extracted.ts"
import { rejectionOf } from "../test-support/failures.ts"
import { removeFolders, workFolder } from "../test-support/migration.ts"
import {
  checkDestination,
  claimDestination,
  releaseDestination,
  trackWrites,
  validateWorkspace,
  type WorkspaceModel,
} from "./generate.ts"
import { prepareIssues } from "./issues.ts"

afterEach(removeFolders)

const bytes = (text: string) => new TextEncoder().encode(text)
const text = async (fs: FileSystem, path: string) => new TextDecoder().decode(await fs.readFile(path))

async function everything(fs: FileSystem, folder = ""): Promise<string[]> {
  const found: string[] = []
  for (const entry of (await fs.list(folder)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = folder === "" ? entry.name : `${folder}/${entry.name}`
    found.push(entry.kind === "directory" ? `${path}/` : path)
    if (entry.kind === "directory") {
      found.push(...(await everything(fs, path)))
    }
  }
  return found
}

describe("the destination (spec 6.5, 22.1)", () => {
  it("is free when nothing is at the path and its folder can be written to; the answer is the whole path", async () => {
    const parent = await workFolder()
    expect(await checkDestination(join(parent, "new"))).toBe(join(parent, "new"))
    expect(await readdir(parent)).toEqual([])
  })

  it("is taken as the system writes a path: with a separator at its end, with a step back, with either slash where both count, and from the folder the program was started in (spec 29)", async () => {
    const parent = await workFolder()
    const whole = join(parent, "new workspace")
    expect(await checkDestination(`${whole}${sep}`)).toBe(whole)
    expect(await checkDestination(`${parent}${sep}not there${sep}..${sep}new workspace`)).toBe(whole)
    // On Windows a forward slash separates as well; elsewhere this is the path as it was.
    expect(await checkDestination(sep === "\\" ? whole.replaceAll("\\", "/") : whole)).toBe(whole)
    // Where the folder is on another drive than the program, the path stays a whole one.
    expect(await checkDestination(relative(process.cwd(), whole))).toBe(whole)
    expect(await readdir(parent)).toEqual([])
  })

  it("is not usable in a folder that cannot be written to", async () => {
    const parent = await workFolder()
    const failure = await rejectionOf(checkDestination(join(parent, "new"), () => Promise.reject(new Error("EACCES"))))
    expect(failure.code).toBe("OUTPUT_UNUSABLE")
    expect(failure.message).toBe(
      `${parent} cannot be written to. The folder that the new workspace goes into must allow it.`,
    )
  })

  it("is not usable when what it should go into is a file", async () => {
    const parent = await workFolder()
    await writeFile(join(parent, "file"), "x")
    const failure = await rejectionOf(checkDestination(join(parent, "file", "new")))
    expect(failure.message).toBe(
      `${join(parent, "file")} is not a folder. The folder that the new workspace goes into must exist.`,
    )
  })

  it("is claimed by creating it, which fails when anything is there, and for any other reason says the reason", async () => {
    const parent = await workFolder()
    const path = join(parent, "new")
    await claimDestination(path)
    expect(await readdir(parent)).toEqual(["new"])
    const taken = await rejectionOf(claimDestination(path))
    expect(taken.code).toBe("OUTPUT_UNUSABLE")
    expect(taken.message).toBe(`Something appeared at ${path} while the project was read. Nothing was written.`)
    const nowhere = join(parent, "gone", "new")
    const missing = await rejectionOf(claimDestination(nowhere))
    expect(missing.message).toBe(`The folder ${nowhere} could not be created (ENOENT). Nothing was written.`)
  })

  it("is given up again only when it is empty", async () => {
    const parent = await workFolder()
    await mkdir(join(parent, "empty"))
    await mkdir(join(parent, "used"))
    await writeFile(join(parent, "used", "theirs.txt"), "theirs")
    expect(await releaseDestination(join(parent, "empty"))).toBe(true)
    expect(await releaseDestination(join(parent, "used"))).toBe(false)
    expect(await releaseDestination(join(parent, "never there"))).toBe(false)
    expect(await readdir(parent)).toEqual(["used"])
  })
})

describe("what was written, and only that, can be removed again (spec 22.3)", () => {
  it("removes every file and folder that was created through it", async () => {
    const inner = createMemoryFileSystem()
    const { fs, removeWritten } = trackWrites(inner)
    await fs.makeDir("a/b/c")
    await fs.createExclusive("a/b/c/deep.txt", bytes("1"))
    await fs.createExclusive("top.txt", bytes("2"))
    await fs.makeDir("a/b")
    expect(await everything(inner)).toEqual(["a/", "a/b/", "a/b/c/", "a/b/c/deep.txt", "top.txt"])
    await removeWritten()
    expect(await everything(inner)).toEqual([])
    // Asked a second time, there is nothing left to do.
    await removeWritten()
  })

  it("leaves what was there before, and what somebody else put there meanwhile", async () => {
    const inner = createMemoryFileSystem()
    await inner.makeDir("theirs")
    await inner.createExclusive("theirs/old.txt", bytes("old"))
    const { fs, removeWritten } = trackWrites(inner)
    await fs.makeDir("theirs/ours")
    await fs.createExclusive("theirs/ours/new.txt", bytes("new"))
    await fs.makeDir("ours")
    await fs.createExclusive("ours/new.txt", bytes("new"))
    // Not through the tracked filesystem: another program.
    await inner.createExclusive("ours/intruder.txt", bytes("x"))
    await removeWritten()
    expect(await everything(inner)).toEqual(["ours/", "ours/intruder.txt", "theirs/", "theirs/old.txt"])
  })

  it("does not take a file for its own that was there already, and takes one that was half written", async () => {
    const inner = createMemoryFileSystem()
    await inner.createExclusive("taken.txt", bytes("theirs"))
    const half: FileSystem = {
      ...inner,
      createExclusive: async (path, data) => {
        if (path === "half.txt") {
          await inner.createExclusive(path, data.slice(0, 1))
          throw new FileSystemError("disk-full", path)
        }
        return inner.createExclusive(path, data)
      },
    }
    const { fs, removeWritten } = trackWrites(half)
    await expect(fs.createExclusive("taken.txt", bytes("ours"))).rejects.toMatchObject({ reason: "already-exists" })
    await expect(fs.createExclusive("half.txt", bytes("ours"))).rejects.toMatchObject({ reason: "disk-full" })
    expect(await everything(inner)).toEqual(["half.txt", "taken.txt"])
    await removeWritten()
    expect(await everything(inner)).toEqual(["taken.txt"])
    expect(await text(inner, "taken.txt")).toBe("theirs")
  })

  it("follows what is renamed and forgets what is removed", async () => {
    const inner = createMemoryFileSystem()
    const { fs, removeWritten } = trackWrites(inner)
    await fs.makeDir("staging")
    await fs.createExclusive("staging/one.tmp", bytes("1"))
    await fs.rename("staging/one.tmp", "one.txt")
    await fs.makeDir("old")
    await fs.createExclusive("old/inside.txt", bytes("2"))
    await fs.rename("old", "new")
    await fs.createExclusive("gone.txt", bytes("3"))
    await fs.remove("gone.txt")
    await fs.makeDir("dropped")
    await fs.createExclusive("dropped/file.txt", bytes("4"))
    await fs.remove("dropped")
    expect(await everything(inner)).toEqual(["new/", "new/inside.txt", "one.txt", "staging/"])
    // Somebody else makes a file where one of ours was: it is not ours.
    await inner.createExclusive("gone.txt", bytes("theirs"))
    await removeWritten()
    expect(await everything(inner)).toEqual(["gone.txt"])
  })

  it("reads through to the folder as it is", async () => {
    const inner = createMemoryFileSystem()
    await inner.createExclusive("there.txt", bytes("there"))
    const { fs } = trackWrites(inner)
    expect(await text(fs, "there.txt")).toBe("there")
    expect((await fs.stat("there.txt"))?.kind).toBe("file")
    expect((await fs.list("")).map((entry) => entry.name)).toEqual(["there.txt"])
  })
})

describe("validation by opening (spec 23)", () => {
  const project = projectOf([
    issue(1, { fieldValues: [status("O_todo")], comments: [comment(1)] }),
    issue(2, { fieldValues: [status("O_todo")] }),
    issue(3, { fieldValues: [status("O_done")] }),
    issue(4, { archived: true, comments: [comment(2)] }),
  ])
  const fields = resolveFields(project.fields, NO_MAPPING)
  const configuration = mapConfiguration(project.title, fields, NO_MAPPING)
  const model: WorkspaceModel = {
    config: configuration.config,
    issues: prepareIssues(project, fields, configuration, MIGRATED_AT, null).map((one) => one.issue),
  }

  async function workspace(written: WorkspaceModel = model) {
    const fs = createMemoryFileSystem()
    const result = await populateWorkspace(fs, fixedEnvironment(), written)
    if (!result.ok) {
      throw new Error(result.error.message)
    }
    return fs
  }
  const replace = async (fs: FileSystem, path: string, change: (content: string) => string) => {
    const content = await text(fs, path)
    await fs.remove(path)
    await fs.createExclusive(path, bytes(change(content)))
  }
  const faultOf = async (fs: FileSystem, expected: WorkspaceModel = model) => {
    const failure = await rejectionOf(validateWorkspace(fs, fixedEnvironment(), expected))
    expect(failure.code).toBe("WORKSPACE_INVALID")
    expect(failure.message).toMatch(/^The workspace was written and does not open as it should: /)
    return failure.message.replace("The workspace was written and does not open as it should: ", "")
  }
  const withIssue = (id: number, change: (one: PopulateIssue) => PopulateIssue): WorkspaceModel => ({
    ...model,
    issues: model.issues.map((one) => (one.id === id ? change(one) : one)),
  })

  it("passes for a workspace that is what was meant, and leaves no lock behind", async () => {
    const fs = await workspace()
    await validateWorkspace(fs, fixedEnvironment(), model)
    expect(await everything(fs)).not.toContain(".napkid/lock")
    // Asked again, it opens again.
    await validateWorkspace(fs, fixedEnvironment(), model)
  })

  it("fails for a folder that does not open", async () => {
    const fs = await workspace()
    await fs.remove(".napkid/config.yaml")
    expect(await faultOf(fs)).toBe("This folder is not a napkid workspace: it has no .napkid/config.yaml.")
  })

  it("fails for a Problem in the workspace", async () => {
    const fs = await workspace()
    await fs.createExclusive("000009.md", bytes("not an issue"))
    expect(await faultOf(fs)).toMatch(/^000009\.md: /)
  })

  it("fails when the configuration is another one", async () => {
    const other = { ...model, config: { ...model.config, workspace: { name: "Another" } } }
    expect(await faultOf(await workspace(), other)).toBe("the configuration is not the one that was mapped.")
  })

  it("fails when an issue is missing from the board or stands in another order", async () => {
    const fs = await workspace()
    await fs.remove("000002.md")
    expect(await faultOf(fs)).toBe("the board has 2 issues, and 3 were written.")
    const [first, second, ...rest] = model.issues
    if (first === undefined || second === undefined) {
      throw new Error("the model has fewer issues than the test needs")
    }
    const swapped = { ...model, issues: [second, first, ...rest] }
    expect(await faultOf(await workspace(), swapped)).toBe('the issues of "Todo" are not in the order of the import.')
  })

  it("fails for a warning on an issue, and for an issue that reads otherwise than it was written", async () => {
    const warned = await workspace()
    await replace(warned, "000003.md", (content) => content.replace(/^completed_at: .*\n/m, ""))
    expect(await faultOf(warned)).toBe("issue 3: The status is a completed one, but no completion time is recorded.")

    for (const change of [
      (one: PopulateIssue) => ({ ...one, title: "Another title" }),
      (one: PopulateIssue) => ({ ...one, priority: "high" }),
      (one: PopulateIssue) => ({ ...one, dueDate: "2026-01-01" }),
      (one: PopulateIssue) => ({ ...one, tags: ["other"] }),
      (one: PopulateIssue) => ({ ...one, createdAt: "2020-01-01T00:00:00Z" }),
      (one: PopulateIssue) => ({ ...one, updatedAt: "2020-01-01T00:00:00Z" }),
    ]) {
      expect(await faultOf(await workspace(), withIssue(1, change))).toBe("issue 1 does not read as it was written.")
    }
    const updates = withIssue(1, (one) => ({ ...one, updates: [] }))
    expect(await faultOf(await workspace(), updates)).toBe("issue 1 does not have the updates that were written.")
  })

  it("fails when the first revision of an issue is not its file, is damaged, or is not the only one (INV-6)", async () => {
    const edited = await workspace()
    await replace(edited, "000001.md", (content) => content.replace("Body of 1", "Edited since"))
    expect(await faultOf(edited)).toBe("issue 1 does not have a first revision that is its file.")

    const damaged = await workspace()
    await replace(damaged, ".napkid/history/000002/000001.json", () => "{}")
    expect(await faultOf(damaged)).toBe("issue 2 does not have a first revision that is its file.")

    const none = await workspace()
    await none.remove(".napkid/history/000002")
    expect(await faultOf(none)).toBe("issue 2 does not have a first revision that is its file.")
  })

  it("fails when the archive is not what was written", async () => {
    const missing = await workspace()
    await missing.remove(".napkid/archive/000004.md")
    expect(await faultOf(missing)).toBe("the archive has 0 issues, and 1 were written.")

    const broken = await workspace()
    await replace(broken, ".napkid/archive/000004.md", () => "not an issue")
    expect(await faultOf(broken)).toMatch(/^archived issue 4: /)

    const warned = await workspace()
    await replace(warned, ".napkid/archive/000004.md", (content) => content.replace("status: todo", "status: done"))
    expect(await faultOf(warned)).toBe(
      "archived issue 4: The status is a completed one, but no completion time is recorded.",
    )

    const updates = withIssue(4, (one) => ({ ...one, updates: [] }))
    expect(await faultOf(await workspace(), updates)).toBe(
      "archived issue 4 does not have its first revision and its updates.",
    )
    const revisions = await workspace()
    await revisions.remove(".napkid/history/000004")
    expect(await faultOf(revisions)).toBe("archived issue 4 does not have its first revision and its updates.")
  })

  it("fails when an attachment is not with its issue, is one too many, or is referred to by nothing", async () => {
    const attached = (id: number, name: string, referred = true): WorkspaceModel =>
      withIssue(id, (one) => ({
        ...one,
        description: referred ? `![shot](attachments/${String(id).padStart(6, "0")}/${name})` : "No reference.",
        attachments: [{ name, data: bytes("PNG") }],
      }))
    const active = attached(1, "shot.png")
    await validateWorkspace(await workspace(active), fixedEnvironment(), active)

    const fault = "issue 1 does not have the attachments that were written, each referred to by its text."
    // The core itself warns about a text that refers to a file that is not there.
    const missing = await workspace(active)
    await missing.remove("attachments/000001/shot.png")
    expect(await faultOf(missing, active)).toBe(
      'issue 1: The text refers to the attachment "shot.png", which is not in the attachment folder.',
    )
    const extra = await workspace(active)
    await extra.createExclusive("attachments/000001/another.png", bytes("PNG"))
    expect(await faultOf(extra, active)).toBe(fault)
    const unreferred = attached(1, "shot.png", false)
    expect(await faultOf(await workspace(unreferred), unreferred)).toBe(fault)
    // One that was meant to be written and is not there, with nothing in the text that would miss it.
    const ghost = withIssue(1, (one) => ({ ...one, attachments: [{ name: "ghost.png", data: bytes("PNG") }] }))
    expect(await faultOf(await workspace(), ghost)).toBe(fault)
    // An issue that should have none.
    const stray = await workspace()
    await stray.makeDir("attachments/000002")
    await stray.createExclusive("attachments/000002/stray.png", bytes("PNG"))
    expect(await faultOf(stray)).toBe(fault.replace("issue 1", "issue 2"))

    const archived = attached(4, "notes.txt")
    await validateWorkspace(await workspace(archived), fixedEnvironment(), archived)
    const gone = await workspace(archived)
    await gone.remove(".napkid/archive/attachments/000004/notes.txt")
    expect(await faultOf(gone, archived)).toBe("archived issue 4 does not have the attachments that were written.")
  })

  it("INV-8: fails when the counter of IDs is not behind the highest ID", async () => {
    const fs = await workspace()
    await replace(fs, ".napkid/state.json", (content) => content.replace('"next_id": 5', '"next_id": 4'))
    expect(await faultOf(fs)).toBe("the counter of IDs is not behind the highest ID.")
    for (const content of ['"no object"', "not JSON", '{ "next_id": "5" }']) {
      const unreadable = await workspace()
      await replace(unreadable, ".napkid/state.json", () => content)
      expect(await faultOf(unreadable), content).toBe("the counter of IDs is not behind the highest ID.")
    }
    const none = await workspace()
    await none.remove(".napkid/state.json")
    expect(await faultOf(none)).toBe("the counter of IDs is not behind the highest ID.")
  })
})
