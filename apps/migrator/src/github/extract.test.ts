import { describe, expect, it } from "vitest"
import {
  type FakeComment,
  type FakeItem,
  type FakeOptions,
  type FakeProject,
  type FakeValue,
  fakeGitHub,
} from "../test-support/fake-github.ts"
import { rejectionOf } from "../test-support/failures.ts"
import { output } from "../test-support/runner.ts"
import { type ExtractionContext, extractProject } from "./extract.ts"
import { createGh, isReadOnlyInvocation } from "./gh.ts"
import { DEFAULT_RETRY } from "./graphql.ts"
import { parseProjectUrl } from "./project-url.ts"
import { QUERIES } from "./queries.ts"

const STATUS = {
  id: "F_status",
  name: "Status",
  dataType: "SINGLE_SELECT",
  options: [
    { id: "O_todo", name: "Todo", color: "GRAY" },
    { id: "O_done", name: "Done", color: "GREEN" },
  ],
}
const DUE = { id: "F_due", name: "Target date", dataType: "DATE" }
const TITLE = { id: "F_title", name: "Title", dataType: "TITLE" }

function comment(number: number, more: Partial<FakeComment> = {}): FakeComment {
  return {
    id: `IC_${number}`,
    body: `Comment ${number}`,
    createdAt: "2026-03-01T10:00:00Z",
    author: "octocat",
    ...more,
  }
}

function issueItem(number: number, more: { repository?: string; comments?: FakeComment[]; labels?: string[] } = {}) {
  const repository = more.repository ?? "some-org/frontend"
  return {
    id: `PVTI_${repository}_${number}`,
    content: {
      kind: "issue",
      id: `I_${repository}_${number}`,
      repository,
      number,
      title: `Issue ${number}`,
      body: `Body of ${number}`,
      author: "octocat",
      labels: more.labels ?? [],
      comments: more.comments ?? [],
    },
  } as const satisfies FakeItem
}

function projectOf(items: readonly FakeItem[], more: Partial<FakeProject> = {}): FakeProject {
  return {
    ownerType: "organization",
    owner: "some-org",
    number: 12,
    id: "PVT_1",
    title: "Project Alpha",
    fields: [TITLE, STATUS, DUE],
    items,
    ...more,
  }
}

function extraction(project: FakeProject, options: FakeOptions = {}) {
  const github = fakeGitHub(project, options)
  const progress: [number, number][] = []
  const pauses: number[] = []
  const context: ExtractionContext = {
    gh: createGh(github.runner),
    retry: DEFAULT_RETRY,
    sleep: async (milliseconds) => {
      pauses.push(milliseconds)
    },
    onItems: (read, total) => progress.push([read, total]),
  }
  const reference = parseProjectUrl(
    `https://github.com/${project.ownerType === "user" ? "users" : "orgs"}/${project.owner}/projects/${project.number}`,
  )
  return { github, progress, pauses, run: () => extractProject(context, reference) }
}

const names = (requests: readonly { name: string }[]) => requests.map((request) => request.name)

describe("extractProject", () => {
  it("MIG-A: reads the project, its fields, and its items as they are on GitHub", async () => {
    const values: FakeValue[] = [
      { kind: "text" },
      { kind: "single-select", fieldId: "F_status", optionId: "O_done" },
      { kind: "date", fieldId: "F_due", date: "2026-12-01" },
    ]
    const edited = comment(2, { lastEditedAt: "2026-03-02T11:00:00Z", author: "hubot" })
    const first = issueItem(153, { labels: ["bug", "area: api"], comments: [comment(1), edited] })
    const draft: FakeItem = {
      id: "PVTI_draft",
      archived: true,
      values: [{ kind: "single-select", fieldId: "F_status", optionId: "O_todo" }],
      content: { kind: "draft", id: "DI_1", title: "A draft", body: "", creator: "octocat" },
    }
    const { github, progress, run } = extraction(projectOf([{ ...first, values }, draft]))

    expect(await run()).toEqual({
      id: "PVT_1",
      number: 12,
      title: "Project Alpha",
      url: "https://github.com/orgs/some-org/projects/12",
      owner: { type: "organization", login: "some-org" },
      fields: [
        { id: "F_title", name: "Title", dataType: "TITLE", options: null },
        { ...STATUS },
        { id: "F_due", name: "Target date", dataType: "DATE", options: null },
      ],
      items: [
        {
          projectItemId: "PVTI_some-org/frontend_153",
          archived: false,
          title: "Issue 153",
          body: "Body of 153",
          createdAt: "2026-01-02T03:04:05Z",
          updatedAt: "2026-02-03T04:05:06Z",
          labels: ["bug", "area: api"],
          comments: [
            {
              id: "IC_1",
              body: "Comment 1",
              createdAt: "2026-03-01T10:00:00Z",
              lastEditedAt: null,
              author: "octocat",
              url: "https://github.com/comment/IC_1",
            },
            {
              id: "IC_2",
              body: "Comment 2",
              createdAt: "2026-03-01T10:00:00Z",
              lastEditedAt: "2026-03-02T11:00:00Z",
              author: "hubot",
              url: "https://github.com/comment/IC_2",
            },
          ],
          fieldValues: [
            { kind: "single-select", fieldId: "F_status", optionId: "O_done" },
            { kind: "date", fieldId: "F_due", date: "2026-12-01" },
          ],
          source: {
            kind: "issue",
            repository: "some-org/frontend",
            number: 153,
            nodeId: "I_some-org/frontend_153",
            url: "https://github.com/some-org/frontend/issues/153",
            author: "octocat",
          },
        },
        {
          projectItemId: "PVTI_draft",
          archived: true,
          title: "A draft",
          body: "",
          createdAt: "2026-01-02T03:04:05Z",
          updatedAt: "2026-02-03T04:05:06Z",
          labels: [],
          comments: [],
          fieldValues: [{ kind: "single-select", fieldId: "F_status", optionId: "O_todo" }],
          source: { kind: "draft", draftIssueId: "DI_1", author: "octocat" },
        },
      ],
      skipped: [],
      usage: { requests: 3, cost: 3, remaining: 4997 },
    })
    expect(github.requests).toEqual([
      { name: "ProjectOfOrganization", variables: { login: "some-org", number: "12" } },
      { name: "ProjectFields", variables: { project: "PVT_1" } },
      { name: "ProjectItems", variables: { project: "PVT_1" } },
    ])
    expect(progress).toEqual([[2, 2]])
  })

  it("asks for the project of a user where the address names a user", async () => {
    const { github, run } = extraction(projectOf([], { ownerType: "user", owner: "octocat", number: 3 }))
    const project = await run()
    expect(project.owner).toEqual({ type: "user", login: "octocat" })
    expect(project.url).toBe("https://github.com/users/octocat/projects/3")
    expect(project.items).toEqual([])
    expect(github.requests[0]).toEqual({ name: "ProjectOfUser", variables: { login: "octocat", number: "3" } })
  })

  it("reads the archived items too: GitHub lists and counts them only for a query that asks for them (spec 8.2, 19.2)", async () => {
    const items: FakeItem[] = [
      { ...issueItem(1, { comments: [comment(1)] }), archived: true },
      issueItem(2),
      { ...issueItem(3), archived: true },
    ]
    const { progress, run } = extraction(projectOf(items), { pageSize: 2 })
    const project = await run()
    expect(project.items.map((item) => [item.title, item.archived])).toEqual([
      ["Issue 1", true],
      ["Issue 2", false],
      ["Issue 3", true],
    ])
    expect(project.items[0]?.comments).toHaveLength(1)
    expect(progress).toEqual([
      [2, 3],
      [3, 3],
    ])
  })

  it("MIG read-only: starts gh for nothing but its queries (spec 28.5)", async () => {
    const many = [comment(1), comment(2), comment(3)]
    const item = issueItem(1, { comments: many, labels: ["a", "b", "c"] })
    const { github, run } = extraction(projectOf([item, issueItem(2), issueItem(3)]), { pageSize: 2 })
    await run()
    expect(github.calls.length).toBeGreaterThan(5)
    for (const args of github.calls) {
      expect(isReadOnlyInvocation(args)).toBe(true)
    }
    const sent = new Set(github.calls.map((args) => args[5]))
    const known = new Set(Object.values(QUERIES).map((document) => `query=${document.text}`))
    expect([...sent].every((query) => query !== undefined && known.has(query))).toBe(true)
  })

  it("MIG-B: keeps issues of the same number in different repositories apart", async () => {
    const items = [
      issueItem(42, { repository: "some-org/frontend" }),
      issueItem(42, { repository: "some-org/backend" }),
    ]
    const project = await extraction(projectOf(items)).run()
    expect(project.items.map((item) => item.source)).toEqual([
      expect.objectContaining({ repository: "some-org/frontend", number: 42 }),
      expect.objectContaining({ repository: "some-org/backend", number: 42 }),
    ])
    expect(new Set(project.items.map((item) => item.projectItemId)).size).toBe(2)
  })

  it("MIG-H: reads every page of the items, and of everything inside an item", async () => {
    const values: FakeValue[] = [
      { kind: "text" },
      { kind: "text" },
      { kind: "single-select", fieldId: "F_status", optionId: "O_todo" },
      { kind: "text" },
      { kind: "date", fieldId: "F_due", date: "2026-12-01" },
    ]
    const comments = [1, 2, 3, 4, 5].map((number) => comment(number))
    const busy = { ...issueItem(1, { comments, labels: ["a", "b", "c", "d", "e"] }), values }
    const others = [2, 3, 4, 5, 6, 7].map((number) => issueItem(number))
    const { github, progress, run } = extraction(projectOf([busy, ...others]), { pageSize: 2 })

    const project = await run()
    expect(project.items.map((item) => item.title)).toEqual([1, 2, 3, 4, 5, 6, 7].map((number) => `Issue ${number}`))
    const [first] = project.items
    expect(first?.comments.map((one) => one.id)).toEqual(["IC_1", "IC_2", "IC_3", "IC_4", "IC_5"])
    expect(first?.labels).toEqual(["a", "b", "c", "d", "e"])
    expect(first?.fieldValues).toEqual([
      { kind: "single-select", fieldId: "F_status", optionId: "O_todo" },
      { kind: "date", fieldId: "F_due", date: "2026-12-01" },
    ])
    expect(names(github.requests)).toEqual([
      "ProjectOfOrganization",
      "ProjectFields",
      "ProjectFields",
      "ProjectItems",
      "ItemFieldValues",
      "ItemFieldValues",
      "IssueLabels",
      "IssueLabels",
      "IssueComments",
      "IssueComments",
      "ProjectItems",
      "ProjectItems",
      "ProjectItems",
    ])
    expect(github.requests.filter((request) => request.name === "IssueComments")).toEqual([
      { name: "IssueComments", variables: { issue: "I_some-org/frontend_1", cursor: "2" } },
      { name: "IssueComments", variables: { issue: "I_some-org/frontend_1", cursor: "4" } },
    ])
    expect(progress).toEqual([
      [2, 7],
      [4, 7],
      [6, 7],
      [7, 7],
    ])
    expect(project.usage).toEqual({ requests: 13, cost: 13, remaining: 4987 })
  })

  it("MIG-H: an item, a comment, a label, or a value that comes twice is kept once (spec 15.3)", async () => {
    const values: FakeValue[] = [
      { kind: "single-select", fieldId: "F_status", optionId: "O_todo" },
      { kind: "single-select", fieldId: "F_status", optionId: "O_done" },
    ]
    const comments = [comment(1), comment(2), comment(1)]
    const first = { ...issueItem(1, { comments, labels: ["bug", "bug", "api"] }), values }
    const { progress, run } = extraction(projectOf([first, issueItem(2), first]), { pageSize: 2 })

    const project = await run()
    expect(project.items.map((item) => item.title)).toEqual(["Issue 1", "Issue 2"])
    expect(project.items[0]?.comments.map((one) => one.id)).toEqual(["IC_1", "IC_2"])
    expect(project.items[0]?.labels).toEqual(["bug", "api"])
    expect(project.items[0]?.fieldValues).toEqual([{ kind: "single-select", fieldId: "F_status", optionId: "O_todo" }])
    expect(progress).toEqual([
      [2, 2],
      [2, 2],
    ])
  })

  it("leaves out what a field value does not say, and what is not a status or a date", async () => {
    const values: FakeValue[] = [
      { kind: "single-select", fieldId: "F_status", optionId: null },
      { kind: "date", fieldId: "F_due", date: null },
      { kind: "text" },
    ]
    const project = await extraction(projectOf([{ ...issueItem(1), values }])).run()
    expect(project.items[0]?.fieldValues).toEqual([])
  })

  it("keeps an author that GitHub no longer knows as none, never as somebody", async () => {
    const orphan: FakeItem = {
      id: "PVTI_1",
      content: {
        kind: "issue",
        id: "I_1",
        repository: "some-org/frontend",
        number: 1,
        title: "Issue",
        body: "",
        labels: [],
        comments: [{ id: "IC_1", body: "Text", createdAt: "2026-03-01T10:00:00Z" }],
      },
    }
    const draft: FakeItem = { id: "PVTI_2", content: { kind: "draft", id: "DI_2", title: "Draft", body: "" } }
    const project = await extraction(projectOf([orphan, draft])).run()
    expect(project.items.map((item) => item.source.author)).toEqual([null, null])
    expect(project.items[0]?.comments[0]?.author).toBeNull()
  })

  it("skips pull requests, hidden items, and kinds it does not know, and says why (spec 9.3, 9.4)", async () => {
    const items: FakeItem[] = [
      issueItem(1),
      { id: "PVTI_pr", content: { kind: "pull-request", id: "PR_1", repository: "some-org/frontend", number: 9 } },
      { id: "PVTI_hidden", archived: true, content: null },
      { id: "PVTI_new", content: { kind: "other", typename: "Discussion" } },
      issueItem(2),
    ]
    const { progress, run } = extraction(projectOf(items))
    const project = await run()
    expect(project.items.map((item) => item.title)).toEqual(["Issue 1", "Issue 2"])
    expect(project.skipped).toEqual([
      {
        projectItemId: "PVTI_pr",
        archived: false,
        reason: "pull-request",
        detail: "https://github.com/some-org/frontend/pull/9",
      },
      {
        projectItemId: "PVTI_hidden",
        archived: true,
        reason: "inaccessible",
        detail: "GitHub does not show this item to the signed-in account.",
      },
      { projectItemId: "PVTI_new", archived: false, reason: "unsupported", detail: "Discussion" },
    ])
    expect(progress).toEqual([[5, 5]])
  })

  it("skips an item that GitHub answers with an error, with what GitHub said (spec 8.6)", async () => {
    const hidden = issueItem(2)
    const message = "Resource protected by organization SAML enforcement."
    const { run } = extraction(projectOf([issueItem(1), hidden, issueItem(3)]), {
      pageSize: 2,
      unreadable: { [hidden.id]: message },
    })
    const project = await run()
    expect(project.items.map((item) => item.title)).toEqual(["Issue 1", "Issue 3"])
    expect(project.skipped).toEqual([
      { projectItemId: hidden.id, archived: false, reason: "inaccessible", detail: message },
    ])
  })

  it("skips an item of which a part came with an error: it is not imported as if it were whole", async () => {
    const damaged = issueItem(2, { comments: [comment(1)] })
    const message = "Something went wrong while executing your query."
    const { run } = extraction(projectOf([issueItem(1), damaged]), { damaged: { [damaged.id]: message } })
    const project = await run()
    expect(project.items.map((item) => item.title)).toEqual(["Issue 1"])
    expect(project.skipped).toEqual([
      { projectItemId: damaged.id, archived: false, reason: "inaccessible", detail: message },
    ])
  })

  it("says that the project is not there, or not for this account", async () => {
    const elsewhere = extraction(projectOf([]), {
      respond: (request) =>
        request.name === "ProjectOfOrganization"
          ? output(JSON.stringify({ data: { rateLimit: null, owner: { projectV2: null } } }))
          : null,
    })
    const failure = await rejectionOf(elsewhere.run())
    expect(failure.code).toBe("PROJECT_NOT_FOUND")
    expect(failure.message).toContain("https://github.com/orgs/some-org/projects/12")

    const github = fakeGitHub(projectOf([]))
    const context: ExtractionContext = {
      gh: createGh(github.runner),
      retry: DEFAULT_RETRY,
      sleep: async () => {},
      onItems: () => {},
    }
    const other = parseProjectUrl("https://github.com/users/some-org/projects/12")
    expect((await rejectionOf(extractProject(context, other))).code).toBe("PROJECT_NOT_FOUND")
  })

  it("does not take a project with an error beside it for the whole project", async () => {
    const data = {
      rateLimit: null,
      owner: { projectV2: { id: "PVT_1", number: 12, title: "T", url: "https://x", items: { totalCount: 0 } } },
    }
    const { run } = extraction(projectOf([]), {
      respond: (request) =>
        request.name === "ProjectOfOrganization"
          ? output(JSON.stringify({ data, errors: [{ message: "Something is missing." }] }), 1)
          : null,
    })
    const failure = await rejectionOf(run())
    expect(failure.code).toBe("EXTRACTION_INCOMPLETE")
    expect(failure.message).toBe("The project could not be read completely: Something is missing.")
  })

  it("tolerates a session that is not told what its requests cost", async () => {
    const project = await extraction(projectOf([issueItem(1)]), { cost: null }).run()
    expect(project.usage).toEqual({ requests: 3, cost: null, remaining: null })
  })

  it("tries again when GitHub does not answer, and reads on", async () => {
    const { pauses, run } = extraction(projectOf([issueItem(1)]), {
      respond: (request, count) =>
        request.name === "ProjectItems" && count === 1 ? output("", 1, "gh: (HTTP 502)\n") : null,
    })
    expect((await run()).items).toHaveLength(1)
    expect(pauses).toEqual([1_000])
  })
})

describe("extractProject: nothing that is cut short is taken for the whole (spec 8.4, 24.3)", () => {
  const page = (nodes: unknown[], hasNextPage: boolean, endCursor: string | null) => ({
    pageInfo: { hasNextPage, endCursor },
    nodes,
  })
  const answerTo = (name: string, when: number, body: unknown, exitCode = 0): FakeOptions => ({
    pageSize: 2,
    respond: (request, count) =>
      request.name === name && count === when ? output(JSON.stringify(body), exitCode) : null,
  })
  const failing = async (project: FakeProject, options: FakeOptions) => rejectionOf(extraction(project, options).run())

  const busy = issueItem(1, { comments: [1, 2, 3].map((number) => comment(number)), labels: ["a", "b", "c"] })
  const three = [busy, issueItem(2), issueItem(3)]

  it("an error that belongs to no item ends the reading of the items", async () => {
    const body = {
      data: { rateLimit: null, node: { items: { totalCount: 3, ...page([], false, null) } } },
      errors: [{ message: "Something went wrong.", path: ["node", "items"] }],
    }
    const failure = await failing(projectOf(three), answerTo("ProjectItems", 1, body, 1))
    expect(failure.code).toBe("EXTRACTION_INCOMPLETE")
    expect(failure.message).toBe("The items of the project could not be read completely: Something went wrong.")
  })

  it("a project that is gone in the middle ends the reading", async () => {
    for (const name of ["ProjectFields", "ProjectItems"]) {
      const failure = await failing(projectOf(three), answerTo(name, 1, { data: { rateLimit: null, node: null } }))
      expect(failure.code, name).toBe("EXTRACTION_INCOMPLETE")
    }
  })

  it("fewer items than GitHub counts is not the whole project", async () => {
    const body = { data: { rateLimit: null, node: { items: { totalCount: 4, ...page([], false, null) } } } }
    const failure = await failing(projectOf(three), answerTo("ProjectItems", 2, body))
    expect(failure.code).toBe("EXTRACTION_INCOMPLETE")
    expect(failure.message).toContain("2 of its 4 items")
  })

  it("pages that do not lead on are not followed without end", async () => {
    const stuck = { data: { rateLimit: null, node: { items: { totalCount: 3, ...page([], true, "2") } } } }
    const repeated = await failing(projectOf(three), answerTo("ProjectItems", 2, stuck))
    expect(repeated.code).toBe("API_UNEXPECTED_RESPONSE")
    expect(repeated.message).toBe("GitHub's pages of items do not lead on.")

    const open = { data: { rateLimit: null, node: { fields: page([], true, null) } } }
    const endless = await failing(projectOf(three), answerTo("ProjectFields", 1, open))
    expect(endless.code).toBe("API_UNEXPECTED_RESPONSE")
    expect(endless.message).toBe("GitHub's pages of fields do not lead on.")
  })

  it("MIG-H: comments that cannot be read to their end fail the extraction, by the name of the issue", async () => {
    const gone = { data: { rateLimit: null, node: null } }
    const missing = await failing(projectOf(three), answerTo("IssueComments", 1, gone))
    expect(missing.code).toBe("EXTRACTION_INCOMPLETE")
    expect(missing.message).toContain("Issue some-org/frontend#1 could not be read completely")

    const broken = {
      data: { rateLimit: null, node: { comments: { totalCount: 3, ...page([], false, null) } } },
      errors: [{ message: "Timeout on comments." }],
    }
    const partial = await failing(projectOf(three), answerTo("IssueComments", 1, broken, 1))
    expect(partial.code).toBe("EXTRACTION_INCOMPLETE")
    expect(partial.message).toBe("Issue some-org/frontend#1 could not be read completely: Timeout on comments.")

    const short = { data: { rateLimit: null, node: { comments: { totalCount: 3, ...page([], false, null) } } } }
    const fewer = await failing(projectOf(three), answerTo("IssueComments", 1, short))
    expect(fewer.code).toBe("EXTRACTION_INCOMPLETE")
    expect(fewer.message).toContain("2 of its 3 comments were read")
  })

  it("labels and field values that cannot be read to their end fail it too", async () => {
    const gone = { data: { rateLimit: null, node: null } }
    expect((await failing(projectOf(three), answerTo("IssueLabels", 1, gone))).code).toBe("EXTRACTION_INCOMPLETE")

    const values: FakeValue[] = [{ kind: "text" }, { kind: "text" }, { kind: "text" }]
    const draft: FakeItem = { id: "PVTI_d", values, content: { kind: "draft", id: "DI_1", title: "D", body: "" } }
    const failure = await failing(projectOf([draft]), answerTo("ItemFieldValues", 1, gone))
    expect(failure.code).toBe("EXTRACTION_INCOMPLETE")
    expect(failure.message).toContain("A draft issue could not be read completely")
  })

  it("a kind that the migrator reads, with something missing, is not passed over as another kind", async () => {
    const node = {
      id: "PVTI_1",
      isArchived: false,
      fieldValues: page([], false, null),
      content: { __typename: "Issue" },
    }
    const body = { data: { rateLimit: null, node: { items: { totalCount: 1, ...page([node], false, null) } } } }
    const failure = await failing(projectOf([issueItem(1)]), answerTo("ProjectItems", 1, body))
    expect(failure.code).toBe("API_UNEXPECTED_RESPONSE")
  })

  it("a comment that was added while the issue was read is counted by the last page", async () => {
    const fourth = {
      id: "IC_9",
      body: "New",
      createdAt: "2026-03-05T10:00:00Z",
      lastEditedAt: null,
      url: "https://x",
      author: null,
    }
    const third = {
      id: "IC_3",
      body: "Comment 3",
      createdAt: "2026-03-01T10:00:00Z",
      lastEditedAt: null,
      url: "https://x",
      author: null,
    }
    const grown = {
      data: { rateLimit: null, node: { comments: { totalCount: 4, ...page([third, fourth], false, "4") } } },
    }
    const project = await extraction(projectOf(three), answerTo("IssueComments", 1, grown)).run()
    expect(project.items[0]?.comments.map((one) => one.id)).toEqual(["IC_1", "IC_2", "IC_3", "IC_9"])
  })
})
