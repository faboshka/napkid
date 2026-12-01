import { defaultWorkspaceConfig, type WorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { type CrashVariant, createFaultFileSystem } from "../persistence/fault-file-system"
import { contentHash } from "../persistence/hash"
import { createMemoryFileSystem, type MemoryFileSystem } from "../persistence/memory-file-system"
import { bytes, text } from "../test-support/bytes"
import { expectError, expectOk, readText, snapshot, testEnvironment } from "../test-support/workspace"
import { type PopulateIssue, type PopulateRequest, populateWorkspace } from "./populate"
import { inspectDirectory, openWorkspace } from "./workspace"

const CREATED = "2026-01-02T03:04:05Z"
const UPDATED = "2026-02-03T04:05:06Z"
/** The time of the test environment: when the workspace is written. */
const WRITTEN = "2026-11-12T09:00:00Z"

function configuration(change: (config: WorkspaceConfig) => WorkspaceConfig = (config) => config): WorkspaceConfig {
  const base = defaultWorkspaceConfig("Imported board")
  return change({ ...base, archiving: { automatic: { enabled: false, after_days: 30 } } })
}

function issue(id: number, more: Partial<PopulateIssue> = {}): PopulateIssue {
  return {
    id,
    title: `Issue ${id}`,
    status: "todo",
    priority: null,
    dueDate: null,
    tags: [],
    createdAt: CREATED,
    updatedAt: UPDATED,
    completedAt: null,
    archivedAt: null,
    description: "",
    updates: [],
    extra: {},
    attachments: [],
    ...more,
  }
}

const SOURCE = {
  repository: "some-org/frontend",
  issue_number: 153,
  url: "https://example.com/some-org/frontend/issues/153",
}

const RICH = issue(1, {
  title: 'First: with "quotes"',
  status: "in-progress",
  priority: "high",
  dueDate: "2026-12-01",
  tags: ["bug", "area: api"],
  description: "A description.\n\n```js\nconst code = 1\n```",
  updates: [
    { id: "IC_1", at: "2026-03-01T10:00:00Z", editedAt: null, attributes: [], text: "First comment." },
    {
      id: "IC_2",
      at: "2026-03-02T10:00:00Z",
      editedAt: "2026-03-03T11:30:00Z",
      attributes: [{ name: "author", value: "octocat" }],
      text: "**@octocat** on GitHub:\n\nSecond comment.",
    },
  ],
  extra: { github: SOURCE, imported: "yes" },
  attachments: [{ name: "shot.png", data: bytes("PNG") }],
})

async function populated(request: PopulateRequest) {
  const environment = testEnvironment()
  const fs = createMemoryFileSystem({ now: () => environment.now() })
  const result = await populateWorkspace(fs, environment, request)
  return { fs, environment, result }
}

async function opened(fs: MemoryFileSystem) {
  return expectOk(await openWorkspace(fs, testEnvironment({ idSeed: 500 })))
}

describe("populating a workspace (migrator spec 5.5)", () => {
  it("writes a whole workspace into an empty directory: issues, first revisions, attachments, archive, state, configuration", async () => {
    const archived = issue(3, {
      status: "done",
      completedAt: WRITTEN,
      archivedAt: WRITTEN,
      attachments: [{ name: "notes.txt", data: bytes("kept") }],
    })
    const { fs, result } = await populated({ config: configuration(), issues: [RICH, issue(2), archived] })
    expect(expectOk(result)).toEqual({ active: 2, archived: 1 })
    expect(Object.keys(await snapshot(fs))).toEqual([
      ".napkid/.gitignore",
      ".napkid/archive/000003.md",
      ".napkid/archive/attachments/000003/notes.txt",
      ".napkid/config-history/000001.json",
      ".napkid/config-history/000001.yaml",
      ".napkid/config.yaml",
      ".napkid/history/000001/000001.json",
      ".napkid/history/000001/000001.md",
      ".napkid/history/000002/000001.json",
      ".napkid/history/000002/000001.md",
      ".napkid/history/000003/000001.json",
      ".napkid/history/000003/000001.md",
      ".napkid/state.json",
      "000001.md",
      "000002.md",
      "attachments/000001/shot.png",
    ])
    expect(await readText(fs, ".napkid/.gitignore")).toBe("lock\nrecovery/\n")
    expect(await readText(fs, "attachments/000001/shot.png")).toBe("PNG")
    expect(await readText(fs, ".napkid/archive/attachments/000003/notes.txt")).toBe("kept")
  })

  it("writes an issue with the times, the updates, and the extra keys it is given", async () => {
    const { fs, result } = await populated({ config: configuration(), issues: [RICH] })
    expectOk(result)
    const file = await readText(fs, "000001.md")
    const [, frontmatter = "", body = ""] = file.split(/^---\n/m)
    expect(frontmatter).toBe(
      [
        "id: 1",
        'title: "First: with \\"quotes\\""',
        "status: in-progress",
        'rank: "V"',
        "priority: high",
        'due_date: "2026-12-01"',
        "tags:",
        "  - bug",
        '  - "area: api"',
        `created_at: "${CREATED}"`,
        `updated_at: "${UPDATED}"`,
        "github:",
        '  repository: "some-org/frontend"',
        "  issue_number: 153",
        '  url: "https://example.com/some-org/frontend/issues/153"',
        'imported: "yes"',
        "",
      ].join("\n"),
    )
    expect(body).toContain("A description.\n\n```js\nconst code = 1\n```\n")
    expect(body).toContain(
      [
        '<!-- napkid:update:start id="IC_1" at="2026-03-01T10:00:00Z" -->',
        "",
        "### 2026-03-01 10:00 UTC",
        "",
        "First comment.",
        "",
        "<!-- napkid:update:end -->",
      ].join("\n"),
    )
    expect(body).toContain(
      [
        '<!-- napkid:update:start id="IC_2" at="2026-03-02T10:00:00Z" edited_at="2026-03-03T11:30:00Z" author="octocat" -->',
        "",
        "### 2026-03-02 10:00 UTC (edited)",
        "",
        "**@octocat** on GitHub:",
        "",
        "Second comment.",
        "",
        "<!-- napkid:update:end -->",
      ].join("\n"),
    )
    expect(body.indexOf("IC_1")).toBeLessThan(body.indexOf("IC_2"))

    const session = await opened(fs)
    const detail = expectOk(await session.getIssue(1))
    expect(detail).toMatchObject({
      title: 'First: with "quotes"',
      status: "in-progress",
      priority: "high",
      dueDate: "2026-12-01",
      tags: ["bug", "area: api"],
      createdAt: CREATED,
      updatedAt: UPDATED,
      completedAt: null,
      warnings: [],
    })
    expect(detail.description.text).toBe("A description.\n\n```js\nconst code = 1\n```")
    expect(detail.updates.map(({ id, at, editedAt, text: said }) => ({ id, at, editedAt, said }))).toEqual([
      { id: "IC_1", at: "2026-03-01T10:00:00Z", editedAt: null, said: "First comment." },
      {
        id: "IC_2",
        at: "2026-03-02T10:00:00Z",
        editedAt: "2026-03-03T11:30:00Z",
        said: "**@octocat** on GitHub:\n\nSecond comment.",
      },
    ])
    await session.close()
  })

  it("opens like any workspace: no problem, no warning, the configuration it was given", async () => {
    const config = configuration((base) => ({
      ...base,
      fields: { ...base.fields, priority: { mode: "off", visibility: "details_only" } },
      statuses: {
        default: "inbox",
        options: [
          { id: "inbox", name: "Inbox", category: "active", color: "#8893A4" },
          { id: "shipped", name: "Shipped: yes", category: "completed", color: "#399C75" },
        ],
      },
    }))
    const issues = [issue(1, { status: "inbox" }), issue(2, { status: "shipped", completedAt: WRITTEN })]
    const { fs, result } = await populated({ config, issues })
    expectOk(result)
    const session = await opened(fs)
    expect(session.config()).toEqual(config)
    expect(session.problems()).toEqual([])
    expect(session.listActive().map(({ id, status, warnings }) => ({ id, status, warnings }))).toEqual([
      { id: 1, status: "inbox", warnings: [] },
      { id: 2, status: "shipped", warnings: [] },
    ])
    // Switched off as it was asked: an issue completed long ago stays where it is.
    expect(expectOk(await session.archiveCompleted({ unsaved: [] }))).toMatchObject({ archived: [] })
    expect(expectOk(await session.listConfigRevisions())).toHaveLength(1)
    await session.close()
  })

  it("INV-6: the first revision of every issue is its file, recorded as found at the time of writing", async () => {
    const archived = issue(2, { archivedAt: WRITTEN })
    const { fs, result } = await populated({ config: configuration(), issues: [RICH, archived] })
    expectOk(result)
    for (const [id, path] of [
      [1, "000001.md"],
      [2, ".napkid/archive/000002.md"],
    ] as const) {
      const file = await fs.readFile(path)
      const directory = `.napkid/history/${String(id).padStart(6, "0")}`
      expect(text(await fs.readFile(`${directory}/000001.md`))).toBe(text(file))
      expect(JSON.parse(await readText(fs, `${directory}/000001.json`))).toEqual({
        meta_version: 1,
        revision: 1,
        timestamp: WRITTEN,
        source: "external",
        events: [{ type: "issue_created" }],
        content_hash: contentHash(file),
      })
    }
    const session = await opened(fs)
    expect(expectOk(await session.listRevisions(1))).toEqual([
      { revision: 1, timestamp: WRITTEN, source: "external", events: [{ type: "issue_created" }], damaged: false },
    ])
    // The next change is the second revision: nothing is recorded in between for a file "found".
    const first = expectOk(await session.getIssue(1))
    expectOk(await session.applyChange(1, { type: "set-title", value: "Renamed", seen: first.title }))
    expect(expectOk(await session.listRevisions(1)).map((revision) => revision.revision)).toEqual([1, 2])
    await session.close()
  })

  it("INV-8: the next issue gets an ID behind the highest one, also when the highest is archived", async () => {
    const issues = [issue(1), issue(7, { archivedAt: WRITTEN }), issue(4)]
    const { fs, result } = await populated({ config: configuration(), issues })
    expectOk(result)
    expect(JSON.parse(await readText(fs, ".napkid/state.json"))).toMatchObject({ format: 1, next_id: 8 })
    const session = await opened(fs)
    expect(expectOk(await session.createIssue({ title: "New here" })).id).toBe(8)
    await session.close()
  })

  it("INV-2: the extra keys and the attributes of an update survive a change through the app, byte for byte", async () => {
    const { fs, result } = await populated({ config: configuration(), issues: [RICH] })
    expectOk(result)
    const session = await opened(fs)
    const before = expectOk(await session.getIssue(1))
    expectOk(await session.applyChange(1, { type: "set-title", value: "Renamed", seen: before.title }))
    expectOk(
      await session.applyChange(1, { type: "set-description", text: "Other text.", baseHash: before.description.hash }),
    )
    expectOk(await session.applyChange(1, { type: "add-update", text: "Said in the app." }))
    await session.close()
    const file = await readText(fs, "000001.md")
    expect(file).toContain(
      'github:\n  repository: "some-org/frontend"\n  issue_number: 153\n  url: "https://example.com/some-org/frontend/issues/153"\nimported: "yes"\n',
    )
    expect(file).toContain('edited_at="2026-03-03T11:30:00Z" author="octocat" -->')
  })

  it("gives the issues of a column ranks in the order they are given, with room between them", async () => {
    const issues = [issue(5), issue(2), issue(9, { status: "done", completedAt: WRITTEN }), issue(1), issue(3)]
    const { fs, result } = await populated({ config: configuration(), issues })
    expectOk(result)
    const session = await opened(fs)
    const todo = session.listActive().filter((one) => one.status === "todo")
    expect(todo.map((one) => one.id)).toEqual([5, 2, 1, 3])
    const ranks = todo.map((one) => one.rank ?? "")
    expect([...ranks].sort()).toEqual(ranks)
    expect(new Set(ranks).size).toBe(4)
    // Each column is spread by itself: the only issue of another column stands where a first issue stands.
    expect(session.listActive().find((one) => one.id === 9)?.rank).toBe("V")
    // An issue can be put between any two neighbors without touching another one.
    const seen = { status: "todo", rank: ranks[3] ?? null }
    const moved = expectOk(await session.moveIssue(3, { status: "todo", previousId: 5, nextId: 2, seen }))
    expect(moved.rank !== null && moved.rank > (ranks[0] ?? "") && moved.rank < (ranks[1] ?? "")).toBe(true)
    await session.close()
  })

  it("puts an archived issue into the archive with its attachments, from where it comes back like any other (spec 8.8)", async () => {
    const archived = issue(2, {
      status: "done",
      completedAt: WRITTEN,
      archivedAt: WRITTEN,
      updates: [{ id: "IC_9", at: "2026-03-01T10:00:00Z", editedAt: null, attributes: [], text: "Said then." }],
      attachments: [{ name: "notes.txt", data: bytes("kept") }],
    })
    const { fs, result } = await populated({ config: configuration(), issues: [issue(1), archived] })
    expectOk(result)
    const session = await opened(fs)
    expect(session.listActive().map((one) => one.id)).toEqual([1])
    expect(expectOk(await session.listStored("archive"))).toEqual([
      {
        id: 2,
        name: "000002.md",
        title: "Issue 2",
        status: "done",
        archivedAt: WRITTEN,
        trashedAt: null,
        problem: null,
      },
    ])
    const stored = expectOk(await session.getStored({ id: 2, location: "archive" }))
    expect(stored).toMatchObject({ attachments: ["notes.txt"], revisions: 1, issue: { warnings: [] } })
    const back = expectOk(await session.unarchiveIssue({ id: 2 }))
    expect(back).toMatchObject({ id: 2, status: "done", archivedAt: null, warnings: [] })
    expect(back.updates.map((update) => update.text)).toEqual(["Said then."])
    expect(await readText(fs, "attachments/000002/notes.txt")).toBe("kept")
    await session.close()
  })

  it("reads the content of an attachment when it writes it: one at a time, in order, and never for a request it refuses", async () => {
    const read: string[] = []
    const later = (name: string) => ({
      name,
      data: async () => {
        read.push(name)
        return bytes(`content of ${name}`)
      },
    })
    const issues = [
      issue(1, { attachments: [later("a.txt"), { name: "plain.txt", data: bytes("at hand") }, later("b.txt")] }),
      issue(2, { archivedAt: WRITTEN, attachments: [later("c.txt")] }),
    ]
    const { fs, result } = await populated({ config: configuration(), issues })
    expectOk(result)
    expect(read).toEqual(["a.txt", "b.txt", "c.txt"])
    expect(await readText(fs, "attachments/000001/a.txt")).toBe("content of a.txt")
    expect(await readText(fs, "attachments/000001/plain.txt")).toBe("at hand")
    expect(await readText(fs, ".napkid/archive/attachments/000002/c.txt")).toBe("content of c.txt")

    read.length = 0
    const refused = await populated({
      config: configuration(),
      issues: [issue(1, { attachments: [later("a.txt")] }), issue(2, { status: "nowhere" })],
    })
    expectError(refused.result, "VALIDATION_ERROR")
    expect(read).toEqual([])
  })

  it("fails, with the name of the attachment, when its content cannot be read, and the folder is no workspace", async () => {
    const gone = {
      name: "gone.png",
      data: async (): Promise<Uint8Array> => {
        throw new Error("the temporary file is not there")
      },
    }
    const { fs, result } = await populated({ config: configuration(), issues: [issue(1, { attachments: [gone] })] })
    expect(expectError(result, "INTERNAL_ERROR").message).toBe(
      'The attachment "gone.png" of issue 1 could not be read when it was to be written.',
    )
    expect(expectOk(await inspectDirectory(fs)).workspace).toBe(false)
  })

  it("INV-12: writes no path of the machine and nothing that depends on it", async () => {
    const { fs, result } = await populated({ config: configuration(), issues: [RICH] })
    expectOk(result)
    for (const [path, content] of Object.entries(await snapshot(fs))) {
      expect(content, path).not.toMatch(/test-host|\/Users\/|[A-Z]:\\/)
    }
  })
})

describe("populating a workspace: what it refuses, before it writes anything", () => {
  const refused = async (request: PopulateRequest, code = "VALIDATION_ERROR") => {
    const { fs, result } = await populated(request)
    const error = expectError(result, code)
    expect(await fs.list("")).toEqual([])
    return error.message
  }

  it("a directory that is not empty, and leaves it as it is", async () => {
    const environment = testEnvironment()
    const fs = createMemoryFileSystem()
    await fs.createExclusive("notes.txt", bytes("mine"))
    const result = await populateWorkspace(fs, environment, { config: configuration(), issues: [issue(1)] })
    expect(expectError(result, "VALIDATION_ERROR").message).toBe(
      "A workspace is written into an empty folder only. This one holds something already.",
    )
    expect(await snapshot(fs)).toEqual({ "notes.txt": "mine" })
  })

  it("a configuration that is not valid", async () => {
    const config = configuration((base) => ({ ...base, statuses: { ...base.statuses, default: "nowhere" } }))
    expect(await refused({ config, issues: [] })).toContain("configuration")
  })

  it("an ID that is not one, or that two issues share", async () => {
    expect(await refused({ config: configuration(), issues: [issue(0)] })).toBe(
      "An issue ID is a whole number of 1 or more: 0.",
    )
    expect(await refused({ config: configuration(), issues: [issue(2), issue(3), issue(2)] })).toBe(
      "Issue 2 is given more than once.",
    )
  })

  it("a status the configuration does not have", async () => {
    expect(await refused({ config: configuration(), issues: [issue(1, { status: "shipped" })] })).toBe(
      'Issue 1: "shipped" is not a status of the configuration.',
    )
  })

  it("anything that would be a warning on the board: an unknown priority, a completed status without its time, a title that is too long", async () => {
    const cases: [Partial<PopulateIssue>, string][] = [
      [{ priority: "p9" }, 'Issue 1: The priority "p9" is not one of the priorities of this workspace.'],
      [{ status: "done" }, "Issue 1: The status is a completed one, but no completion time is recorded."],
      [{ completedAt: WRITTEN }, "Issue 1: A completion time is recorded, but the status is not a completed one."],
      [{ title: "x".repeat(201) }, "Issue 1: The title must be one line of at most 200 characters."],
    ]
    for (const [more, message] of cases) {
      expect(await refused({ config: configuration(), issues: [issue(1, more)] })).toBe(message)
    }
  })

  it("a value that does not survive being read back: a date that is none, a time with an offset, a tag with a comma", async () => {
    for (const more of [
      { dueDate: "2026-02-30" },
      { createdAt: "2026-01-02T03:04:05+01:00" },
      { updatedAt: "yesterday" },
      { tags: ["a, b"] },
      { title: "   " },
    ] satisfies Partial<PopulateIssue>[]) {
      expect(await refused({ config: configuration(), issues: [issue(1, more)] }), JSON.stringify(more)).toMatch(
        /^Issue 1: /,
      )
    }
  })

  it("W4: a description or an update with a code fence that is never closed, or with a line that is a marker", async () => {
    const update = (said: string) => [{ id: "U1", at: CREATED, editedAt: null, attributes: [], text: said }]
    const cases: Partial<PopulateIssue>[] = [
      { description: "text\n```\nnever closed" },
      { description: "<!-- napkid:updates:start -->" },
      { updates: update("~~~\nnever closed") },
      { updates: update("<!-- napkid:update:end -->") },
    ]
    for (const more of cases) {
      const message = await refused({ config: configuration(), issues: [issue(1, more)] }, "INVALID_MARKDOWN")
      expect(message, JSON.stringify(more)).toMatch(/^Issue 1: The (description|update) cannot be saved\. /)
    }
  })

  it("an update without a usable ID or time, a second one of the same ID, and an attribute that is napkid's own or not one", async () => {
    const update = (more: object) => ({ id: "U1", at: CREATED, editedAt: null, attributes: [], text: "Said.", ...more })
    const cases: [object[], RegExp][] = [
      [[update({ id: 'U"1' })], /^Issue 1: an update needs an ID without a double quote or a line break\.$/],
      [[update({ id: "" })], /^Issue 1: an update needs an ID/],
      [[update({}), update({})], /^Issue 1: the update "U1" is given more than once\.$/],
      [[update({ at: "2026-03-01" })], /^Issue 1: the update "U1" needs a time such as 2026-11-12T09:00:00Z\.$/],
      [[update({ editedAt: "soon" })], /^Issue 1: the update "U1" needs a time/],
      [[update({ attributes: [{ name: "at", value: "x" }] })], /^Issue 1: "at" is not a name for a further attribute/],
      [[update({ attributes: [{ name: "two words", value: "x" }] })], /^Issue 1: "two words" is not a name/],
      [[update({ attributes: [{ name: "author", value: 'a"b' }] })], /^Issue 1: the attribute "author" holds/],
    ]
    for (const [updates, message] of cases) {
      const given = issue(1, { updates: updates as PopulateIssue["updates"] })
      expect(await refused({ config: configuration(), issues: [given] })).toMatch(message)
    }
  })

  it("an extra key that is one of napkid's own, or that is not a plain name", async () => {
    for (const key of ["status", "archived_at", "Two Words", "with: colon", ""]) {
      const message = await refused({ config: configuration(), issues: [issue(1, { extra: { [key]: "x" } })] })
      expect(message, key).toBe(`Issue 1: "${key}" cannot be an extra key of the frontmatter.`)
    }
    const nested = issue(1, { extra: { github: { "bad key": "x" } } })
    expect(await refused({ config: configuration(), issues: [nested] })).toBe(
      'Issue 1: "bad key" cannot be an extra key of the frontmatter.',
    )
  })

  it("INV-10: an attachment whose name is not safe on every system, leaves its folder, or is taken", async () => {
    for (const names of [["../escape.txt"], ["a/b.txt"], ["CON.txt"], ["trailing."], ["Shot.png", "shot.PNG"], [""]]) {
      const attachments = names.map((name) => ({ name, data: bytes("x") }))
      const message = await refused({ config: configuration(), issues: [issue(1, { attachments })] })
      expect(message, names.join()).toMatch(/^Issue 1: the attachment ".*" needs a name that is safe/)
    }
  })

  it("an archived issue without the time it was archived at is not a thing: the time decides where an issue goes", async () => {
    const { fs, result } = await populated({ config: configuration(), issues: [issue(1, { archivedAt: null })] })
    expect(expectOk(result)).toEqual({ active: 1, archived: 0 })
    expect((await fs.stat("000001.md"))?.kind).toBe("file")
  })
})

describe("populating a workspace: interrupted", () => {
  const VARIANTS: CrashVariant[] = ["before", "partial", "after"]
  const request: PopulateRequest = {
    config: configuration(),
    issues: [RICH, issue(2, { archivedAt: WRITTEN, attachments: [{ name: "a.txt", data: bytes("a") }] })],
  }

  it("INV-5: cut off at any point, the folder is no workspace yet or the whole one", async () => {
    const complete = createMemoryFileSystem()
    const counting = createFaultFileSystem(complete)
    expectOk(await populateWorkspace(counting, testEnvironment(), request))
    const whole = await snapshot(complete)
    expect(counting.mutations).toBeGreaterThan(15)

    let unfinished = 0
    for (let mutation = 0; mutation < counting.mutations; mutation += 1) {
      for (const variant of VARIANTS) {
        const label = `crash ${variant} mutating call ${mutation}`
        const inner = createMemoryFileSystem()
        const fs = createFaultFileSystem(inner, { crash: { mutation, variant } })
        await populateWorkspace(fs, testEnvironment(), request).catch(() => undefined)
        expect(fs.crashed, label).toBe(true)
        const inspection = expectOk(await inspectDirectory(inner))
        if (!inspection.workspace) {
          unfinished += 1
          expectError(await openWorkspace(inner, testEnvironment({ idSeed: 900 })), "WORKSPACE_NOT_FOUND")
          continue
        }
        // The configuration is there: then every issue is, and opening completes what was left to do.
        const session = expectOk(await openWorkspace(inner, testEnvironment({ idSeed: 900 })))
        expect(session.problems(), label).toEqual([])
        expect(
          session.listActive().map((one) => one.id),
          label,
        ).toEqual([1])
        expect(
          expectOk(await session.listStored("archive")).map((one) => one.id),
          label,
        ).toEqual([2])
        await session.close()
        const after = await snapshot(inner)
        for (const path of ["000001.md", ".napkid/archive/000002.md", ".napkid/config.yaml", ".napkid/state.json"]) {
          expect(after[path], `${label}: ${path}`).toBe(whole[path])
        }
      }
    }
    expect(unfinished).toBeGreaterThan(40)
  })

  it("a write that fails ends it with the reason, and the folder is no workspace", async () => {
    const inner = createMemoryFileSystem()
    const fs = createFaultFileSystem(inner, {
      failures: [{ operation: "createExclusive", path: "000001.md", reason: "disk-full" }],
    })
    expectError(await populateWorkspace(fs, testEnvironment(), request), "DISK_FULL")
    expect(expectOk(await inspectDirectory(inner)).workspace).toBe(false)
  })
})
