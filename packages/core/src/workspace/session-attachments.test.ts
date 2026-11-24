import { describe, expect, it } from "vitest"
import { bytes, text } from "../test-support/bytes"
import {
  expectError,
  expectOk,
  newWorkspace,
  readText,
  reopen,
  snapshot,
  testEnvironment,
  writeExternally,
} from "../test-support/workspace"
import type { WorkspaceEvent } from "./session"

const DIRECTORY = "attachments/000001"

async function setup() {
  const workspace = await newWorkspace()
  const issue = expectOk(await workspace.session.createIssue({ title: "With files", description: "Described." }))
  const events: WorkspaceEvent[] = []
  workspace.session.on((event) => events.push(event))
  return { ...workspace, issue, events }
}

/** Everything about the issue itself: its file and its history. Attachments must never touch it. */
async function issueData(fs: Parameters<typeof snapshot>[0]) {
  const files = await snapshot(fs)
  return Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith("attachments/")))
}

const warningsOf = (issue: { warnings: readonly { code: string; message: string }[] }) =>
  issue.warnings.filter((warning) => warning.code === "attachment-missing").map((warning) => warning.message)

describe("importing an attachment (spec 8.6)", () => {
  it("copies the file into the attachment folder of the issue and touches nothing else", async () => {
    const { fs, session, events } = await setup()
    const before = await issueData(fs)

    const attachment = expectOk(await session.importAttachment(1, { name: "screenshot.png", data: bytes("PNG bytes") }))

    expect(attachment).toEqual({
      name: "screenshot.png",
      size: 9,
      image: true,
      referenced: false,
      reference: "![screenshot](attachments/000001/screenshot.png)",
    })
    expect(text(await fs.readFile(`${DIRECTORY}/screenshot.png`))).toBe("PNG bytes")
    // The reference is the user's to save: the issue file and its history are as they were.
    expect(await issueData(fs)).toEqual(before)
    expect(events).toEqual([{ type: "attachments-changed", id: 1 }])
    // Nothing is left half-way.
    expect(Object.keys(await snapshot(fs, ".napkid/recovery").catch(() => ({})))).toEqual([])
  })

  it("makes the name safe for every system", async () => {
    const { fs, session } = await setup()
    const one = expectOk(await session.importAttachment(1, { name: "C:\\somewhere\\a<b>.txt", data: bytes("1") }))
    const two = expectOk(await session.importAttachment(1, { name: "con.txt", data: bytes("2") }))
    expect([one.name, two.name]).toEqual(["a_b_.txt", "_con.txt"])
    expect(Object.keys(await snapshot(fs, DIRECTORY))).toEqual([`${DIRECTORY}/_con.txt`, `${DIRECTORY}/a_b_.txt`])
  })

  it("INV-9: never replaces an attachment; a name that is taken, in any case, gets a number", async () => {
    const { fs, session } = await setup()
    expectOk(await session.importAttachment(1, { name: "Shot.png", data: bytes("first") }))
    const second = expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("second") }))
    const third = expectOk(await session.importAttachment(1, { name: "SHOT.PNG", data: bytes("third") }))

    expect([second.name, third.name]).toEqual(["shot-2.png", "SHOT-3.PNG"])
    expect(await snapshot(fs, DIRECTORY)).toEqual({
      [`${DIRECTORY}/SHOT-3.PNG`]: "third",
      [`${DIRECTORY}/Shot.png`]: "first",
      [`${DIRECTORY}/shot-2.png`]: "second",
    })
  })

  it("also counts a file that another program put there", async () => {
    const { fs, session } = await setup()
    await fs.makeDir(DIRECTORY)
    await writeExternally(fs, `${DIRECTORY}/notes.txt`, "from outside")
    const added = expectOk(await session.importAttachment(1, { name: "notes.txt", data: bytes("from napkid") }))
    expect(added.name).toBe("notes-2.txt")
    expect(await readText(fs, `${DIRECTORY}/notes.txt`)).toBe("from outside")
  })

  it("replaces nothing that stands where the attachment folder belongs, and the issue stays readable", async () => {
    const { fs, session } = await setup()
    await fs.makeDir("attachments")
    await writeExternally(fs, DIRECTORY, "a file, not a folder")
    const before = await snapshot(fs)

    expect((await session.importAttachment(1, { name: "shot.png", data: bytes("x") })).ok).toBe(false)
    expect(expectOk(await session.listAttachments(1))).toEqual([])
    expectOk(await session.getIssue(1))
    expectOk(await session.refresh())
    expect(await snapshot(fs)).toEqual(before)
  })

  it("INV-10: lists a link where an attachment folder belongs as a Problem, follows it nowhere, and leaves the issue usable", async () => {
    const { fs, session, events } = await setup()
    const link = { code: "symlink", message: "This is a symbolic link. napkid does not follow links." }
    await fs.makeDir("attachments")
    fs.addSymlink(DIRECTORY)

    expectOk(await session.refresh())
    expect(session.problems()).toEqual([{ path: DIRECTORY, ...link }])
    expect(events).toContainEqual({ type: "problems-changed" })
    expect(session.listActive().map((issue) => issue.id)).toEqual([1])
    expect(expectOk(await session.listAttachments(1))).toEqual([])
    expectError(await session.importAttachment(1, { name: "shot.png", data: bytes("x") }), "INVALID_PATH")
    expectError(await session.readAttachment(1, "shot.png"), "VALIDATION_ERROR")
    expectError(await session.deleteAttachment(1, "shot.png"), "VALIDATION_ERROR")
    expectOk(await session.applyChange(1, { type: "set-title", value: "Still editable", seen: "With files" }))

    // Once the link is gone, so is the Problem, and the folder works.
    await fs.remove(DIRECTORY)
    expectOk(await session.refresh())
    expect(session.problems()).toEqual([])
    expect(expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("x") })).name).toBe("shot.png")
  })

  it("INV-10: treats a link in place of the folder of all attachments the same way", async () => {
    const { fs, session } = await setup()
    fs.addSymlink("attachments")

    expectOk(await session.refresh())

    expect(session.problems()).toEqual([
      { path: "attachments", code: "symlink", message: "This is a symbolic link. napkid does not follow links." },
    ])
    expect(expectOk(await session.listAttachments(1))).toEqual([])
    expectError(await session.importAttachment(1, { name: "shot.png", data: bytes("x") }), "INVALID_PATH")
    expectOk(await session.getIssue(1))
  })

  it("is not thrown by a file that is named like the folder of all attachments", async () => {
    const { fs, session } = await setup()
    await writeExternally(fs, "attachments", "a file, not a folder")

    expectOk(await session.refresh())

    expect(session.problems()).toEqual([])
    expect(expectOk(await session.listAttachments(1))).toEqual([])
    expect((await session.importAttachment(1, { name: "shot.png", data: bytes("x") })).ok).toBe(false)
    expect(await readText(fs, "attachments")).toBe("a file, not a folder")
  })

  it("belongs to one issue: each has a folder of its own", async () => {
    const { fs, session } = await setup()
    expectOk(await session.createIssue({ title: "Second" }))
    expectOk(await session.importAttachment(1, { name: "a.txt", data: bytes("one") }))
    expectOk(await session.importAttachment(2, { name: "a.txt", data: bytes("two") }))
    expect(await snapshot(fs, "attachments")).toEqual({
      "attachments/000001/a.txt": "one",
      "attachments/000002/a.txt": "two",
    })
    expectError(await session.importAttachment(9, { name: "a.txt", data: bytes("x") }), "ISSUE_NOT_FOUND")
  })
})

describe("listing and deleting attachments (spec 8.6)", () => {
  it("lists the files by name with their size, and marks the ones the text does not refer to", async () => {
    const { session, issue } = await setup()
    expect(expectOk(await session.listAttachments(1))).toEqual([])
    const shot = expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("12345") }))
    expectOk(await session.importAttachment(1, { name: "Report.pdf", data: bytes("123") }))
    expectOk(await session.importAttachment(1, { name: "unused.txt", data: bytes("") }))
    const described = expectOk(
      await session.applyChange(1, {
        type: "set-description",
        text: `Described. ${shot.reference}`,
        baseHash: issue.description.hash,
      }),
    )
    expectOk(
      await session.applyChange(1, { type: "add-update", text: "See [the report](attachments/000001/Report.pdf)." }),
    )
    expect(warningsOf(described)).toEqual([])

    expect(expectOk(await session.listAttachments(1))).toEqual([
      {
        name: "Report.pdf",
        size: 3,
        image: false,
        referenced: true,
        reference: "[Report.pdf](attachments/000001/Report.pdf)",
      },
      { name: "shot.png", size: 5, image: true, referenced: true, reference: "![shot](attachments/000001/shot.png)" },
      {
        name: "unused.txt",
        size: 0,
        image: false,
        referenced: false,
        reference: "[unused.txt](attachments/000001/unused.txt)",
      },
    ])
  })

  it("deletes a file for good and leaves the text alone: removing a reference and removing a file are two things", async () => {
    const { fs, session, issue, events } = await setup()
    const shot = expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("x") }))
    expectOk(
      await session.applyChange(1, { type: "set-description", text: shot.reference, baseHash: issue.description.hash }),
    )
    const before = await issueData(fs)
    events.length = 0

    expectOk(await session.deleteAttachment(1, "shot.png"))

    expect(await snapshot(fs, DIRECTORY)).toEqual({})
    expect(await issueData(fs)).toEqual(before)
    expect(events).toEqual([{ type: "attachments-changed", id: 1 }])
    // The text still refers to the file, and the issue says so.
    expect(warningsOf(expectOk(await session.getIssue(1)))).toEqual([
      'The text refers to the attachment "shot.png", which is not in the attachment folder.',
    ])
  })

  it("INV-10: deletes only a file that the list shows, never a path", async () => {
    const { fs, session } = await setup()
    expectOk(await session.importAttachment(1, { name: "kept.txt", data: bytes("x") }))
    await fs.makeDir(`${DIRECTORY}/folder`)
    const before = await snapshot(fs)
    for (const name of ["../000001.md", "../../000001.md", "folder", "missing.txt", "KEPT.TXT", "./kept.txt", ""]) {
      expectError(await session.deleteAttachment(1, name), "VALIDATION_ERROR")
    }
    expect(await snapshot(fs)).toEqual(before)
  })

  it("hands out the content of an image for the preview, and of nothing else", async () => {
    const { session } = await setup()
    expectOk(await session.importAttachment(1, { name: "photo.JPG", data: bytes("jpeg") }))
    expectOk(await session.importAttachment(1, { name: "page.html", data: bytes("<script>") }))
    expectOk(await session.importAttachment(1, { name: "drawing.svg", data: bytes("<svg>") }))

    const photo = expectOk(await session.readAttachment(1, "photo.JPG"))
    expect(text(photo.data)).toBe("jpeg")
    expect(photo.contentType).toBe("image/jpeg")
    const drawing = expectOk(await session.readAttachment(1, "drawing.svg"))
    expect(text(drawing.data)).toBe("<svg>")
    expect(drawing.contentType).toBe("image/svg+xml")
    for (const name of ["page.html", "missing.png", "../000001.md", "../../.napkid/config.yaml"]) {
      expectError(await session.readAttachment(1, name), "VALIDATION_ERROR")
    }
  })
})

describe("a reference to a missing attachment is a Warning (spec 6.8)", () => {
  it("warns on the board and in the issue, and stops when the file is there", async () => {
    const { session, issue } = await setup()
    const described = expectOk(
      await session.applyChange(1, {
        type: "set-description",
        text: "![a](attachments/000001/a.png) and [b](attachments/000001/b.pdf)",
        baseHash: issue.description.hash,
      }),
    )
    const message = "The text refers to attachments that are not in the attachment folder: a.png, b.pdf."
    expect(warningsOf(described)).toEqual([message])
    expect(warningsOf(session.listActive()[0] ?? { warnings: [] })).toEqual([message])

    expectOk(await session.importAttachment(1, { name: "a.png", data: bytes("x") }))
    expect(warningsOf(session.listActive()[0] ?? { warnings: [] })).toEqual([
      'The text refers to the attachment "b.pdf", which is not in the attachment folder.',
    ])
    expectOk(await session.importAttachment(1, { name: "b.pdf", data: bytes("x") }))
    expect(warningsOf(session.listActive()[0] ?? { warnings: [] })).toEqual([])
    expect(warningsOf(expectOk(await session.getIssue(1)))).toEqual([])
  })

  it("INV-12: takes the case of a name as written, so that the workspace works on every system", async () => {
    const { session, issue } = await setup()
    expectOk(await session.importAttachment(1, { name: "Shot.png", data: bytes("x") }))
    const described = expectOk(
      await session.applyChange(1, {
        type: "set-description",
        text: "![s](attachments/000001/shot.png)",
        baseHash: issue.description.hash,
      }),
    )
    expect(warningsOf(described)).toHaveLength(1)
  })

  it("finds out at the next look when another program removes or adds the file, though the issue file is unchanged", async () => {
    const { fs, session, issue } = await setup()
    const shot = expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("x") }))
    expectOk(
      await session.applyChange(1, { type: "set-description", text: shot.reference, baseHash: issue.description.hash }),
    )
    expectOk(await session.refresh())
    expect(warningsOf(session.listActive()[0] ?? { warnings: [] })).toEqual([])

    await fs.remove(`${DIRECTORY}/shot.png`)
    expectOk(await session.refresh())
    expect(warningsOf(session.listActive()[0] ?? { warnings: [] })).toHaveLength(1)

    await writeExternally(fs, `${DIRECTORY}/shot.png`, "back")
    expectOk(await session.refresh())
    expect(warningsOf(session.listActive()[0] ?? { warnings: [] })).toEqual([])
  })

  it("tells the views of an issue when a look finds that a file it refers to came or went, and only then", async () => {
    const { fs, session, issue, events } = await setup()
    const shot = expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("x") }))
    expectOk(
      await session.applyChange(1, { type: "set-description", text: shot.reference, baseHash: issue.description.hash }),
    )
    expectOk(await session.refresh())
    events.length = 0

    expectOk(await session.refresh())
    expect(events).toEqual([])

    await fs.remove(`${DIRECTORY}/shot.png`)
    expectOk(await session.refresh())
    expect(events).toEqual([{ type: "attachments-changed", id: 1 }])
    expect(warningsOf(expectOk(await session.getIssue(1)))).toHaveLength(1)
    expect(expectOk(await session.listAttachments(1))).toEqual([])

    events.length = 0
    await writeExternally(fs, `${DIRECTORY}/shot.png`, "back")
    expectOk(await session.refresh())
    expect(events).toEqual([{ type: "attachments-changed", id: 1 }])
    expect(expectOk(await session.listAttachments(1)).map((attachment) => attachment.name)).toEqual(["shot.png"])
  })

  it("is found when the workspace is opened", async () => {
    const { fs, session, environment, issue } = await setup()
    expectOk(
      await session.applyChange(1, {
        type: "set-description",
        text: "[gone](attachments/000001/gone.txt)",
        baseHash: issue.description.hash,
      }),
    )
    await session.close()
    environment.alive.clear()
    const reopened = await reopen(fs, testEnvironment({ processId: 300, idSeed: 500 }))
    expect(warningsOf(reopened.listActive()[0] ?? { warnings: [] })).toHaveLength(1)
  })

  it("restoring a revision that refers to a file that is gone works, and warns (spec 9.6)", async () => {
    const { session, issue } = await setup()
    const shot = expectOk(await session.importAttachment(1, { name: "shot.png", data: bytes("x") }))
    const withReference = expectOk(
      await session.applyChange(1, { type: "set-description", text: shot.reference, baseHash: issue.description.hash }),
    )
    const without = expectOk(
      await session.applyChange(1, {
        type: "set-description",
        text: "No picture any more.",
        baseHash: withReference.description.hash,
      }),
    )
    expectOk(await session.deleteAttachment(1, "shot.png"))

    const restored = expectOk(await session.restoreRevision({ id: 1, revision: 2, seenVersion: without.version }))
    expect(restored.description.text).toBe(shot.reference)
    expect(warningsOf(restored)).toHaveLength(1)
  })
})
