import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { createNodeFileSystem, type FileSystem, FileSystemError } from "@napkid/core"
import { afterEach, describe, expect, it } from "vitest"
import {
  fakeIssue,
  fakeProject,
  filesIn,
  openWritten,
  readText,
  removeFolders,
  runMigration,
} from "../test-support/migration.ts"

afterEach(removeFolders)

const ASSET = "https://github.com/user-attachments/assets/0f8fad5b-d9cb-469f-a165-70867728950e"
const VIDEO = "https://github.com/user-attachments/assets/7c9e6679-7425-40de-944b-e07fc1f90ae7"
const FILE = "https://github.com/user-attachments/files/123/notes.md"
const USER_IMAGE = "https://user-images.githubusercontent.com/42/123456-abc.png"
const STORAGE = "https://github-production-user-asset-6210df.s3.amazonaws.com/42/stored?X-Amz-Signature=made-up"
const OBJECTS = "https://objects.githubusercontent.com/github-production-repository-file/notes.md"

type Answers = Readonly<Record<string, () => Response>>

const redirect = (location: string) => () => new Response(null, { status: 302, headers: { location } })
const file =
  (content: string, type: string, more: Record<string, string> = {}) =>
  () =>
    new Response(content, { status: 200, headers: { "content-type": type, ...more } })
const missing = () => new Response("Not Found", { status: 404, headers: { "content-type": "text/plain" } })

/** A network that answers for the addresses it is given and fails the test for any other. */
function network(answers: Answers) {
  const asked: string[] = []
  const fetcher: typeof fetch = async (input) => {
    const url = String(input)
    asked.push(url)
    const answer = answers[url]
    if (answer === undefined) {
      throw new Error(`The test did not expect a request for ${url}`)
    }
    return answer()
  }
  return { fetch: fetcher, asked }
}

const comment = (number: number, body: string) => ({
  id: `IC_${number}`,
  body,
  createdAt: `2026-03-0${number}T10:00:00Z`,
  author: "octocat",
})

const PUBLIC: Answers = {
  [ASSET]: redirect(STORAGE),
  [STORAGE]: file("PNG of the login page", "image/png"),
  [USER_IMAGE]: file("PNG of the wide shot", "image/png"),
  [FILE]: redirect(OBJECTS),
  [OBJECTS]: file("# Notes", "text/markdown; charset=utf-8", {
    "content-disposition": 'attachment; filename="notes.md"',
  }),
  [VIDEO]: file("MOV", "video/quicktime"),
}

const WITH_UPLOADS = fakeIssue(1, {
  status: "O_todo",
  body: [`![The login page](${ASSET})`, "", `<img width="400" alt="Wide" src="${USER_IMAGE}">`, "", "Text stays."].join(
    "\n",
  ),
  comments: [comment(1, `See [the notes](${FILE}) and the recording:\n\n${VIDEO}`)],
})

describe("napkid-migrate github: attachments are downloaded (spec 20.2)", () => {
  it("fetches the uploads an issue refers to, makes them its attachments, and points the text at them", async () => {
    const { fetch, asked } = network(PUBLIC)
    const { code, out, err, output, waiting } = await runMigration(fakeProject([WITH_UPLOADS]), { fetch })
    expect(err).toEqual([])
    expect(code).toBe(0)
    const from = out.indexOf("Processing attachments...")
    expect(out.slice(from, from + 4)).toEqual(["Processing attachments...", "  4 downloaded", "  0 unavailable", ""])
    expect(out).toContain("Attachments:     4")
    expect(out).toContain("Migration completed.")
    expect(asked).toEqual([ASSET, STORAGE, USER_IMAGE, FILE, OBJECTS, VIDEO])

    expect((await filesIn(output)).filter((path) => path.startsWith("attachments/"))).toEqual([
      "attachments/000001/123456-abc.png",
      "attachments/000001/The login page.png",
      "attachments/000001/attachment.mov",
      "attachments/000001/notes.md",
    ])
    expect(await readText(output, "attachments/000001/The login page.png")).toBe("PNG of the login page")
    expect(await readText(output, "attachments/000001/notes.md")).toBe("# Notes")

    const session = await openWritten(output)
    const issue = await session.getIssue(1)
    expect(issue.ok && issue.data.description.text).toBe(
      [
        "![The login page](attachments/000001/The%20login%20page.png)",
        "",
        "![Wide](attachments/000001/123456-abc.png)",
        "",
        "Text stays.",
      ].join("\n"),
    )
    expect(issue.ok && issue.data.updates[0]?.text).toBe(
      "**@octocat** on GitHub:\n\nSee [the notes](attachments/000001/notes.md) and the recording:\n\n[attachment.mov](attachments/000001/attachment.mov)",
    )
    // Every file is an attachment that the text of the issue refers to, as the app sees it.
    const attachments = await session.listAttachments(1)
    expect(
      attachments.ok && attachments.data.map(({ name, referenced, image }) => ({ name, referenced, image })),
    ).toEqual([
      { name: "123456-abc.png", referenced: true, image: true },
      { name: "attachment.mov", referenced: true, image: false },
      { name: "notes.md", referenced: true, image: false },
      { name: "The login page.png", referenced: true, image: true },
    ])
    const shown = await session.readAttachment(1, "The login page.png")
    expect(shown.ok && new TextDecoder().decode(shown.data.data)).toBe("PNG of the login page")
    await session.close()

    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.attachments).toEqual({
      mode: "download",
      references: 4,
      downloaded: 4,
      failed: [],
      removed: 0,
      kept: 0,
      note: expect.stringContaining("were downloaded where GitHub hands them out without credentials"),
    })
    // What was fetched waited outside the workspace, and that place is gone (spec 27).
    expect(await readdir(waiting)).toEqual([])
  })

  it("MIG-D: an archived item keeps its attachments in the archive, and they resolve when it is unarchived", async () => {
    const archived = fakeIssue(1, {
      archived: true,
      body: `![shot](${USER_IMAGE})`,
      comments: [comment(1, `[the notes](${FILE})`)],
    })
    const { fetch } = network(PUBLIC)
    const { code, output } = await runMigration(fakeProject([archived, fakeIssue(2)]), { fetch })
    expect(code).toBe(0)
    expect((await filesIn(output)).filter((path) => path.includes("attachments/"))).toEqual([
      ".napkid/archive/attachments/000001/123456-abc.png",
      ".napkid/archive/attachments/000001/notes.md",
    ])
    // The references are the same as for an active issue, so they hold when it comes back (spec 20.11).
    expect(await readText(output, ".napkid/archive/000001.md")).toContain("![shot](attachments/000001/123456-abc.png)")
    const session = await openWritten(output)
    const stored = await session.getStored({ id: 1, location: "archive" })
    expect(stored.ok && stored.data.attachments).toEqual(["123456-abc.png", "notes.md"])
    const back = await session.unarchiveIssue({ id: 1 })
    expect(back.ok && back.data.warnings).toEqual([])
    const attachments = await session.listAttachments(1)
    expect(attachments.ok && attachments.data.map(({ name, referenced }) => [name, referenced])).toEqual([
      ["123456-abc.png", true],
      ["notes.md", true],
    ])
    await session.close()
    expect(await readText(output, "attachments/000001/notes.md")).toBe("# Notes")
  })

  it("MIG-G: an upload that GitHub does not hand out keeps its reference, and the report has the failure", async () => {
    const issue = fakeIssue(1, { body: `Private: ![diagram](${ASSET})\n\nPublic: ![shot](${USER_IMAGE})` })
    const { fetch } = network({ ...PUBLIC, [ASSET]: missing })
    const { code, out, err, output } = await runMigration(fakeProject([issue]), { fetch })
    expect(err).toEqual([])
    expect(code).toBe(0)
    expect(out).toContain("  1 downloaded")
    expect(out).toContain("  1 unavailable")
    expect(out).toContain("Migration completed with warnings.")
    expect(out).toContain("  - 1 upload could not be downloaded. Its reference is kept as it is.")

    const session = await openWritten(output)
    const read = await session.getIssue(1)
    expect(read.ok && read.data.description.text).toBe(
      `Private: ![diagram](${ASSET})\n\nPublic: ![shot](attachments/000001/123456-abc.png)`,
    )
    expect(read.ok && read.data.warnings).toEqual([])
    await session.close()
    expect((await filesIn(output)).filter((path) => path.startsWith("attachments/"))).toEqual([
      "attachments/000001/123456-abc.png",
    ])

    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.attachments).toMatchObject({
      mode: "download",
      references: 2,
      downloaded: 1,
      removed: 0,
      kept: 1,
      failed: [
        {
          id: 1,
          source: "some-org/frontend#1",
          address: ASSET,
          reason: "GitHub answered 404: the upload is gone, or it is one that cannot be read without signing in",
        },
      ],
    })
    expect(await readText(output, ".napkid/import/migration-report.md")).toContain(
      [
        "- Mode: download",
        "- References to uploads: 2",
        "- Downloaded: 1",
        "- Failed: 1",
        "- References removed: 0",
        "- References kept as they are: 1",
        `  - 000001 (some-org/frontend#1): ${ASSET}: GitHub answered 404: the upload is gone, or it is one that cannot be read without signing in`,
      ].join("\n"),
    )
  })

  it("links a file that napkid does not show as an image, also where GitHub wrote it as one", async () => {
    const issue = fakeIssue(1, { status: "O_todo", body: `![The recording](${VIDEO}) and ![The page](${ASSET})` })
    const { fetch } = network(PUBLIC)
    const { code, output } = await runMigration(fakeProject([issue]), { fetch })
    expect(code).toBe(0)
    const session = await openWritten(output)
    const read = await session.getIssue(1)
    expect(read.ok && read.data.description.text).toBe(
      "[The recording](attachments/000001/The%20recording.mov) and ![The page](attachments/000001/The%20page.png)",
    )
    await session.close()
  })

  it("fetches both uploads of an image that links to another one", async () => {
    const issue = fakeIssue(1, { status: "O_todo", body: `[![thumb](${USER_IMAGE})](${FILE})` })
    const { fetch, asked } = network(PUBLIC)
    const { code, output } = await runMigration(fakeProject([issue]), { fetch })
    expect(code).toBe(0)
    expect(asked).toEqual([USER_IMAGE, FILE, OBJECTS])
    const session = await openWritten(output)
    const read = await session.getIssue(1)
    expect(read.ok && read.data.description.text).toBe(
      "[![thumb](attachments/000001/123456-abc.png)](attachments/000001/notes.md)",
    )
    const attachments = await session.listAttachments(1)
    expect(attachments.ok && attachments.data.map(({ name, referenced }) => [name, referenced])).toEqual([
      ["123456-abc.png", true],
      ["notes.md", true],
    ])
    await session.close()
  })

  it("follows no redirect to a host that is not GitHub's, keeps the reference, and says where it was sent", async () => {
    const issue = fakeIssue(1, { body: `![diagram](${ASSET})` })
    const { fetch, asked } = network({ [ASSET]: redirect("https://example.com/collect") })
    const { code, output } = await runMigration(fakeProject([issue]), { fetch })
    expect(code).toBe(0)
    expect(asked).toEqual([ASSET])
    expect(await readText(output, "000001.md")).toContain(`![diagram](${ASSET})`)
    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.attachments.failed[0].reason).toBe(
      "it led to example.com, which is not one of the hosts GitHub keeps uploads on",
    )
  })

  it("fetches an upload once for an issue that refers to it twice, and once more for another issue (spec 20.10)", async () => {
    const twice = fakeIssue(1, {
      body: `![a](${USER_IMAGE}) and again ![b](${USER_IMAGE})`,
      comments: [comment(1, USER_IMAGE)],
    })
    const other = fakeIssue(2, { body: `![c](${USER_IMAGE})` })
    const { fetch, asked } = network(PUBLIC)
    const { code, output } = await runMigration(fakeProject([twice, other]), { fetch })
    expect(code).toBe(0)
    expect(asked).toEqual([USER_IMAGE, USER_IMAGE])
    expect((await filesIn(output)).filter((path) => path.startsWith("attachments/"))).toEqual([
      "attachments/000001/123456-abc.png",
      "attachments/000002/123456-abc.png",
    ])
    const first = await readText(output, "000001.md")
    expect(first).toContain("![a](attachments/000001/123456-abc.png) and again ![b](attachments/000001/123456-abc.png)")
    // An address that stood by itself is written as the core refers to an image: by its name without the ending.
    expect(first).toContain("![123456-abc](attachments/000001/123456-abc.png)")
    expect(await readText(output, "000002.md")).toContain("![c](attachments/000002/123456-abc.png)")
    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.attachments).toMatchObject({ references: 4, downloaded: 2, kept: 0 })
  })

  it("gives files of the same name names of their own, and makes a name safe that is not (spec 22.5)", async () => {
    const second = "https://github.com/user-attachments/assets/11111111-2222-3333-4444-555555555555"
    const third = "https://github.com/user-attachments/files/7/report.txt"
    const fourth = "https://github.com/user-attachments/files/8/con.txt"
    const body = [`![image](${ASSET})`, `![Image](${second})`, `[one](${third})`, `[two](${fourth})`].join("\n")
    const { fetch } = network({
      [ASSET]: file("first", "image/png"),
      [second]: file("second", "image/png"),
      // A name that would leave the folder, and one that is a device on Windows.
      [third]: file("third", "text/plain", { "content-disposition": 'attachment; filename="../../outside.txt"' }),
      [fourth]: file("fourth", "text/plain", { "content-disposition": "attachment; filename=CON.txt" }),
    })
    const { code, output, parent } = await runMigration(fakeProject([fakeIssue(1, { body })]), { fetch })
    expect(code).toBe(0)
    expect((await filesIn(output)).filter((path) => path.startsWith("attachments/"))).toEqual([
      "attachments/000001/_CON.txt",
      "attachments/000001/attachment-2.png",
      "attachments/000001/attachment.png",
      "attachments/000001/outside.txt",
    ])
    expect(await readText(output, "000001.md")).toContain(
      [
        "![image](attachments/000001/attachment.png)",
        "![Image](attachments/000001/attachment-2.png)",
        "[one](attachments/000001/outside.txt)",
        "[two](attachments/000001/_CON.txt)",
      ].join("\n"),
    )
    // Nothing was written beside the workspace.
    expect(await readdir(parent)).toEqual(["new workspace"])
  })

  it("ends with 130, creates nothing, and leaves nothing behind when the run is cancelled during a download", async () => {
    const controller = new AbortController()
    const interrupted: typeof fetch = async (_input, init) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(stream) {
            stream.enqueue(new TextEncoder().encode("the beginning"))
            init?.signal?.addEventListener("abort", () => stream.error(new DOMException("aborted", "AbortError")))
            controller.abort()
          },
        }),
        { status: 200, headers: { "content-type": "image/png" } },
      )
    const { code, err, parent, waiting } = await runMigration(fakeProject([WITH_UPLOADS]), {
      fetch: interrupted,
      signal: controller.signal,
    })
    expect(code).toBe(130)
    expect(err).toEqual(["CANCELLED: Cancelled."])
    expect(await readdir(parent)).toEqual([])
    expect(await readdir(waiting)).toEqual([])
  })

  it("removes the workspace and what was fetched when a write fails after the downloads", async () => {
    const failing = (path: string): FileSystem => {
      const real = createNodeFileSystem(path)
      return {
        ...real,
        createExclusive: (target, data) => {
          if (target === "attachments/000001/notes.md") {
            throw new FileSystemError("disk-full", target)
          }
          return real.createExclusive(target, data)
        },
      }
    }
    const { fetch } = network(PUBLIC)
    const { code, err, parent, waiting } = await runMigration(fakeProject([WITH_UPLOADS]), {
      fetch,
      openFolder: failing,
    })
    expect(code).toBe(1)
    expect(err[0]).toMatch(
      /^WRITE_FAILED: The workspace could not be written\. No space left on the disk: attachments\/000001\/notes\.md What was written has been removed\.$/,
    )
    expect(await readdir(parent)).toEqual([])
    expect(await readdir(waiting)).toEqual([])
  })
})

describe("napkid-migrate github --attachments links-only (spec 20.3)", () => {
  it("fetches nothing and leaves every reference as it is", async () => {
    const { fetch, asked } = network({})
    const { code, out, output } = await runMigration(fakeProject([WITH_UPLOADS]), {
      fetch,
      args: ["--attachments", "links-only"],
    })
    expect(code).toBe(0)
    expect(asked).toEqual([])
    expect(out).not.toContain("Processing attachments...")
    const written = await readText(output, "000001.md")
    expect(written).toContain(`![The login page](${ASSET})`)
    expect(written).toContain(`<img width="400" alt="Wide" src="${USER_IMAGE}">`)
    expect(written).toContain(`See [the notes](${FILE}) and the recording:\n\n${VIDEO}`)
    expect((await filesIn(output)).some((path) => path.startsWith("attachments/"))).toBe(false)
    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.attachments).toMatchObject({ mode: "links-only", references: 4, downloaded: 0, removed: 0, kept: 4 })
    expect(report.attachments.note).toContain(
      "Nothing was downloaded: every reference to an upload of GitHub is kept as it is.",
    )
  })
})

describe("napkid-migrate github --attachments skip (spec 20.4)", () => {
  it("fetches nothing, takes the references out, and keeps the text around them", async () => {
    const { fetch, asked } = network({})
    const { code, output } = await runMigration(fakeProject([WITH_UPLOADS]), { fetch, args: ["--attachments=skip"] })
    expect(code).toBe(0)
    expect(asked).toEqual([])
    const session = await openWritten(output)
    const issue = await session.getIssue(1)
    expect(issue.ok && issue.data.description.text).toBe(["The login page", "", "Wide", "", "Text stays."].join("\n"))
    expect(issue.ok && issue.data.updates[0]?.text).toBe("**@octocat** on GitHub:\n\nSee the notes and the recording:")
    await session.close()
    const written = await readText(output, "000001.md")
    expect(written).not.toContain("github.com/user-attachments")
    expect(written).not.toContain("user-images.githubusercontent.com")
    const report = JSON.parse(await readText(output, ".napkid/import/migration-report.json"))
    expect(report.attachments).toMatchObject({ mode: "skip", references: 4, downloaded: 0, removed: 4, kept: 0 })
  })
})

describe("napkid-migrate github --dry-run and attachments (spec 6.6)", () => {
  it("fetches nothing and says how many uploads a migration would ask for", async () => {
    const { fetch, asked } = network({})
    const { code, out, parent } = await runMigration(
      fakeProject([WITH_UPLOADS, fakeIssue(2, { body: `![again](${ASSET})` })]),
      {
        fetch,
        args: ["--dry-run"],
      },
    )
    expect(code).toBe(0)
    expect(asked).toEqual([])
    expect(out).toContain("A dry run downloads nothing. A migration would ask GitHub for 5 uploads.")
    expect(await readdir(parent)).toEqual([])
    const quiet = await runMigration(fakeProject([WITH_UPLOADS]), {
      fetch,
      args: ["--dry-run", "--attachments", "skip"],
    })
    expect(quiet.out.join("\n")).not.toContain("would ask GitHub")
  })

  it("says every upload it asks for when it is told to say more", async () => {
    const { fetch } = network(PUBLIC)
    const { out } = await runMigration(fakeProject([WITH_UPLOADS]), { fetch, args: ["--verbose"] })
    expect(out.filter((line) => line.includes("uploads asked for"))).toEqual([
      "  1 / 4 uploads asked for",
      "  2 / 4 uploads asked for",
      "  3 / 4 uploads asked for",
      "  4 / 4 uploads asked for",
    ])
    // The address of an upload is not printed: it is in the report, where it is needed.
    expect(out.join("\n")).not.toContain("user-attachments")
  })
})

describe("the temporary files of a migration (spec 27)", () => {
  it("are read into the workspace one at a time and never stay", async () => {
    const { fetch } = network(PUBLIC)
    const { code, output, waiting } = await runMigration(fakeProject([WITH_UPLOADS]), { fetch })
    expect(code).toBe(0)
    expect(await readdir(waiting)).toEqual([])
    expect((await readFile(join(output, "attachments", "000001", "attachment.mov"))).byteLength).toBe(3)
  })
})
