import { spawn, spawnSync } from "node:child_process"
import { cp, mkdir, readdir, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import { createNodeFileSystem } from "../persistence/node-file-system"
import { loadCorpus } from "../test-support/corpus"
import { temporaryDirectory } from "../test-support/temp-directory"
import { expectError, expectOk, issueText, snapshot, testEnvironment } from "../test-support/workspace"
import { createNodeEnvironment } from "../workspace/environment"
import { workspaceDirectory } from "../workspace/node-workspace"
import { createWorkspace, openWorkspace } from "../workspace/workspace"

// The core against real directories (spec 18.2). These tests run on Windows, macOS, and Linux in CI;
// what they check is the behavior that an in-memory filesystem cannot vouch for.

const environment = () => createNodeEnvironment({ appVersion: "0.0.0-test" })

async function realWorkspace() {
  const root = await temporaryDirectory()
  const fs = await workspaceDirectory(root, environment())
  expectOk(await createWorkspace(fs, environment(), { name: "On disk" }))
  return { root, fs }
}

/** The ID of a process that has ended. */
function deadProcessId(): number {
  const child = spawnSync(process.execPath, ["-e", ""])
  return child.pid
}

/** Holds a file open in another process, with no sharing, for the given time. */
async function holdOpen(path: string, marker: string, milliseconds: number) {
  const script = `$f = [System.IO.File]::Open('${path}', 'Open', 'Read', 'None'); New-Item -ItemType File -Path '${marker}' | Out-Null; Start-Sleep -Milliseconds ${milliseconds}; $f.Close()`
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: "ignore" })
  for (let waited = 0; waited < 30_000; waited += 50) {
    if ((await stat(marker).catch(() => null)) !== null) {
      return child
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  child.kill()
  throw new Error("The helper process never opened the file")
}

describe("a workspace on disk", () => {
  it("is created, used, closed, and opened again with everything in place", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    const created = expectOk(await session.createIssue({ title: "On disk", tags: ["a"], description: "First." }))
    const changed = expectOk(
      await session.applyChange(created.id, {
        type: "set-description",
        text: "Second.",
        baseHash: created.description.hash,
      }),
    )
    expectOk(await session.applyChange(created.id, { type: "set-status", value: "done", seen: "backlog" }))
    await session.close()

    const reopened = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))
    expect(reopened.workspaceId).toBe(session.workspaceId)
    expect(reopened.problems()).toEqual([])
    const [issue] = reopened.listActive()
    expect(issue).toMatchObject({ id: 1, title: "On disk", status: "done", tags: ["a"] })
    expect(expectOk(await reopened.getIssue(1)).description).toEqual({
      text: "Second.",
      hash: changed.description.hash,
    })
    expect(expectOk(await reopened.createIssue({ title: "Next" })).id).toBe(2)
    await reopened.close()

    const files = await snapshot(fs)
    expect(Object.keys(files).sort()).toEqual([
      ".napkid/.gitignore",
      ".napkid/config-history/000001.json",
      ".napkid/config-history/000001.yaml",
      ".napkid/config.yaml",
      ".napkid/history/000001/000001.json",
      ".napkid/history/000001/000001.md",
      ".napkid/history/000001/000002.json",
      ".napkid/history/000001/000002.md",
      ".napkid/history/000001/000003.json",
      ".napkid/history/000001/000003.md",
      ".napkid/history/000002/000001.json",
      ".napkid/history/000002/000001.md",
      ".napkid/state.json",
      "000001.md",
      "000002.md",
    ])
    // INV-6: the newest revision is the issue file, byte for byte.
    expect(files[".napkid/history/000001/000003.md"]).toBe(files["000001.md"])
    expect(
      (await readFile(join(root, "000001.md"))).equals(await readFile(join(root, ".napkid/history/000001/000003.md"))),
    ).toBe(true)
  })

  it("INV-12 scenario L: stores nothing that ties the workspace to this computer or this folder", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    expectOk(await session.createIssue({ title: "Portable" }))
    await session.close()
    const files = await snapshot(fs)
    for (const [path, content] of Object.entries(files)) {
      expect(content.includes(root), path).toBe(false)
      expect(content.includes(root.replaceAll("\\", "/")), path).toBe(false)
      expect(content.toLowerCase().includes(hostname().toLowerCase()), path).toBe(false)
      expect(content.includes("\r"), path).toBe(false)
    }

    // Copied to another place, as to another computer, it opens with nothing to repair.
    const copy = await temporaryDirectory()
    await cp(root, copy, { recursive: true })
    const moved = expectOk(await openWorkspace(await workspaceDirectory(copy, environment()), environment()))
    expect(moved.workspaceId).toBe(session.workspaceId)
    expect(moved.listActive().map((issue) => issue.title)).toEqual(["Portable"])
    expect(moved.problems()).toEqual([])
    await moved.close()
    expect(await snapshot(createNodeFileSystem(copy))).toEqual(files)
  })

  it("keeps the bytes of a CRLF file with a byte-order mark through a change", async () => {
    const { root, fs } = await realWorkspace()
    const fixture = loadCorpus().find((entry) => entry.name === "valid--bom-crlf")
    await writeFile(join(root, "000042.md"), fixture?.bytes ?? "")
    const session = expectOk(await openWorkspace(fs, environment()))
    expectOk(await session.applyChange(42, { type: "set-priority", value: "urgent", seen: "high" }))
    await session.close()
    const written = await readFile(join(root, "000042.md"))
    expect([...written.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = written.toString("utf8")
    expect(text).toContain("priority: urgent\r\n")
    expect(text.replaceAll("\r\n", "").includes("\n")).toBe(false)
  })

  it("checks the folder it is given (spec 5.8)", async () => {
    const root = await temporaryDirectory()
    await writeFile(join(root, "file"), "x")
    await mkdir(join(root, "real"))
    await symlink(join(root, "real"), join(root, "link"), "junction")
    await expect(workspaceDirectory(join(root, "missing"), environment())).rejects.toMatchObject({
      code: "WORKSPACE_NOT_FOUND",
    })
    await expect(workspaceDirectory(join(root, "file"), environment())).rejects.toMatchObject({
      code: "WORKSPACE_NOT_FOUND",
    })
    await expect(workspaceDirectory(join(root, "link"), environment())).rejects.toMatchObject({ code: "INVALID_PATH" })
    expectError(
      await openWorkspace(await workspaceDirectory(join(root, "real"), environment()), environment()),
      "WORKSPACE_NOT_FOUND",
    )
  })
})

/**
 * Makes a change the way another program would, and again every second until the session shows that
 * it noticed.
 *
 * Only for the first change after a workspace is opened. The system's watcher needs a moment after it
 * is started; a change made within milliseconds of that is now and then not reported at all (measured
 * on macOS: about one start in forty), which is the incompleteness spec 11.2 allows for. A watcher
 * that reports nothing still fails here, and every later change in a test is made once.
 */
async function untilNoticed(change: () => Promise<void>, noticed: () => boolean): Promise<void> {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    await change()
    for (let waited = 0; waited < 1000 && !noticed(); waited += 50) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (noticed()) {
      return
    }
  }
  throw new Error("The change was not noticed within 15 seconds.")
}

describe("watching a real directory (spec 11.2, P4)", () => {
  it("notices files that another program creates, saves by rename, and deletes while the workspace is open", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    const shows = (expected: string[]) =>
      vi.waitFor(() => expect(session.listActive().map((issue) => issue.title)).toEqual(expected), {
        timeout: 15_000,
        interval: 50,
      })

    await untilNoticed(
      () => writeFile(join(root, "000007.md"), issueText(7)),
      () => session.listActive().length === 1,
    )
    await shows(["Issue 7"])

    // Many editors save by writing a second file and renaming it over the first.
    await writeFile(join(root, "000007.md.tmp"), issueText(7).replace("Issue 7", "Saved by rename"))
    await rename(join(root, "000007.md.tmp"), join(root, "000007.md"))
    await shows(["Saved by rename"])

    await writeFile(join(root, "notes.txt"), "not an issue")
    await rm(join(root, "000007.md"))
    await shows([])
    await session.close()
  }, 60_000)
})

describe("a workspace folder that goes away while it is open (spec 11.3)", () => {
  it("INV-13 closes the workspace with the reason at the next look, and writes nothing on the way", async () => {
    // The folder is reached through a link in the path above it, and the link is what is taken away:
    // the path leads nowhere then, as after a rename in the file manager or with a drive that was
    // pulled out. The folder itself is not renamed here, because Windows renames no folder while a
    // program holds something inside it open, and the session watches `.napkid`.
    const base = await temporaryDirectory()
    const kept = join(base, "kept", "workspace")
    await mkdir(kept, { recursive: true })
    const way = join(base, "way")
    await symlink(join(base, "kept"), way, "junction")
    const root = join(way, "workspace")
    const fs = await workspaceDirectory(root, environment())
    expectOk(await createWorkspace(fs, environment(), { name: "On disk" }))
    // What a running napkid remembers of its locks, for when the folder comes back (below).
    const formerLocks = new Set<string>()
    const session = expectOk(await openWorkspace(fs, environment(), { formerLocks }))
    expectOk(await session.createIssue({ title: "Here" }))
    const before = await snapshot(fs)
    const events: string[] = []
    session.on((event) => events.push(event.type === "closed" ? `closed: ${event.code}` : event.type))

    // The link goes, and what it led to stays.
    await rm(way)
    const refused = expectError(await session.refresh(), "WORKSPACE_NOT_FOUND")
    expect(refused.message).toBe("The folder of this workspace is gone or cannot be reached. It has been closed here.")
    expect(events).toEqual(["closed: WORKSPACE_NOT_FOUND"])
    expectError(await session.createIssue({ title: "Nowhere" }), "WORKSPACE_NOT_FOUND")
    await session.close()

    // Nothing was made where the folder had been, and the folder is what it was.
    expect(await stat(way).catch(() => null)).toBeNull()
    expect(await snapshot(createNodeFileSystem(kept))).toEqual(before)

    // INV-14: the folder is back, with the lock that could not be removed from it: a moment old, and
    // naming this process, which is running. A napkid that does not remember the lock is refused.
    await symlink(join(base, "kept"), way, "junction")
    const stranger = await openWorkspace(await workspaceDirectory(root, environment()), environment())
    expect(expectError(stranger, "WORKSPACE_LOCKED").message).toBe("This workspace is open in another napkid window.")
    // The napkid that left it takes it back and is asked nothing (spec 10.8).
    const again = expectOk(
      await openWorkspace(await workspaceDirectory(root, environment()), environment(), { formerLocks }),
    )
    expect(again.listActive().map((issue) => issue.title)).toEqual(["Here"])
    expectOk(await again.createIssue({ title: "Back" }))
    await again.close()
    expect(await stat(join(kept, ".napkid", "lock")).catch(() => null)).toBeNull()
  })
})

describe("scenario I: symbolic links inside a workspace (INV-10)", () => {
  it("refuses to work through a link that points outside, and touches nothing there", async () => {
    const { root, fs } = await realWorkspace()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "precious.txt"), "do not touch")
    const session = expectOk(await openWorkspace(fs, environment()))
    // The history folder does not exist yet; another program puts a link in its place.
    await symlink(outside, join(root, ".napkid", "history"), "junction")

    const error = expectError(await session.createIssue({ title: "Through the link" }), "INVALID_PATH")
    expect(error.message).toContain("symbolic link")
    await session.close()
    expect(await snapshot(createNodeFileSystem(outside))).toEqual({ "precious.txt": "do not touch" })
    expect(await stat(join(root, "000001.md")).catch(() => null)).toBeNull()

    // A workspace with a link where its own folders belong does not open at all.
    const reopened = expectError(await openWorkspace(fs, environment()), "INVALID_PATH")
    expect(reopened.message).toBe("A symbolic link is in the way: .napkid/history")
    expect(await stat(join(root, ".napkid", "lock")).catch(() => null)).toBeNull()
    expect(await snapshot(createNodeFileSystem(outside))).toEqual({ "precious.txt": "do not touch" })
  })

  it("lists a linked issue file as a Problem and never reads or replaces what it points at", async (context) => {
    const { root, fs } = await realWorkspace()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "secret.md"), issueText(2))
    try {
      await symlink(join(outside, "secret.md"), join(root, "000002.md"), "file")
    } catch (error) {
      // Windows lets only privileged processes link to a file; a junction, tested above, needs none.
      if (process.platform === "win32") {
        context.skip()
      }
      throw error
    }
    const session = expectOk(await openWorkspace(fs, environment()))
    expect(session.listActive()).toEqual([])
    expect(session.problems()).toEqual([
      { path: "000002.md", code: "symlink", id: 2, message: "This is a symbolic link. napkid does not follow links." },
    ])
    expectError(await session.applyChange(2, { type: "set-title", value: "x", seen: "Issue 2" }), "ISSUE_READ_ONLY")
    expect(expectOk(await session.createIssue({ title: "Next to the link" })).id).toBe(3)
    await session.close()
    expect(await readFile(join(outside, "secret.md"), "utf8")).toBe(issueText(2))
  })
})

describe("updates, attachments, and restored revisions on disk (spec 8.5, 8.6, 9.6)", () => {
  it("stores an attachment as the bytes it is, never replaces one, and finds everything again after reopening", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    const created = expectOk(await session.createIssue({ title: "With files", description: "First." }))
    // Bytes that no text encoding would carry through unchanged.
    const data = new Uint8Array([0, 255, 13, 10, 26, 128, 13, 10])
    const first = expectOk(await session.importAttachment(1, { name: "Shot.png", data }))
    // The same name in another case is the same file on Windows and macOS, so it is taken everywhere (INV-12).
    const second = expectOk(await session.importAttachment(1, { name: "shot.png", data: new Uint8Array([1]) }))
    const odd = expectOk(await session.importAttachment(1, { name: 'a<b>:"c|d?.txt', data: new Uint8Array([2]) }))
    const reserved = expectOk(await session.importAttachment(1, { name: "NUL.txt", data: new Uint8Array([3]) }))
    expect([first.name, second.name, odd.name, reserved.name]).toEqual([
      "Shot.png",
      "shot-2.png",
      "a_b___c_d_.txt",
      "_NUL.txt",
    ])
    const folder = join(root, "attachments", "000001")
    expect((await readdir(folder)).sort()).toEqual(["Shot.png", "_NUL.txt", "a_b___c_d_.txt", "shot-2.png"])
    expect(new Uint8Array(await readFile(join(folder, "Shot.png")))).toEqual(data)

    const described = expectOk(
      await session.applyChange(1, {
        type: "set-description",
        text: `${first.reference}\n\n${odd.reference}`,
        baseHash: created.description.hash,
      }),
    )
    expect(described.warnings).toEqual([])
    const added = expectOk(await session.applyChange(1, { type: "add-update", text: "An update." }))
    const update = added.updates[0]
    expectOk(
      await session.applyChange(1, {
        type: "delete-update",
        updateId: update?.id ?? "",
        seenHash: update?.hash ?? "",
      }),
    )
    const restored = expectOk(
      await session.restoreRevision({
        id: 1,
        revision: 3,
        seenVersion: (await session.getIssue(1)).ok ? expectOk(await session.getIssue(1)).version : "",
      }),
    )
    expect(restored.updates.map((entry) => entry.text)).toEqual(["An update."])
    await session.close()

    const reopened = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))
    expect(reopened.problems()).toEqual([])
    expect(reopened.listActive()[0]?.warnings).toEqual([])
    expect(
      expectOk(await reopened.listAttachments(1)).map((attachment) => [attachment.name, attachment.referenced]),
    ).toEqual([
      ["_NUL.txt", false],
      ["a_b___c_d_.txt", true],
      ["shot-2.png", false],
      ["Shot.png", true],
    ])
    expect(expectOk(await reopened.readAttachment(1, "Shot.png"))).toEqual({ data, contentType: "image/png" })
    const history = expectOk(await reopened.listRevisions(1))
    expect(history.map((revision) => revision.events[0]?.type)).toEqual([
      "issue_created",
      "description_changed",
      "update_added",
      "update_deleted",
      "revision_restored",
    ])
    expect(history.every((revision) => !revision.damaged)).toBe(true)
    // INV-6: the newest revision is the issue file, byte for byte.
    expect(
      (await readFile(join(root, "000001.md"))).equals(await readFile(join(root, ".napkid/history/000001/000005.md"))),
    ).toBe(true)
    await reopened.close()
  })

  it("scenario I: never attaches, lists, shows, or deletes through a link (INV-10)", async (context) => {
    const { root, fs } = await realWorkspace()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "precious.png"), "do not touch")
    const session = expectOk(await openWorkspace(fs, environment()))
    expectOk(await session.createIssue({ title: "One" }))
    expectOk(await session.createIssue({ title: "Two" }))

    // The attachment folder of issue 1 is a link to a folder somewhere else.
    await mkdir(join(root, "attachments"))
    await symlink(outside, join(root, "attachments", "000001"), "junction")
    const refused = expectError(
      await session.importAttachment(1, { name: "new.png", data: new Uint8Array([1]) }),
      "INVALID_PATH",
    )
    expect(refused.message).toBe("A symbolic link is in the way: attachments/000001")
    expect(expectOk(await session.listAttachments(1))).toEqual([])
    // The issue itself stays usable, and a reference into the linked folder is a reference to nothing.
    const one = expectOk(await session.getIssue(1))
    const described = expectOk(
      await session.applyChange(1, {
        type: "set-description",
        text: "![p](attachments/000001/precious.png)",
        baseHash: one.description.hash,
      }),
    )
    expect(described.warnings.map((warning) => warning.code)).toEqual(["attachment-missing"])
    // The link is listed for the user to deal with; the issue beside it is none the worse.
    expectOk(await session.refresh())
    expect(session.problems()).toEqual([
      {
        path: "attachments/000001",
        code: "symlink",
        message: "This is a symbolic link. napkid does not follow links.",
      },
    ])
    expect(
      session
        .listActive()
        .map((issue) => issue.id)
        .sort(),
    ).toEqual([1, 2])
    expectError(await session.readAttachment(1, "precious.png"), "VALIDATION_ERROR")
    expectError(await session.deleteAttachment(1, "precious.png"), "VALIDATION_ERROR")
    expect(await snapshot(createNodeFileSystem(outside))).toEqual({ "precious.png": "do not touch" })

    // A file in the attachment folder of issue 2 is a link to a file somewhere else.
    expectOk(await session.importAttachment(2, { name: "real.png", data: new Uint8Array([1]) }))
    try {
      await symlink(join(outside, "precious.png"), join(root, "attachments", "000002", "linked.png"), "file")
    } catch (error) {
      // Windows lets only privileged processes link to a file; the junction above needs none.
      if (process.platform === "win32") {
        await session.close()
        context.skip()
      }
      throw error
    }
    expect(expectOk(await session.listAttachments(2)).map((attachment) => attachment.name)).toEqual(["real.png"])
    expectError(await session.readAttachment(2, "linked.png"), "VALIDATION_ERROR")
    expectError(await session.deleteAttachment(2, "linked.png"), "VALIDATION_ERROR")
    // A file with the name of the link is not written through it: the name is taken.
    const beside = expectOk(await session.importAttachment(2, { name: "linked.png", data: new Uint8Array([9]) }))
    expect(beside.name).toBe("linked-2.png")
    await session.close()
    expect(await readFile(join(outside, "precious.png"), "utf8")).toBe("do not touch")
  })
})

describe("archive and trash on disk (spec 8.7 to 8.11)", () => {
  const IMAGE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x0d, 0x0a])

  async function withAttachment() {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    expectOk(
      await session.createIssue({
        title: "With a file",
        status: "in-progress",
        description: "See ![shot](attachments/000001/shot.png).",
      }),
    )
    expectOk(await session.importAttachment(1, { name: "shot.png", data: IMAGE }))
    return { root, fs, session }
  }

  it("scenario C: an issue with an attachment is archived, inspected outside the app, and unarchived", async () => {
    const { root, fs, session } = await withAttachment()
    const historyBefore = await snapshot(fs, ".napkid/history/000001")

    expectOk(await session.archiveIssue(1))

    // Outside the app: the issue file is in the archive, and the reference in its text leads from the
    // folder of the file to the attached file, byte for byte.
    const archive = join(root, ".napkid", "archive")
    const archived = await readFile(join(archive, "000001.md"), "utf8")
    const reference = /\]\(([^)]+)\)/.exec(archived)?.[1] ?? ""
    expect(reference).toBe("attachments/000001/shot.png")
    expect(new Uint8Array(await readFile(join(archive, ...reference.split("/"))))).toEqual(IMAGE)
    expect(await stat(join(root, "000001.md")).catch(() => null)).toBeNull()
    expect(await stat(join(root, "attachments", "000001")).catch(() => null)).toBeNull()
    expect(session.listActive()).toEqual([])
    expect(expectOk(await session.listStored("archive")).map((row) => [row.id, row.status])).toEqual([
      [1, "in-progress"],
    ])

    const back = expectOk(await session.unarchiveIssue({ id: 1 }))
    expect(back).toMatchObject({ id: 1, status: "in-progress", warnings: [] })
    expect(session.listActive().map((issue) => issue.id)).toEqual([1])
    expect(new Uint8Array(await readFile(join(root, ...reference.split("/"))))).toEqual(IMAGE)
    expect(await readFile(join(root, "000001.md"), "utf8")).toContain(`](${reference})`)
    expect(await stat(join(archive, "000001.md")).catch(() => null)).toBeNull()
    // The history is intact: every revision that was there is the same, and two were added.
    const history = await snapshot(fs, ".napkid/history/000001")
    expect(history).toMatchObject(historyBefore)
    expect(Object.keys(history)).toHaveLength(Object.keys(historyBefore).length + 4)
    await session.close()

    const reopened = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))
    expect(reopened.problems()).toEqual([])
    expect(expectOk(await reopened.listAttachments(1)).map((attachment) => attachment.name)).toEqual(["shot.png"])
    await reopened.close()
  })

  it("scenario K: a trashed issue is deleted for good; its files are gone and its ID is not used again", async () => {
    const { root, fs, session } = await withAttachment()
    expectOk(await session.createIssue({ title: "Stays" }))
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    const usage = expectOk(await session.trashUsage())
    expect(usage).toMatchObject({ count: 1, attachmentBytes: IMAGE.byteLength })
    expect(usage.totalBytes).toBe(usage.markdownBytes + usage.historyBytes + usage.attachmentBytes)

    expectOk(await session.deletePermanently(1))

    for (const gone of [
      [".napkid", "trash", "000001.md"],
      [".napkid", "trash", "attachments", "000001"],
      [".napkid", "history", "000001"],
      ["000001.md"],
      ["attachments", "000001"],
    ]) {
      expect(await stat(join(root, ...gone)).catch(() => null), gone.join("/")).toBeNull()
    }
    expect(
      Object.keys(await snapshot(fs)).filter((path) => path.includes("000001/") || path.endsWith("000001.md")),
    ).toEqual([".napkid/history/000002/000001.md"])
    expect(expectOk(await session.createIssue({ title: "Next" })).id).toBe(3)
    await session.close()

    const reopened = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))
    expect(expectOk(await reopened.createIssue({ title: "And one more" })).id).toBe(4)
    expect(
      reopened
        .listActive()
        .map((issue) => issue.id)
        .sort(),
    ).toEqual([2, 3, 4])
    await reopened.close()
  })

  it("scenario I: a deletion removes a link that is among the attachments, and nothing the link points at (INV-10)", async () => {
    const { root, session } = await withAttachment()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "precious.txt"), "do not touch")
    await symlink(outside, join(root, "attachments", "000001", "elsewhere"), "junction")

    // The folder moves as it is, link and all; nothing is read or written through the link.
    expectOk(await session.archiveIssue(1))
    expectOk(await session.trashIssue({ id: 1, from: "archive" }))
    expect(expectOk(await session.trashUsage()).attachmentBytes).toBe(IMAGE.byteLength)
    expect(expectOk(await session.getStored({ id: 1, location: "trash" })).attachments).toEqual(["shot.png"])
    expectOk(await session.deletePermanently(1))

    expect(await stat(join(root, ".napkid", "trash", "attachments", "000001")).catch(() => null)).toBeNull()
    expect(await readFile(join(outside, "precious.txt"), "utf8")).toBe("do not touch")
    await session.close()
  })

  it("scenario I: never moves or deletes an attachment folder that is a link (INV-10)", async () => {
    const { root, session } = await withAttachment()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "precious.txt"), "do not touch")
    expectOk(await session.trashIssue({ id: 1, from: "board" }))
    const folder = join(root, ".napkid", "trash", "attachments", "000001")
    await rm(folder, { recursive: true })
    await symlink(outside, folder, "junction")

    expectError(await session.restoreFromTrash({ id: 1 }), "INVALID_PATH")
    expectError(await session.deletePermanently(1), "INVALID_PATH")
    expectError(await session.emptyTrash(), "INVALID_PATH")
    expect((await stat(join(root, ".napkid", "trash", "000001.md"))).isFile()).toBe(true)
    expect(await readFile(join(outside, "precious.txt"), "utf8")).toBe("do not touch")
    await session.close()
  })

  it.runIf(process.platform === "win32")(
    "waits while another program holds an attachment open, loses nothing, and finishes on retry",
    async () => {
      const { root, session } = await withAttachment()
      const held = join(root, "attachments", "000001", "shot.png")
      const child = await holdOpen(held, join(root, "ready"), 60_000)

      // The folder cannot be renamed while a file in it is open. The move is recorded and waits.
      const error = expectError(await session.archiveIssue(1), "OPERATION_PENDING")
      expect(error.details).toMatchObject({ operation: "Archive issue 1", reason: "blocked" })
      expect(session.pendingOperation()).not.toBeNull()
      expectError(await session.createIssue({ title: "Must wait" }), "OPERATION_PENDING")
      expect((await stat(held)).isFile()).toBe(true)

      child.kill()
      await new Promise((resolve) => child.once("exit", resolve))
      expect(expectOk(await session.retryPendingOperation())).toBeNull()
      const archive = join(root, ".napkid", "archive")
      expect(new Uint8Array(await readFile(join(archive, "attachments", "000001", "shot.png")))).toEqual(IMAGE)
      expect(await readFile(join(archive, "000001.md"), "utf8")).toContain("archived_at")
      expect(await stat(join(root, "000001.md")).catch(() => null)).toBeNull()
      expect(await stat(join(root, "attachments", "000001")).catch(() => null)).toBeNull()
      expect(session.listActive()).toEqual([])
      await session.close()
    },
    120_000,
  )
})

describe("the configuration on disk (spec 7.7, 7.8, 7.10)", () => {
  const CONFIG = join(".napkid", "config.yaml")

  it("changes config.yaml in place: a comment, an unknown key, and CRLF line endings stay", async () => {
    const { root, fs } = await realWorkspace()
    const written = (await readFile(join(root, CONFIG), "utf8"))
      .replace("workspace:\n", "# kept by hand\nplugin: { a: 1 }\nworkspace:\n")
      .replaceAll("\n", "\r\n")
    await writeFile(join(root, CONFIG), written)
    const session = expectOk(await openWorkspace(fs, environment()))
    const config = structuredClone(session.config())
    config.workspace.name = "Renamed on disk"
    config.statuses.options.push({ id: "blocked", name: "Blocked", category: "active", color: "#D35D5D" })

    expectOk(
      await session.updateConfig({
        config,
        seen: session.configVersion(),
        statusReplacements: {},
        priorityReplacements: {},
        unsaved: [],
      }),
    )
    await session.close()

    const done = '    - { id: done, name: Done, category: completed, color: "#399C75" }\r\n'
    expect(await readFile(join(root, CONFIG), "utf8")).toBe(
      written
        .replace('"On disk"', '"Renamed on disk"')
        .replace(done, `${done}    - { id: blocked, name: Blocked, category: active, color: "#D35D5D" }\r\n`),
    )
    // Three versions: as created, as the other program left it, as it was saved.
    const history = (await readdir(join(root, ".napkid", "config-history"))).sort()
    expect(history).toEqual(["000001.json", "000001.yaml", "000002.json", "000002.yaml", "000003.json", "000003.yaml"])
    expect(await readFile(join(root, ".napkid", "config-history", "000002.yaml"), "utf8")).toBe(written)
    const reopened = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))
    expect(reopened.config()).toEqual(config)
    await reopened.close()
  })

  it("deletes a status in use: the active and the archived issue move, the trashed one is not touched", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    for (const title of ["Active", "Archived", "Trashed"]) {
      expectOk(await session.createIssue({ title, status: "todo" }))
    }
    expectOk(await session.archiveIssue(2))
    expectOk(await session.trashIssue({ id: 3, from: "board" }))
    const trashed = await readFile(join(root, ".napkid", "trash", "000003.md"))
    const config = structuredClone(session.config())
    config.statuses.options = config.statuses.options.filter((option) => option.id !== "todo")

    const result = await session.updateConfig({
      config,
      seen: session.configVersion(),
      statusReplacements: { todo: "in-progress" },
      priorityReplacements: {},
      unsaved: [],
    })
    expect(expectOk(result)).toEqual({ rewritten: 2 })
    await session.close()

    expect(await readFile(join(root, "000001.md"), "utf8")).toMatch(/^status: in-progress$/m)
    expect(await readFile(join(root, ".napkid", "archive", "000002.md"), "utf8")).toMatch(/^status: in-progress$/m)
    expect((await readFile(join(root, ".napkid", "trash", "000003.md"))).equals(trashed)).toBe(true)
    expect(await readFile(join(root, CONFIG), "utf8")).not.toContain("id: todo")
    // INV-6, for both: the newest revision is the file, byte for byte. The archived issue has one more,
    // from the time it was archived.
    for (const [file, head] of [
      [join(root, "000001.md"), join("000001", "000002.md")],
      [join(root, ".napkid", "archive", "000002.md"), join("000002", "000003.md")],
    ] as const) {
      expect((await readFile(join(root, ".napkid", "history", head))).equals(await readFile(file))).toBe(true)
    }
    // Nothing staged and no journal is left; the folders for them stay.
    expect(await snapshot(fs, ".napkid/recovery")).toEqual({})
    const reopened = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))
    expect(reopened.problems()).toEqual([])
    expect(reopened.listActive().map((issue) => [issue.id, issue.status])).toEqual([[1, "in-progress"]])
    await reopened.close()
  })

  it("notices what another program does to config.yaml while the workspace is open (spec 11.2)", async () => {
    const { root, fs } = await realWorkspace()
    const session = expectOk(await openWorkspace(fs, environment()))
    const original = await readFile(join(root, CONFIG), "utf8")
    const settles = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 50 })

    await untilNoticed(
      () => writeFile(join(root, CONFIG), original.replace('"On disk"', '"Edited in place"')),
      () => session.config().workspace.name === "Edited in place",
    )
    await settles(() => expect(session.config().workspace.name).toBe("Edited in place"))

    // Many editors save by writing a second file and renaming it over the first.
    await writeFile(join(root, `${CONFIG}.tmp`), original.replace('"On disk"', '"Saved by rename"'))
    await rename(join(root, `${CONFIG}.tmp`), join(root, CONFIG))
    await settles(() => expect(session.config().workspace.name).toBe("Saved by rename"))

    // Something that is no configuration: refused, reported, and the last valid one stays.
    await writeFile(join(root, CONFIG), "statuses: [unclosed\n")
    await settles(() => expect(session.problems().map((problem) => problem.code)).toEqual(["config-invalid"]))
    expect(session.config().workspace.name).toBe("Saved by rename")

    await writeFile(join(root, CONFIG), original)
    await settles(() => expect(session.problems()).toEqual([]))
    expect(session.config().workspace.name).toBe("On disk")
    await session.close()
  }, 90_000)

  it("scenario I: writes no snapshot through a link in place of the history folder (INV-10)", async () => {
    const { root, fs } = await realWorkspace()
    const outside = await temporaryDirectory()
    await writeFile(join(outside, "precious.txt"), "do not touch")
    await rm(join(root, ".napkid", "config-history"), { recursive: true })
    await symlink(outside, join(root, ".napkid", "config-history"), "junction")
    const original = await readFile(join(root, CONFIG))

    const session = expectOk(await openWorkspace(fs, environment()))
    const config = structuredClone(session.config())
    config.workspace.name = "Through the link"
    const error = expectError(
      await session.updateConfig({
        config,
        seen: session.configVersion(),
        statusReplacements: {},
        priorityReplacements: {},
        unsaved: [],
      }),
      "INVALID_PATH",
    )
    expect(error.message).toContain("symbolic link")
    await session.close()

    expect((await readFile(join(root, CONFIG))).equals(original)).toBe(true)
    expect(await snapshot(createNodeFileSystem(outside))).toEqual({ "precious.txt": "do not touch" })
  })
})

describe("scenario O: the lock and real processes (INV-14)", () => {
  it("takes over the lock of a process that has ended, and respects one that is running", async () => {
    const { root, fs } = await realWorkspace()
    const first = expectOk(await openWorkspace(fs, environment()))
    expectOk(await first.createIssue({ title: "Before" }))

    // This very process holds the lock and is alive.
    expectError(await openWorkspace(fs, environment()), "WORKSPACE_LOCKED")

    // The same lock, as a killed process would have left it.
    const lockPath = join(root, ".napkid", "lock")
    const lock = JSON.parse(await readFile(lockPath, "utf8"))
    await writeFile(lockPath, JSON.stringify({ ...lock, pid: deadProcessId() }))
    const logs: string[] = []
    const second = expectOk(
      await openWorkspace(
        fs,
        createNodeEnvironment({ appVersion: "0.0.0-test", log: (_level, message) => logs.push(message) }),
      ),
    )
    expect(logs.some((line) => line.includes("no longer running"))).toBe(true)
    expect(second.listActive().map((issue) => issue.title)).toEqual(["Before"])

    // The first instance finds out at its next write and stops.
    expectError(await first.createIssue({ title: "Too late" }), "WORKSPACE_LOCK_LOST")
    expect(expectOk(await second.createIssue({ title: "After" })).id).toBe(2)
    await first.close()
    await second.close()
    expect(await stat(lockPath).catch(() => null)).toBeNull()
  })
})

describe("emergency drafts on a real directory (spec 10.7)", () => {
  it("scenario G: a draft is replaced in place and found by the process that comes after a kill", async () => {
    const { root, fs } = await realWorkspace()
    const first = expectOk(await openWorkspace(fs, environment()))
    const issue = expectOk(await first.createIssue({ title: "On disk", description: "First." }))
    const draft = { issueId: issue.id, type: "description", baseHash: issue.description.hash } as const
    expectOk(await first.saveDraft({ ...draft, text: "one" }))
    // The second write renames over a file that exists, which is where systems differ.
    expectOk(await first.saveDraft({ ...draft, text: "two" }))
    const saved = await readFile(join(root, "000001.md"), "utf8")

    // Killed: the session is never closed, and the lock names a process that has ended.
    const lockPath = join(root, ".napkid", "lock")
    const lock = JSON.parse(await readFile(lockPath, "utf8"))
    await writeFile(lockPath, JSON.stringify({ ...lock, pid: deadProcessId() }))
    const second = expectOk(await openWorkspace(await workspaceDirectory(root, environment()), environment()))

    expect(expectOk(await second.listDrafts()).map((entry) => entry.text)).toEqual(["two"])
    expect(await readFile(join(root, "000001.md"), "utf8")).toBe(saved)
    expectOk(await second.discardDraft({ issueId: issue.id, type: "description" }))
    expect(await readdir(join(root, ".napkid", "recovery", "drafts"))).toEqual([])
    await first.close()
    await second.close()
  })
})

describe("crashes on a real directory (INV-5)", () => {
  it("creating an issue is all or nothing at every crash point", async () => {
    const base = await temporaryDirectory()
    const prepare = createNodeFileSystem(base)
    expectOk(await createWorkspace(prepare, testEnvironment(), { name: "Crash" }))
    const setup = expectOk(await openWorkspace(prepare, testEnvironment()))
    expectOk(await setup.createIssue({ title: "Existing" }))
    await setup.close()
    const oldState = await snapshot(prepare)

    const attempt = async (
      directory: string,
      crash?: { mutation: number; variant: "before" | "partial" | "after" },
    ) => {
      const fs = createFaultFileSystem(createNodeFileSystem(directory), crash === undefined ? {} : { crash })
      const opened = await openWorkspace(fs, testEnvironment({ idSeed: 100 }))
      if (opened.ok) {
        await opened.data.createIssue({ title: "New", description: "Text." })
      }
      return fs
    }
    const complete = await temporaryDirectory()
    await cp(base, complete, { recursive: true })
    const counting = await attempt(complete)
    const newState = await snapshot(createNodeFileSystem(complete))
    expect(counting.mutations).toBeGreaterThanOrEqual(14)

    const outcomes = new Set<string>()
    // One state per call is enough here: the state before call n+1 is the state after call n, and the
    // in-memory sweep covers the calls that a crash can cut in half. The first call writes the lock.
    const points = [
      ...Array.from({ length: counting.mutations - 1 }, (_, index) => ({
        mutation: index + 1,
        variant: "before" as const,
      })),
      { mutation: counting.mutations - 1, variant: "after" as const },
    ]
    for (const crash of points) {
      const directory = await temporaryDirectory()
      await cp(base, directory, { recursive: true })
      const crashed = await attempt(directory, crash)
      expect(crashed.crashed).toBe(true)
      const real = createNodeFileSystem(directory)
      const reopened = expectOk(
        await openWorkspace(real, testEnvironment({ processId: 200, idSeed: 5000 + crash.mutation })),
      )
      const state = await snapshot(real)
      const isOld = JSON.stringify(state) === JSON.stringify(oldState)
      expect(
        isOld || JSON.stringify(state) === JSON.stringify(newState),
        `crash ${crash.variant} ${crash.mutation}`,
      ).toBe(true)
      outcomes.add(isOld ? "old" : "new")
      expect(Object.keys(state).filter((path) => path.startsWith(".napkid/recovery/"))).toEqual([])
      await reopened.close()
    }
    expect([...outcomes].sort()).toEqual(["new", "old"])
  }, 120_000)
})

describe("busy files on Windows (spec 10.1, P3)", () => {
  it.runIf(process.platform === "win32")(
    "replaces a file that another program lets go of within the retry time",
    async () => {
      const root = await temporaryDirectory()
      const fs = createNodeFileSystem(root)
      await writeFile(join(root, "target.md"), "old")
      await writeFile(join(root, "staged.tmp"), "new")
      const child = await holdOpen(join(root, "target.md"), join(root, "ready"), 700)
      await fs.rename("staged.tmp", "target.md")
      expect(await readFile(join(root, "target.md"), "utf8")).toBe("new")
      child.kill()
    },
    60_000,
  )

  it.runIf(process.platform === "win32")(
    "gives up on a file that stays in use, reports it as busy, and leaves both files as they were",
    async () => {
      const root = await temporaryDirectory()
      const fs = createNodeFileSystem(root)
      await writeFile(join(root, "target.md"), "old")
      await writeFile(join(root, "staged.tmp"), "new")
      const child = await holdOpen(join(root, "target.md"), join(root, "ready"), 15_000)
      const started = Date.now()
      await expect(fs.rename("staged.tmp", "target.md")).rejects.toMatchObject({ reason: "busy", path: "target.md" })
      expect(Date.now() - started).toBeGreaterThanOrEqual(1900)
      child.kill()
      await new Promise((resolve) => child.once("exit", resolve))
      expect(await readFile(join(root, "target.md"), "utf8")).toBe("old")
      expect(await readFile(join(root, "staged.tmp"), "utf8")).toBe("new")
    },
    60_000,
  )
})
