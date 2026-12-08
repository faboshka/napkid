import { cp, readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { attachmentReference } from "../issues/attachment-names"
import { type FileSystem, joinPath } from "../persistence/file-system"
import { contentHash } from "../persistence/hash"
import { createNodeFileSystem } from "../persistence/node-file-system"
import { temporaryDirectory } from "../test-support/temp-directory"
import { expectOk, START_TIME, testEnvironment } from "../test-support/workspace"
import { createWorkspace, openWorkspace } from "../workspace/workspace"

// Scenario L (spec 18.5): a workspace made on one system, copied, and opened on another.
//
// The workspace below is made with a clock and with IDs that are the same wherever it is made. So it
// has to come out as the same bytes on Windows, macOS, and Linux, and the list of its files with their
// hashes is kept in the fixtures. Every system makes the workspace, finds it to be the one in that
// list, and opens it: what one system makes is what another one opens. The list is also what tells
// of a change to what the app writes that nobody meant to make.

const FINGERPRINT = fileURLToPath(new URL("../../fixtures/portable-workspace.json", import.meta.url))
/** Set to write the list anew, after a change to the format that was meant (docs/dev/testing.md). */
const WRITE_ANEW = process.env.NAPKID_PORTABLE_WRITE === "1"

// A name that a file system could spoil: a blank, and letters beyond ASCII, built from their numbers
// because the source of a test stays ASCII.
const PICTURE = `Skizze gr${String.fromCharCode(0xf6)}${String.fromCharCode(0xdf)}er.png`
const PICTURE_BYTES = Uint8Array.from({ length: 512 }, (_unused, index) => index % 256)

/**
 * Makes a workspace with one of everything in it. The clock and the IDs are the same wherever it is
 * made, so what comes out has to be the same bytes on every system (INV-12).
 */
async function make(root: string): Promise<void> {
  const environment = testEnvironment()
  const fs = createNodeFileSystem(root)
  expectOk(await createWorkspace(fs, environment, { name: "Portable" }))
  const session = expectOk(await openWorkspace(fs, environment))
  const later = () => environment.advance(60_000)

  const carried = expectOk(
    await session.createIssue({
      title: "Carried along",
      priority: "high",
      dueDate: "2026-12-24",
      tags: ["travel", "Paper"],
      description: "Line one.\n\nLine two.",
    }),
  )
  later()
  const picture = expectOk(await session.importAttachment(carried.id, { name: PICTURE, data: PICTURE_BYTES }))
  later()
  const described = expectOk(await session.getIssue(carried.id))
  expectOk(
    await session.applyChange(carried.id, {
      type: "set-description",
      text: `${described.description.text}\n\n${picture.reference}`,
      baseHash: described.description.hash,
    }),
  )
  later()
  expectOk(await session.applyChange(carried.id, { type: "add-update", text: "Packed." }))
  later()
  const archived = expectOk(await session.createIssue({ title: "Put away", status: "done" }))
  later()
  expectOk(await session.archiveIssue(archived.id))
  later()
  const trashed = expectOk(await session.createIssue({ title: "Thrown away", tags: ["travel"] }))
  later()
  expectOk(await session.trashIssue({ id: trashed.id, from: "board" }))
  later()
  const moved = expectOk(await session.createIssue({ title: "Moved" }))
  later()
  expectOk(await session.applyChange(moved.id, { type: "set-status", value: "in-progress", seen: moved.status }))
  later()
  // A change that rewrites issue files and the configuration's own history.
  expectOk(await session.renameTag({ from: "travel", to: "journey", unsaved: [] }))
  await session.close()
}

/** Every file with the hash of its content. The lock belongs to whoever has the workspace open. */
async function fingerprint(fs: FileSystem, directory = ""): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of await fs.list(directory)) {
    const path = joinPath(directory, entry.name)
    if (entry.kind === "directory") {
      Object.assign(files, await fingerprint(fs, path))
    } else if (path !== ".napkid/lock") {
      files[path] = entry.kind === "file" ? contentHash(await fs.readFile(path)) : `<${entry.kind}>`
    }
  }
  return files
}

/** Opens a copy of a workspace as another machine would, uses everything in it, and changes it. */
async function openAndUse(source: string): Promise<void> {
  const copy = await temporaryDirectory()
  await cp(source, copy, { recursive: true })
  const environment = testEnvironment({
    processId: 4242,
    hostName: "another-machine",
    time: START_TIME + 86_400_000,
    idSeed: 9000,
  })
  const fs = createNodeFileSystem(copy)
  const session = expectOk(await openWorkspace(fs, environment))

  // Nothing to repair, and nothing that the copy made of it.
  expect(session.problems()).toEqual([])
  expect(session.config().workspace.name).toBe("Portable")
  expect(session.listActive().map((issue) => `${issue.id} ${issue.title} ${issue.status}`)).toEqual([
    "1 Carried along backlog",
    "4 Moved in-progress",
  ])
  expect(session.listActive().flatMap((issue) => issue.warnings)).toEqual([])

  const carried = expectOk(await session.getIssue(1))
  expect(carried).toMatchObject({ priority: "high", dueDate: "2026-12-24", tags: ["journey", "Paper"] })
  expect(carried.description.text).toBe(`Line one.\n\nLine two.\n\n${attachmentReference(1, PICTURE)}`)
  expect(carried.updates.map((update) => update.text)).toEqual(["Packed."])

  // The attachment is there under its name, byte for byte, and the reference in the text finds it.
  const attachments = expectOk(await session.listAttachments(1))
  expect(attachments).toMatchObject([{ name: PICTURE, size: PICTURE_BYTES.byteLength, image: true, referenced: true }])
  expect(Array.from(expectOk(await session.readAttachment(1, PICTURE)).data)).toEqual(Array.from(PICTURE_BYTES))

  // The history is whole, and its newest entry is the issue file (INV-6).
  const revisions = expectOk(await session.listRevisions(1))
  // Created, described again, an update added, a tag renamed. Attaching a file makes no revision.
  expect(revisions).toHaveLength(4)
  expect(revisions.filter((revision) => revision.damaged)).toEqual([])
  const newest = Math.max(...revisions.map((revision) => revision.revision))
  expect(contentHash(await fs.readFile(`.napkid/history/000001/${String(newest).padStart(6, "0")}.md`))).toBe(
    contentHash(await fs.readFile("000001.md")),
  )

  // Archive, trash, and the versions of the configuration came along.
  expect(expectOk(await session.listStored("archive")).map((issue) => `${issue.id} ${issue.title}`)).toEqual([
    "2 Put away",
  ])
  expect(expectOk(await session.listStored("trash")).map((issue) => `${issue.id} ${issue.title}`)).toEqual([
    "3 Thrown away",
  ])
  expect(expectOk(await session.listTags()).map((entry) => entry.tag)).toEqual(["journey", "Paper"])
  expect(expectOk(await session.listConfigRevisions()).map((version) => version.revision)).toEqual([1])

  // And it goes on from where it was: a change is taken, and the next ID is the next ID (INV-8).
  expectOk(await session.applyChange(1, { type: "set-title", value: "Arrived", seen: "Carried along" }))
  expect(expectOk(await session.createIssue({ title: "Made after the journey" })).id).toBe(5)
  expectOk(await session.unarchiveIssue({ id: 2 }))
  expect(session.listActive().map((issue) => issue.id)).toContain(2)
  await session.close()
}

/** The list as it is kept: one file on a line, in the order of their paths, in ASCII. */
function render(files: Record<string, string>): string {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)))
  const ascii = JSON.stringify(sorted, null, 2).replaceAll(
    /[^\x20-\x7e\n]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )
  return `${ascii}\n`
}

describe("scenario L: a workspace made on one system and opened on another (INV-12)", () => {
  it("makes the same workspace on every system, byte for byte, with names that every system keeps as they are", async () => {
    const root = await temporaryDirectory()
    await make(root)
    const made = await fingerprint(createNodeFileSystem(root))
    if (WRITE_ANEW) {
      await writeFile(FINGERPRINT, render(made))
    }
    const kept: unknown = JSON.parse(await readFile(FINGERPRINT, "utf8"))
    expect(made).toEqual(kept)
    // The list itself is kept in one form, so that it does not change when nothing else did.
    expect(await readFile(FINGERPRINT, "utf8")).toBe(render(made))
  })

  it("holds nothing of the machine it was made on, and is opened and used as it is by another one", async () => {
    const root = await temporaryDirectory()
    await make(root)
    const files = createNodeFileSystem(root)
    for (const path of Object.keys(await fingerprint(files))) {
      // Names that every system can hold, in the one form of them that all systems agree on.
      expect(path, path).toBe(path.normalize("NFC"))
      expect(path, path).not.toMatch(/[<>:"\\|?*]/)
      const text = new TextDecoder().decode(await files.readFile(path))
      if (!path.startsWith("attachments/")) {
        expect(text.includes("\r"), path).toBe(false)
        expect(text.includes(root), path).toBe(false)
        expect(text.includes("test-host"), path).toBe(false)
      }
    }
    await openAndUse(root)
  })
})
