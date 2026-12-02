import { describe, expect, it } from "vitest"
import { MigratorError } from "../errors.ts"
import { issue as extractedIssue } from "../test-support/extracted.ts"
import {
  type FakeItem,
  type FakeOptions,
  type FakeProject,
  type FakeStatusChange,
  fakeGitHub,
} from "../test-support/fake-github.ts"
import { output } from "../test-support/runner.ts"
import { extractProject } from "./extract.ts"
import { createGh, type GhRunner, isReadOnlyInvocation } from "./gh.ts"
import { DEFAULT_RETRY } from "./graphql.ts"
import { type HistoryContext, readHistory } from "./history.ts"
import { parseProjectUrl } from "./project-url.ts"

const STATUS = {
  id: "F_status",
  name: "Status",
  dataType: "SINGLE_SELECT",
  options: [
    { id: "O_todo", name: "Todo", color: "GRAY" },
    { id: "O_done", name: "Done", color: "GREEN" },
  ],
}

const change = (number: number, more: Partial<FakeStatusChange> = {}): FakeStatusChange => ({
  id: `SC_${number}`,
  at: `2026-04-0${number}T09:00:00Z`,
  from: "Todo",
  to: "Done",
  ...more,
})

function issueItem(number: number, statusChanges?: readonly (FakeStatusChange | null)[], archived = false): FakeItem {
  return {
    id: `PVTI_${number}`,
    archived,
    content: {
      kind: "issue",
      id: `I_${number}`,
      repository: "some-org/frontend",
      number,
      title: `Issue ${number}`,
      body: "",
      author: "octocat",
      labels: [],
      comments: [],
      ...(statusChanges === undefined ? {} : { statusChanges }),
    },
  }
}

const DRAFT: FakeItem = {
  id: "PVTI_draft",
  content: { kind: "draft", id: "DI_1", title: "A draft", body: "", creator: "octocat" },
}
const PULL_REQUEST: FakeItem = {
  id: "PVTI_pr",
  content: { kind: "pull-request", id: "PR_9", repository: "some-org/frontend", number: 9 },
}

function projectOf(items: readonly FakeItem[]): FakeProject {
  return {
    ownerType: "organization",
    owner: "some-org",
    number: 12,
    id: "PVT_1",
    title: "Project Alpha",
    fields: [STATUS],
    items,
  }
}

/** The project is read first, as a migration reads it; what the test looks at is what is asked after that. */
async function reading(
  project: FakeProject,
  options: FakeOptions = {},
  wrap: (runner: GhRunner) => GhRunner = (r) => r,
) {
  const github = fakeGitHub(project, options)
  const progress: [number, number][] = []
  const pauses: number[] = []
  const context: HistoryContext = {
    gh: createGh(wrap(github.runner)),
    retry: DEFAULT_RETRY,
    sleep: async (milliseconds) => {
      pauses.push(milliseconds)
    },
    onIssues: (settled, total) => progress.push([settled, total]),
  }
  const extracted = await extractProject(
    { ...context, gh: createGh(github.runner), onItems: () => {} },
    parseProjectUrl("https://github.com/orgs/some-org/projects/12"),
  )
  const before = github.requests.length
  const asked = () => github.requests.slice(before).map((request) => request.name)
  return { github, progress, pauses, extracted, context, asked, run: () => readHistory(context, extracted) }
}

const entries = <T>(map: ReadonlyMap<string, T>) => [...map.entries()]

describe("readHistory (spec 18)", () => {
  it("reads the changes of status of every issue, the oldest first, with the names as they were", async () => {
    const first = [
      change(3, { from: "In review", to: "Done" }),
      { id: "SC_1", at: "2026-04-01T09:00:00Z", to: "Todo" },
      { id: "SC_2", at: "2026-04-02T09:00:00Z", from: "Todo" },
    ]
    const { run, asked, progress } = await reading(projectOf([issueItem(1, first), issueItem(2), DRAFT, PULL_REQUEST]))
    const history = await run()

    expect(entries(history.changes)).toEqual([
      [
        "PVTI_1",
        [
          { id: "SC_1", at: "2026-04-01T09:00:00Z", from: null, to: "Todo" },
          { id: "SC_2", at: "2026-04-02T09:00:00Z", from: "Todo", to: null },
          { id: "SC_3", at: "2026-04-03T09:00:00Z", from: "In review", to: "Done" },
        ],
      ],
      ["PVTI_2", []],
    ])
    // A draft has no timeline, and a pull request is not migrated: neither is asked about, neither is missing.
    expect(entries(history.unread)).toEqual([])
    expect(history.ofOtherProjects).toBe(0)
    expect(asked()).toEqual(["ProjectHistory"])
    expect(progress).toEqual([[2, 2]])
  })

  it("spec 18.3: keeps the changes of this project only, and counts those of other projects", async () => {
    const mixed = [
      change(1, { project: "PVT_other", to: "Elsewhere" }),
      change(2),
      change(3, { project: null, to: "Gone" }),
    ]
    const { run } = await reading(projectOf([issueItem(1, mixed), issueItem(2, [change(4, { project: "PVT_other" })])]))
    const history = await run()

    expect(entries(history.changes)).toEqual([
      ["PVTI_1", [{ id: "SC_2", at: "2026-04-02T09:00:00Z", from: "Todo", to: "Done" }]],
      ["PVTI_2", []],
    ])
    expect(history.ofOtherProjects).toBe(3)
  })

  it("MIG-H: reads every page of the items and of a long timeline, and keeps a change once (spec 8.3)", async () => {
    const long = [change(1), change(2), change(2), change(3), change(4), change(5)]
    const project = projectOf([issueItem(1, long), issueItem(2, [change(6)]), issueItem(3, [change(7)])])
    const { run, asked, progress, github } = await reading(project, { pageSize: 2 })
    const history = await run()

    expect(history.changes.get("PVTI_1")?.map((one) => one.id)).toEqual(["SC_1", "SC_2", "SC_3", "SC_4", "SC_5"])
    expect(history.changes.get("PVTI_2")?.map((one) => one.id)).toEqual(["SC_6"])
    expect(history.changes.get("PVTI_3")?.map((one) => one.id)).toEqual(["SC_7"])
    expect(asked()).toEqual(["ProjectHistory", "IssueStatusChanges", "IssueStatusChanges", "ProjectHistory"])
    expect(progress).toEqual([
      [2, 3],
      [3, 3],
    ])
    // The rest of a timeline is asked for by kind as well, and from where the page before ended.
    const rest = github.calls.filter((args) =>
      args.some((argument) => argument.startsWith("query=query IssueStatusChanges(")),
    )
    expect(rest).toHaveLength(2)
    expect(rest[0]?.join("\n")).toContain(
      "timelineItems(first: 100, after: $cursor, itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT])",
    )
    expect(rest.map((args) => args.filter((argument) => /^(issue|cursor)=/.test(argument)))).toEqual([
      ["issue=I_1", "cursor=2"],
      ["issue=I_1", "cursor=4"],
    ])
  })

  it("an item that a page brings a second time is asked about once", async () => {
    const first = issueItem(1, [change(1), change(2, { project: "PVT_other" })])
    const { run, asked } = await reading(projectOf([first, first, issueItem(2)]), { pageSize: 1 })
    const history = await run()

    expect(entries(history.changes).map(([id, changes]) => [id, changes.length])).toEqual([
      ["PVTI_1", 1],
      ["PVTI_2", 0],
    ])
    // The rest of its timeline is asked for once, although its item comes on two pages.
    expect(asked()).toEqual(["ProjectHistory", "IssueStatusChanges", "ProjectHistory", "ProjectHistory"])
    expect(history.ofOtherProjects).toBe(1)
  })

  it("leaves changes of the same moment in the order GitHub has them: the later one stays the last", async () => {
    const at = "2026-04-01T09:00:00Z"
    const same = [
      change(3, { at, to: "Done" }),
      change(1, { at, from: "Done", to: "Todo" }),
      change(2, { at: "2026-03-01T09:00:00Z" }),
    ]
    const { run } = await reading(projectOf([issueItem(1, same)]))
    const history = await run()
    expect(history.changes.get("PVTI_1")?.map((one) => one.id)).toEqual(["SC_2", "SC_3", "SC_1"])
  })

  it("asks about archived items too, for changes of status and for nothing else of a timeline", async () => {
    const { run, github } = await reading(projectOf([issueItem(1, [change(1)], true), issueItem(2)]))
    const history = await run()

    expect(history.changes.get("PVTI_1")).toHaveLength(1)
    const query = github.calls.at(-1)?.find((argument) => argument.startsWith("query=")) ?? ""
    expect(query).toContain("query ProjectHistory(")
    expect(query).toContain("archivedStates: [ARCHIVED, NOT_ARCHIVED]")
    expect(query).toContain("timelineItems(first: 100, itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT])")
  })

  it("MIG read-only: starts gh for nothing but its queries (spec 28.5)", async () => {
    const { run, github } = await reading(projectOf([issueItem(1, [change(1), change(2), change(3)])]), { pageSize: 2 })
    await run()
    expect(github.calls.length).toBeGreaterThan(4)
    for (const args of github.calls) {
      expect(isReadOnlyInvocation(args)).toBe(true)
    }
  })

  it("passes over an entry that GitHub does not show, and one of a kind that was not asked for", async () => {
    const { run } = await reading(projectOf([issueItem(1, [null, change(1)])]), {
      respond: (request) => {
        if (request.name !== "ProjectHistory") {
          return null
        }
        const nodes = [
          { __typename: "LabeledEvent" },
          null,
          {
            __typename: "ProjectV2ItemStatusChangedEvent",
            id: "SC_1",
            createdAt: "2026-04-01T09:00:00Z",
            previousStatus: null,
            status: "Done",
            project: { id: "PVT_1" },
          },
        ]
        const timelineItems = { pageInfo: { hasNextPage: false, endCursor: null }, nodes }
        const content = { __typename: "Issue", id: "I_1", timelineItems }
        const items = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ id: "PVTI_1", content }] }
        return output(JSON.stringify({ data: { rateLimit: null, node: { items } } }))
      },
    })
    const history = await run()

    expect(entries(history.changes)).toEqual([
      ["PVTI_1", [{ id: "SC_1", at: "2026-04-01T09:00:00Z", from: null, to: "Done" }]],
    ])
    expect(history.ofOtherProjects).toBe(0)
  })

  it("puts a change whose time cannot be read last: it never makes an earlier one the last", async () => {
    const { run } = await reading(projectOf([issueItem(1, [change(1, { at: "soon" }), change(3), change(2)])]))
    const history = await run()
    expect(history.changes.get("PVTI_1")?.map((one) => one.id)).toEqual(["SC_2", "SC_3", "SC_1"])
  })

  it("asks nothing for a project without issues", async () => {
    const { run, asked, progress } = await reading(projectOf([DRAFT, PULL_REQUEST]))
    const history = await run()
    expect(asked()).toEqual([])
    expect(history).toEqual({ changes: new Map(), unread: new Map(), ofOtherProjects: 0 })
    expect(progress).toEqual([])
  })
})

describe("readHistory: what cannot be read is named, and never ends a migration (spec 8.6, 18.4)", () => {
  it("an issue whose timeline GitHub answers with an error is not read, and the others are", async () => {
    const project = projectOf([issueItem(1, [change(1)]), issueItem(2, [change(2)]), issueItem(3, [change(3)])])
    const { run, progress } = await reading(project, {
      withoutHistory: { PVTI_2: "Something went wrong while executing your query." },
    })
    const history = await run()

    expect([...history.changes.keys()]).toEqual(["PVTI_1", "PVTI_3"])
    expect(entries(history.unread)).toEqual([["PVTI_2", "Something went wrong while executing your query."]])
    expect(progress).toEqual([[3, 3]])
  })

  it("an issue of whose timeline a part came with an error is not read: it is not taken as if it were whole", async () => {
    const { run } = await reading(projectOf([issueItem(1, [change(1), change(2)]), issueItem(2, [change(3)])]), {
      respond: (request) => {
        if (request.name !== "ProjectHistory") {
          return null
        }
        const entry = (number: number) => ({
          __typename: "ProjectV2ItemStatusChangedEvent",
          id: `SC_${number}`,
          createdAt: `2026-04-0${number}T09:00:00Z`,
          previousStatus: "Todo",
          status: "Done",
          project: { id: "PVT_1" },
        })
        const timeline = (nodes: readonly unknown[]) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes })
        const nodes = [
          // The entry that failed is null, and everything around it is there.
          { id: "PVTI_1", content: { __typename: "Issue", id: "I_1", timelineItems: timeline([entry(1), null]) } },
          { id: "PVTI_2", content: { __typename: "Issue", id: "I_2", timelineItems: timeline([entry(3)]) } },
        ]
        const errors = [
          {
            path: ["node", "items", "nodes", 0, "content", "timelineItems", "nodes", 1],
            message: "An entry is missing.",
          },
        ]
        const items = { pageInfo: { hasNextPage: false, endCursor: null }, nodes }
        return output(JSON.stringify({ data: { rateLimit: null, node: { items } }, errors }), 1, "gh: errors\n")
      },
    })
    const history = await run()

    expect([...history.changes.keys()]).toEqual(["PVTI_2"])
    expect(entries(history.unread)).toEqual([["PVTI_1", "An entry is missing."]])
  })

  it("a change or an issue that comes with something missing is not passed over as another kind", async () => {
    const answered = (content: unknown) =>
      reading(projectOf([issueItem(1, [change(1)])]), {
        respond: (request) => {
          if (request.name !== "ProjectHistory") {
            return null
          }
          const items = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ id: "PVTI_1", content }] }
          return output(JSON.stringify({ data: { rateLimit: null, node: { items } } }))
        },
      })
    const timeline = (nodes: readonly unknown[]) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes })
    // A change without its time.
    const change1 = { __typename: "ProjectV2ItemStatusChangedEvent", id: "SC_1", previousStatus: "", status: "Done" }
    const first = await (await answered({ __typename: "Issue", id: "I_1", timelineItems: timeline([change1]) })).run()
    // An issue without its timeline.
    const second = await (await answered({ __typename: "Issue", id: "I_1" })).run()

    for (const history of [first, second]) {
      expect(entries(history.changes)).toEqual([])
      expect(entries(history.unread)).toEqual([
        ["PVTI_1", expect.stringContaining("GitHub's answer to ProjectHistory is not in the expected form")],
      ])
    }
  })

  it("an issue that GitHub no longer shows, or that is no issue any more, is not read", async () => {
    const { run } = await reading(projectOf([issueItem(1, [change(1)]), issueItem(2, [change(2)])]), {
      respond: (request) => {
        if (request.name !== "ProjectHistory") {
          return null
        }
        const nodes = [
          { id: "PVTI_1", content: null },
          { id: "PVTI_2", content: { __typename: "DraftIssue" } },
        ]
        const items = { pageInfo: { hasNextPage: false, endCursor: null }, nodes }
        return output(JSON.stringify({ data: { rateLimit: null, node: { items } } }))
      },
    })
    const history = await run()

    expect(entries(history.changes)).toEqual([])
    expect(entries(history.unread)).toEqual([
      ["PVTI_1", "GitHub no longer shows the issue behind the item."],
      ["PVTI_2", "GitHub no longer shows the issue behind the item."],
    ])
  })

  it("an issue that is not among the items any more is not read, and is told apart from one without changes", async () => {
    const { context, extracted } = await reading(projectOf([issueItem(1, [change(1)])]))
    const added = extractedIssue(7, { projectItemId: "PVTI_7" })
    const history = await readHistory(context, { ...extracted, items: [...extracted.items, added] })

    expect([...history.changes.keys()]).toEqual(["PVTI_1"])
    expect(entries(history.unread)).toEqual([
      ["PVTI_7", "The item was no longer among those of the project when its changes were asked for."],
    ])
  })

  it("a failure of GitHub ends the reading: what was read stays, and the rest is named with the reason", async () => {
    const project = projectOf([issueItem(1, [change(1)]), issueItem(2, [change(2)]), issueItem(3, [change(3)])])
    const { run, pauses, asked, progress } = await reading(project, {
      pageSize: 1,
      respond: (request, count) =>
        request.name === "ProjectHistory" && count >= 2 ? output("", 1, "gh: Bad Gateway (HTTP 502)\n") : null,
    })
    const history = await run()

    expect(entries(history.changes).map(([id, changes]) => [id, changes.map((one) => one.id)])).toEqual([
      ["PVTI_1", ["SC_1"]],
    ])
    const reason = "GitHub could not be reached or did not answer (ProjectHistory)."
    expect(entries(history.unread)).toEqual([
      ["PVTI_2", reason],
      ["PVTI_3", reason],
    ])
    // The second page is asked for as often as any request is, and then no further page.
    expect(asked()).toEqual(Array.from({ length: 5 }, () => "ProjectHistory"))
    expect(pauses).toEqual([1000, 2000, 4000])
    expect(progress).toEqual([[1, 3]])
  })

  it("an error that belongs to no item ends the reading in the same way", async () => {
    const { run } = await reading(projectOf([issueItem(1, [change(1)])]), {
      respond: (request) => {
        if (request.name !== "ProjectHistory") {
          return null
        }
        const items = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }
        const errors = [{ path: ["node", "items"], message: "Timeout on the server." }]
        return output(JSON.stringify({ data: { rateLimit: null, node: { items } }, errors }), 1, "gh: errors\n")
      },
    })
    const history = await run()

    expect(entries(history.changes)).toEqual([])
    expect(entries(history.unread)).toEqual([
      ["PVTI_1", "The changes of status could not be read completely: Timeout on the server."],
    ])
  })

  it("a project that is gone in the middle ends the reading", async () => {
    const { run } = await reading(projectOf([issueItem(1, [change(1)])]), {
      respond: (request) =>
        request.name === "ProjectHistory" ? output(JSON.stringify({ data: { rateLimit: null, node: null } })) : null,
    })
    const history = await run()
    expect(entries(history.unread)).toEqual([
      [
        "PVTI_1",
        "The project could not be read completely: GitHub no longer finds it. It may have changed while it was read.",
      ],
    ])
  })

  it("a timeline that cannot be read to its end is not read: a part is never taken for the whole", async () => {
    const project = projectOf([issueItem(1, [change(1), change(2), change(3)]), issueItem(2, [change(4)])])
    const { run } = await reading(project, {
      pageSize: 2,
      respond: (request) =>
        request.name === "IssueStatusChanges"
          ? output(JSON.stringify({ data: { rateLimit: null, node: null } }))
          : null,
    })
    const history = await run()

    const reason =
      "Issue some-org/frontend#1 could not be read completely: GitHub no longer finds it. It may have changed while it was read."
    expect(entries(history.changes)).toEqual([])
    expect(entries(history.unread)).toEqual([
      ["PVTI_1", reason],
      ["PVTI_2", reason],
    ])
  })

  it("an error beside the rest of a timeline leaves it unread too", async () => {
    const { run } = await reading(projectOf([issueItem(1, [change(1), change(2), change(3)])]), {
      pageSize: 2,
      respond: (request) => {
        if (request.name !== "IssueStatusChanges") {
          return null
        }
        const timelineItems = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }
        const errors = [{ path: ["node", "timelineItems"], message: "A part is missing." }]
        return output(JSON.stringify({ data: { rateLimit: null, node: { timelineItems } }, errors }), 1, "gh: errors\n")
      },
    })
    const history = await run()
    expect(entries(history.changes)).toEqual([])
    expect(entries(history.unread)).toEqual([
      ["PVTI_1", "Issue some-org/frontend#1 could not be read completely: A part is missing."],
    ])
  })

  it("pages that do not lead on are not followed without end", async () => {
    const { run, asked } = await reading(projectOf([issueItem(1, [change(1)])]), {
      respond: (request) => {
        if (request.name !== "ProjectHistory") {
          return null
        }
        const items = { pageInfo: { hasNextPage: true, endCursor: "again" }, nodes: [] }
        return output(JSON.stringify({ data: { rateLimit: null, node: { items } } }))
      },
    })
    const history = await run()
    expect(asked()).toEqual(["ProjectHistory", "ProjectHistory"])
    expect(entries(history.unread)).toEqual([["PVTI_1", "GitHub's pages of items do not lead on."]])
  })

  it("an answer in another form than the one asked for leaves everything unread, and holds no text of an answer", async () => {
    const { run } = await reading(projectOf([issueItem(1, [change(1)])]), {
      respond: (request) =>
        request.name === "ProjectHistory"
          ? output(JSON.stringify({ data: { rateLimit: null, node: { items: { nodes: "private text" } } } }))
          : null,
    })
    const history = await run()
    const [[, reason] = ["", ""]] = entries(history.unread)
    expect(reason).toContain("GitHub's answer to ProjectHistory is not in the expected form")
    expect(reason).not.toContain("private text")
  })

  it("passes on the end of a run by the user, and a failure that is none of GitHub's", async () => {
    const project = projectOf([issueItem(1, [change(1)])])
    const cancelled = await reading(project, {}, (runner) => async (args, options) => {
      if (args.join(" ").includes("query ProjectHistory")) {
        throw new MigratorError("GH_CANCELLED", "The request to the GitHub CLI was cancelled.")
      }
      return runner(args, options)
    })
    await expect(cancelled.run()).rejects.toMatchObject({ code: "GH_CANCELLED" })

    // A run that is ended while a request waits to be sent again shows in the pause.
    const waiting = await reading(project, {
      respond: (request) => (request.name === "ProjectHistory" ? output("", 1, "gh: Bad Gateway (HTTP 502)\n") : null),
    })
    const ended = async () => {
      throw new MigratorError("CANCELLED", "Cancelled.")
    }
    await expect(readHistory({ ...waiting.context, sleep: ended }, waiting.extracted)).rejects.toMatchObject({
      code: "CANCELLED",
    })

    const broken = await reading(project, {}, (runner) => async (args, options) => {
      if (args.join(" ").includes("query ProjectHistory")) {
        throw new TypeError("not a failure of GitHub")
      }
      return runner(args, options)
    })
    await expect(broken.run()).rejects.toThrow(TypeError)
  })
})
