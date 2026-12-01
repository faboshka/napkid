import { describe, expect, it } from "vitest"
import type { ExtractionContext } from "../src/github/extract.ts"
import { createGh, isReadOnlyInvocation } from "../src/github/gh.ts"
import { DEFAULT_RETRY } from "../src/github/graphql.ts"
import { parseProjectUrl } from "../src/github/project-url.ts"
import { QUERIES } from "../src/github/queries.ts"
import { type FakeItem, type FakeProject, type FakeRequest, fakeGitHub } from "../src/test-support/fake-github.ts"
import { output } from "../src/test-support/runner.ts"
import { endsInsideFence, runSpike } from "./probes.ts"

const ASSET = "https://github.com/user-attachments/assets/0f8fad5b-d9cb-469f-a165-70867728950e"
const SECOND_ASSET = "https://github.com/user-attachments/assets/7c9e6679-7425-40de-944b-e07fc1f90ae7"
const THIRD_ASSET = "https://github.com/user-attachments/assets/123e4567-e89b-12d3-a456-426614174000"
const FILE = "https://github.com/some-org/frontend/files/123/Secret-report.PDF"
const NOTES = "https://github.com/user-attachments/files/55/Secret-notes.md"
const RAW = "https://raw.githubusercontent.com/some-org/frontend/main/Secret.go"
const SIGNED = "https://private-user-images.githubusercontent.com/1/2-3.png?jwt=signed-part"
const SIGNED_AGAIN = "https://private-user-images.githubusercontent.com/1/2-3.png?jwt=signed-part-again"
const SECOND_SIGNED = "https://private-user-images.githubusercontent.com/1/4-5.png?jwt=signed-part"

const first: FakeItem = {
  id: "PVTI_1",
  archived: true,
  values: [{ kind: "single-select", fieldId: "F_status", optionId: "O_done" }],
  content: {
    kind: "issue",
    id: "I_1",
    repository: "some-org/frontend",
    number: 1,
    title: "Secret title",
    body: `Secret body\r\n![shot](${ASSET})\r\n<img width="10" src="${ASSET}">\r\n[file](${FILE})\n\`\`\`\nnever closed`,
    author: "octocat",
    labels: ["bug", "needs, comma"],
    comments: [
      { id: "IC_1", body: "A secret comment\n<!-- napkid:update:end -->", createdAt: "2026-03-01T10:00:00Z" },
      {
        id: "IC_2",
        body: "<details>more</details>",
        createdAt: "2026-03-01T10:00:00Z",
        lastEditedAt: "2026-03-02T10:00:00Z",
        author: "hubot",
      },
    ],
  },
}
const second: FakeItem = {
  id: "PVTI_2",
  content: {
    kind: "issue",
    id: "I_2",
    repository: "some-org/backend",
    number: 1,
    title: "x".repeat(201),
    body: "",
    author: "octocat",
    labels: [],
    // As in the first real project the spike read: the only uploads of an issue stand in a comment.
    comments: [
      { id: "IC_3", body: `[notes](${NOTES}) and ${RAW}`, createdAt: "2026-03-05T10:00:00Z", author: "hubot" },
    ],
  },
}
const third: FakeItem = {
  id: "PVTI_7",
  values: [{ kind: "single-select", fieldId: "F_status", optionId: "O_todo" }],
  content: {
    kind: "issue",
    id: "I_7",
    repository: "some-org/backend",
    number: 2,
    title: "Secret third",
    // A third upload of a form that was tried twice already: it is counted and not asked for.
    body: `![more](${THIRD_ASSET})`,
    author: "octocat",
    labels: [],
    comments: [],
  },
}
const project: FakeProject = {
  ownerType: "organization",
  owner: "some-org",
  number: 12,
  id: "PVT_1",
  title: "Secret project",
  fields: [
    { id: "F_title", name: "Title", dataType: "TITLE" },
    {
      id: "F_status",
      name: "Status",
      dataType: "SINGLE_SELECT",
      options: [
        { id: "O_todo", name: "Todo", color: "GRAY" },
        { id: "O_done", name: "Done", color: "GREEN" },
      ],
    },
    { id: "F_due", name: "Target date", dataType: "DATE" },
    {
      id: "F_size",
      name: "Size",
      dataType: "SINGLE_SELECT",
      options: [{ id: "O_small", name: "Small", color: "BLUE" }],
    },
  ],
  items: [
    first,
    second,
    {
      id: "PVTI_3",
      content: { kind: "draft", id: "DI_3", title: "Secret draft", body: `Draft text ![shot](${SECOND_ASSET})` },
    },
    { id: "PVTI_4", content: { kind: "pull-request", id: "PR_4", repository: "some-org/frontend", number: 4 } },
    { id: "PVTI_5", archived: true, content: null },
    { id: "PVTI_6", content: { kind: "other", typename: "Discussion" } },
    third,
  ],
}

const type = (fields: string[]) => ({
  kind: "OBJECT",
  fields: fields.map((name) => ({ name, args: name === "items" ? [{ name: "first" }, { name: "after" }] : [] })),
  possibleTypes: null,
  enumValues: null,
})

const TYPES: Readonly<Record<string, unknown>> = {
  ProjectV2: type(["items", "fields"]),
  ProjectV2Item: type(["id", "isArchived"]),
  ProjectV2ItemType: { kind: "ENUM", fields: null, possibleTypes: null, enumValues: [{ name: "ISSUE" }] },
  IssueTimelineItems: { kind: "UNION", fields: null, possibleTypes: [{ name: "ClosedEvent" }], enumValues: null },
}

/** The fields of the introspection that a query uses more than twice. GitHub refuses such a query. */
function overused(query: string): string[] {
  return ["fields", "args", "possibleTypes", "enumValues"].filter(
    (field) => (query.match(new RegExp(`\\b${field}\\s*\\{`, "g")) ?? []).length > 2,
  )
}

const at = (day: number) => `2026-03-0${day}T10:00:00Z`
const HERE = { id: "PVT_1" }
const ELSEWHERE = { createdAt: at(1), previousStatus: "", status: "Elsewhere", project: { id: "PVT_other" } }
// As GitHub sends them: the statuses of a change are text, and an empty text is no status.
const change = (day: number, previousStatus: string, status: string) => ({
  createdAt: at(day),
  previousStatus,
  status,
  project: HERE,
})
type StatusChanges = Readonly<Record<string, { totalCount: number; nodes: unknown[] }>>
const STATUS_CHANGES: StatusChanges = {
  I_1: {
    totalCount: 101,
    // Not in the order of time: which change is the last one is told by its time.
    nodes: [change(2, "Todo", "Done"), change(1, "", "Todo"), ELSEWHERE, {}],
  },
  I_2: {
    totalCount: 3,
    nodes: [
      change(3, "Done", "Gone"),
      change(4, "Gone", "Small"),
      { previousStatus: null, status: null, project: HERE },
    ],
  },
  I_7: { totalCount: 1, nodes: [ELSEWHERE] },
}

// A board for what the last change of an issue says: one issue for each case.
const plain = (number: number, status: "O_todo" | "O_done" | null, archived = false): FakeItem => ({
  id: `PVTI_B${number}`,
  archived,
  values: status === null ? [] : [{ kind: "single-select", fieldId: "F_status", optionId: status }],
  content: {
    kind: "issue",
    id: `I_B${number}`,
    repository: "some-org/frontend",
    number,
    title: `Plain ${number}`,
    body: "",
    author: "octocat",
    labels: [],
    comments: [],
  },
})
const board: FakeProject = {
  ...project,
  items: [
    plain(1, "O_done"),
    plain(2, "O_todo"),
    plain(3, "O_done"),
    plain(4, null),
    plain(5, null),
    plain(6, "O_todo", true),
    plain(7, null, true),
  ],
}
const BOARD_CHANGES: StatusChanges = {
  // The last change went to the status of now.
  I_B1: { totalCount: 2, nodes: [change(1, "", "Todo"), change(2, "Todo", "Done")] },
  // It went to another status that exists: a change since then left no event.
  I_B2: { totalCount: 2, nodes: [change(1, "", "Todo"), change(2, "Todo", "Done")] },
  // It went to a name that is no status any more: the option was renamed.
  I_B3: { totalCount: 1, nodes: [change(1, "", "Finished")] },
  // The status was taken away, and the event says so.
  I_B4: { totalCount: 2, nodes: [change(1, "", "Todo"), change(2, "Todo", "")] },
  // The item has no status and the last event names one: the option was removed.
  I_B5: { totalCount: 1, nodes: [change(1, "", "Old")] },
}

interface Setup {
  readonly mode?: "answering" | "refusing"
  readonly downloads?: boolean
  readonly project?: FakeProject
  readonly statusChanges?: StatusChanges
  readonly historySample?: number
  /** Queries that this GitHub does not know, by name. */
  readonly unknown?: readonly string[]
}

function answers(request: FakeRequest, query: string, setup: Required<Setup>) {
  const { mode } = setup
  const json = (body: unknown) => output(JSON.stringify(body))
  const refused = (message: string) => output(JSON.stringify({ errors: [{ message }] }), 1, `gh: ${message}\n`)
  if (request.name === "ItemCounts") {
    if (mode === "refusing") {
      return refused("Field 'items' doesn't accept argument 'archivedStates'")
    }
    // Counted as GitHub counts: for each way of asking, and without the argument only what is not archived.
    const node: Record<string, { totalCount: number }> = {}
    for (const [, alias, state] of query.matchAll(/(\w+): items(?:\(archivedStates: \[(\w+)\]\))? \{ totalCount \}/g)) {
      const archived = state === "ARCHIVED"
      const totalCount = setup.project.items.filter((item) => (item.archived === true) === archived).length
      node[alias ?? ""] = { totalCount }
    }
    return json({ data: { node } })
  }
  if (request.name === "SecondPages") {
    if (mode === "refusing") {
      return refused("Something went wrong")
    }
    // The fake GitHub names a place by a number. Here it is the end of each connection, so that the
    // two places differ; a connection with nothing in it has no place.
    const item = setup.project.items.find((one) => one.id === request.variables.item)
    const values = item?.values?.length ?? 0
    const labels = item?.content?.kind === "issue" ? item.content.labels.length : 0
    const after = (count: number) => ({ pageInfo: { endCursor: count === 0 ? null : String(count) } })
    return json({ data: { item: { fieldValues: after(values) }, issue: { labels: after(labels) } } })
  }
  if (setup.unknown.includes(request.name)) {
    return refused("Field 'labels' doesn't exist on type 'Issue'")
  }
  if (request.name === "Schema") {
    const over = overused(query)
    if (over.length > 0) {
      return refused(
        `Introspection fields may only be used 2 times, but some fields were used more: ${over.join(", ")}`,
      )
    }
    if (mode === "refusing" && request.variables.name === "DraftIssue") {
      return refused("This type is not shown")
    }
    return json({ data: { __type: TYPES[request.variables.name ?? ""] ?? null } })
  }
  if (request.name === "TimelineKinds") {
    const nodes = [{ __typename: "LabeledEvent" }, { __typename: "ProjectV2ItemStatusChangedEvent" }]
    return json({ data: { node: { timelineItems: { totalCount: 101, nodes } } } })
  }
  if (request.name === "StatusChanges") {
    if (mode === "refusing") {
      return refused("Field 'previousStatus' doesn't exist on type 'ProjectV2ItemStatusChangedEvent'")
    }
    const timelineItems = setup.statusChanges[request.variables.issue ?? ""] ?? { totalCount: 0, nodes: [] }
    return json({ data: { node: { timelineItems } } })
  }
  if (request.name === "Rendered") {
    const html =
      request.variables.node === "I_1"
        ? // As GitHub renders an image: a link around it, with the address signed in both places.
          `<p>Secret body</p><a href="${SIGNED}"><img src="${SIGNED_AGAIN}"></a><img src="${SECOND_SIGNED}"><a href="https://example.com/x">x</a>`
        : `<p>A secret comment</p><a href="${NOTES}">notes</a>`
    return json({ data: { node: { bodyHTML: html } } })
  }
  return null
}

function spike(given: Setup = {}) {
  const setup: Required<Setup> = {
    mode: "answering",
    downloads: true,
    project,
    statusChanges: STATUS_CHANGES,
    historySample: 15,
    unknown: [],
    ...given,
  }
  const github = fakeGitHub(setup.project, { respond: (request, _count, query) => answers(request, query, setup) })
  const fetched: { url: string; init: RequestInit | undefined }[] = []
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input)
    fetched.push({ url, init })
    if (url === ASSET) {
      return new Response(null, { status: 302, headers: { location: "https://objects.githubusercontent.com/a" } })
    }
    if (url.startsWith("https://objects.githubusercontent.com/")) {
      return new Response(null, { status: 404, headers: { "content-type": "application/xml" } })
    }
    if (url === FILE) {
      return new Response(null, { status: 302, headers: { location: "https://elsewhere.example.com/file" } })
    }
    return new Response("x", {
      status: 206,
      headers: {
        "content-type": "image/png",
        "content-range": "bytes 0-0/1234",
        "content-disposition": "filename=a.png",
      },
    })
  }
  const context: ExtractionContext = {
    gh: createGh(github.runner),
    retry: DEFAULT_RETRY,
    sleep: async () => {},
    onItems: () => {},
  }
  const lines: string[] = []
  let clock = 0
  const run = () =>
    runSpike(context, parseProjectUrl("https://github.com/orgs/some-org/projects/12"), {
      historySample: setup.historySample,
      downloads: setup.downloads,
      fetch: fetcher,
      log: (line) => lines.push(line),
      now: () => {
        clock += 30_000
        return clock
      },
    })
  return { github, fetched, lines, run }
}

describe("the spike", () => {
  it("reports the shapes of a project", async () => {
    const report = await spike().run()
    expect(report.ghVersion).toBe("0.0.0")
    expect(report.ownerType).toBe("organization")
    expect(report.fields).toEqual([
      { name: "Title", dataType: "TITLE", options: null },
      {
        name: "Status",
        dataType: "SINGLE_SELECT",
        options: [
          { name: "Todo", color: "GRAY" },
          { name: "Done", color: "GREEN" },
        ],
      },
      { name: "Target date", dataType: "DATE", options: null },
      { name: "Size", dataType: "SINGLE_SELECT", options: [{ name: "Small", color: "BLUE" }] },
    ])
    expect(report.items).toMatchObject({
      read: 7,
      issues: 3,
      drafts: 1,
      skipped: { "pull-request": 1, inaccessible: 1, unsupported: 1 },
      unsupportedKinds: { Discussion: 1 },
      archived: { issues: 1, drafts: 0, skipped: 1 },
      countedByGitHub: { whenNotAsked: 5, archived: 2, notArchived: 5 },
      repositories: 2,
      withoutValue: { Status: 2, "Target date": 4, Size: 4 },
      withoutAuthor: 1,
      titles: { longest: 201, over200: 1 },
      labels: { different: 2, longest: 12, over50: 0, withComma: 1 },
      comments: { count: 3, mostOnOneIssue: 2, edited: 1, withoutAuthor: 1 },
      timesNotInTheExpectedForm: 0,
      descriptions: { count: 4, empty: 1, withCrLf: 1, endingInsideFence: 1, withImgElement: 1, withHtmlElement: 1 },
      commentTexts: { count: 3, withMarkerLikeLine: 1, withDetailsElement: 1, withHtmlElement: 1 },
    })
    expect(Object.keys(report.schema)).toHaveLength(15)
    expect(report.schema).toMatchObject({
      ProjectV2: { kind: "OBJECT", fields: ["items(first, after)", "fields"] },
      ProjectV2ItemType: { enumValues: ["ISSUE"] },
      IssueTimelineItems: { possibleTypes: ["ClosedEvent"] },
      ProjectV2ItemStatusChangedEvent: null,
      DraftIssue: null,
    })
    expect(report.history).toEqual({
      issuesAsked: 3,
      archivedAmongThem: 1,
      timelinesOver100: 3,
      kinds: { LabeledEvent: 3, ProjectV2ItemStatusChangedEvent: 3 },
      statusFieldFound: true,
      statusChanges: {
        events: 8,
        ofThisProject: 5,
        ofAnotherProject: 2,
        withoutProject: 1,
        issuesWithOver100: 1,
        ofThisProjectInDetail: {
          statusIsAnOptionOfStatus: 2,
          statusIsAnOptionOfAnotherField: 1,
          statusIsNoOption: 1,
          statusIsEmpty: 0,
          withoutStatus: 1,
          withoutPreviousStatus: 2,
          withoutTime: 1,
        },
        lastChange: {
          issuesWithChanges: 2,
          isTheStatusOfNow: 1,
          isAnotherOptionOfStatus: 0,
          isNoOptionOfStatus: 0,
          noStatusNowAndLastIsEmpty: 0,
          noStatusNowAndLastIsAName: 1,
          issuesWithStatusAndNoChange: 1,
        },
      },
      problems: [],
    })
    expect(report.attachments).toMatchObject({
      references: {
        "github.com/user-attachments/assets": 4,
        "github.com/user-attachments/files": 1,
        "github.com/OWNER/REPO/files": 1,
        "raw.githubusercontent.com": 1,
      },
      asMarkdownImage: {
        "github.com/user-attachments/assets": 4,
        "github.com/user-attachments/files": 0,
        "github.com/OWNER/REPO/files": 0,
      },
      inImgElement: { "github.com/user-attachments/assets": 2 },
      extensions: { "(none)": 4, pdf: 1, md: 1, go: 1 },
      texts: {
        withReferences: { descriptions: 3, comments: 1 },
        withUploads: { descriptions: 3, comments: 1 },
      },
      rendered: {
        asked: 2,
        addressesByHost: { "private-user-images.githubusercontent.com": 3, "github.com": 1 },
        // Three signed addresses of two images.
        signed: 2,
        problems: [],
      },
    })
    expect(report.attachments.downloads).toEqual([
      {
        form: "github.com/user-attachments/assets",
        how: "the address as it is in the text",
        hosts: ["github.com", "objects.githubusercontent.com"],
        status: 404,
        contentType: "application/xml",
        contentRange: null,
        hasFileName: false,
      },
      {
        form: "github.com/OWNER/REPO/files",
        how: "the address as it is in the text",
        hosts: ["github.com", "elsewhere.example.com"],
        outcome: "stopped: not a host of GitHub",
      },
      // The upload that stands only in a comment, and the one of a draft.
      expect.objectContaining({ form: "github.com/user-attachments/files", hosts: ["github.com"], status: 206 }),
      expect.objectContaining({ form: "github.com/user-attachments/assets", hosts: ["github.com"], status: 206 }),
      {
        form: "signed",
        how: "the address of the rendered text",
        hosts: ["private-user-images.githubusercontent.com"],
        status: 206,
        contentType: "image/png",
        contentRange: "bytes 0-0/1234",
        hasFileName: true,
      },
      expect.objectContaining({ form: "signed", status: 206 }),
    ])
    expect(report.usage).toEqual({ requests: 3, cost: 3, remaining: 4997 })
    expect(report.requests).toEqual({
      byQuery: {
        ProjectOfOrganization: 1,
        ProjectFields: 1,
        ProjectItems: 1,
        ItemCounts: 1,
        SecondPages: 1,
        ItemFieldValues: 1,
        IssueLabels: 1,
        Schema: 15,
        TimelineKinds: 3,
        StatusChanges: 3,
        Rendered: 2,
      },
      seldomAsked: { ItemFieldValues: "answered", IssueLabels: "answered" },
      secondsToReadTheProject: 30,
      secondsInAll: 60,
    })
  })

  it("asks for one type of the schema in a request: GitHub refuses a query that asks for more than two", async () => {
    const { github, run } = spike()
    await run()
    const asked = github.requests.filter((request) => request.name === "Schema")
    expect(asked).toHaveLength(15)
    expect(new Set(asked.map((request) => request.variables.name)).size).toBe(15)
    const documents = github.calls.flat().filter((argument) => argument.startsWith("query=query Schema"))
    expect(documents).toHaveLength(15)
    for (const document of documents) {
      expect(overused(document)).toEqual([])
    }
  })

  it("asks for the latest status changes of an issue, not the earliest: the last one is what counts", async () => {
    const { github, run } = spike()
    await run()
    const documents = github.calls.flat().filter((argument) => argument.startsWith("query=query StatusChanges"))
    expect(documents).toHaveLength(3)
    for (const document of documents) {
      expect(document).toContain("timelineItems(last: 100, itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT])")
    }
  })

  it("says what the last change of status of an issue went to, beside the status the item has now", async () => {
    const report = await spike({ project: board, statusChanges: BOARD_CHANGES }).run()
    expect(report.history).toMatchObject({ issuesAsked: 7, archivedAmongThem: 2 })
    expect(report.history.statusChanges.ofThisProjectInDetail).toEqual({
      statusIsAnOptionOfStatus: 5,
      statusIsAnOptionOfAnotherField: 0,
      statusIsNoOption: 2,
      statusIsEmpty: 1,
      withoutStatus: 0,
      withoutPreviousStatus: 5,
      withoutTime: 0,
    })
    expect(report.history.statusChanges.lastChange).toEqual({
      issuesWithChanges: 5,
      isTheStatusOfNow: 1,
      isAnotherOptionOfStatus: 1,
      isNoOptionOfStatus: 1,
      noStatusNowAndLastIsEmpty: 1,
      noStatusNowAndLastIsAName: 1,
      issuesWithStatusAndNoChange: 1,
    })
  })

  it("asks a sample of the issues spread over the project, the archived ones first and at most a third", async () => {
    const { github, run } = spike({ project: board, statusChanges: BOARD_CHANGES, historySample: 3 })
    const report = await run()
    const asked = github.requests.filter((request) => request.name === "StatusChanges")
    // Of two archived issues one, then two of the five others: the first and the fourth, not the first two.
    expect(asked.map((request) => request.variables.issue)).toEqual(["I_B6", "I_B1", "I_B4"])
    expect(report.history).toMatchObject({ issuesAsked: 3, archivedAmongThem: 1 })
  })

  it("asks GitHub how many items it counts, with the archived ones, without them, and when not asked", async () => {
    const report = await spike({ project: board, statusChanges: BOARD_CHANGES }).run()
    expect(report.items.countedByGitHub).toEqual({ whenNotAsked: 5, archived: 2, notArchived: 5 })
    expect(report.items.read).toBe(7)
  })

  it("sends the two queries that reading a project seldom needs, from a place GitHub named", async () => {
    const { github, run } = spike()
    await run()
    const sent = (name: string) => github.requests.filter((request) => request.name === name)
    // Of the first issue that has a label, and of its item.
    expect(sent("SecondPages")).toEqual([{ name: "SecondPages", variables: { item: "PVTI_1", issue: "I_1" } }])
    expect(sent("ItemFieldValues")).toEqual([{ name: "ItemFieldValues", variables: { item: "PVTI_1", cursor: "1" } }])
    expect(sent("IssueLabels")).toEqual([{ name: "IssueLabels", variables: { issue: "I_1", cursor: "2" } }])
    const documents = github.calls
      .flat()
      .filter((argument) => /^query=query (ItemFieldValues|IssueLabels)\b/.test(argument))
    expect(documents).toEqual([`query=${QUERIES.itemFieldValues.text}`, `query=${QUERIES.issueLabels.text}`])
  })

  it("says which of those two GitHub did not answer, and when there is nothing to ask with", async () => {
    const labelled: FakeProject = {
      ...board,
      items: board.items.map((item) =>
        item.content?.kind === "issue" && item.content.number === 4
          ? { ...item, content: { ...item.content, labels: ["bug"] } }
          : item,
      ),
    }
    const refused = await spike({ project: labelled, unknown: ["IssueLabels"] }).run()
    expect(refused.requests.seldomAsked).toEqual({
      // The item of that issue has no value, so there is nothing to read on from.
      ItemFieldValues: "GitHub named no place to read on from",
      IssueLabels:
        "API_ERROR: GitHub did not answer the request (IssueLabels): gh: Field 'labels' doesn't exist on type 'Issue'",
    })
    const without = await spike({ project: board }).run()
    expect(without.requests.seldomAsked).toEqual({ problem: "no issue with a label to ask with" })
  })

  it("asks for each signed image once, though its address stands twice in the rendered text", async () => {
    const { fetched, run } = spike()
    await run()
    const signed = fetched.map(({ url }) => url).filter((url) => url.includes("private-user-images"))
    expect(signed).toEqual([SIGNED_AGAIN, SECOND_SIGNED])
  })

  it("asks GitHub to render the text an upload stands in, a comment as well as a description, and no draft", async () => {
    const { github, run } = spike()
    await run()
    const asked = github.requests.filter((request) => request.name === "Rendered")
    expect(asked.map((request) => request.variables.node)).toEqual(["I_1", "IC_3"])
  })

  it("puts no text, login, repository, or address of the project into its report or its log", async () => {
    const { lines, run } = spike()
    const written = JSON.stringify(await run()) + lines.join("\n")
    const secrets = [
      "Secret",
      "secret",
      "octocat",
      "hubot",
      "some-org",
      "frontend",
      "backend",
      "Draft text",
      "needs, comma",
      "0f8fad5b",
      "7c9e6679",
      "123e4567",
      "signed-part",
      "IC_1",
      "IC_3",
      "PVT_1",
      "I_1",
      "https://",
    ]
    for (const secret of secrets) {
      expect(written, secret).not.toContain(secret)
    }
  })

  it("MIG read-only: asks GitHub only with queries, and attachments without credentials", async () => {
    const { github, fetched, run } = spike()
    await run()
    for (const args of github.calls) {
      expect(isReadOnlyInvocation(args)).toBe(true)
    }
    expect(fetched.length).toBeGreaterThan(0)
    for (const { url, init } of fetched) {
      expect(url.startsWith("https://")).toBe(true)
      expect(init).toEqual({ redirect: "manual", headers: { Range: "bytes=0-0" } })
    }
    // The file's address led away from GitHub: that address was never asked.
    expect(fetched.some(({ url }) => url.includes("elsewhere.example.com"))).toBe(false)
    // A file of a repository is no upload: it is counted and not asked for.
    expect(fetched.some(({ url }) => url === RAW)).toBe(false)
  })

  it("asks for no attachment when told not to", async () => {
    const { fetched, run } = spike({ downloads: false })
    expect((await run()).attachments.downloads).toEqual([])
    expect(fetched).toEqual([])
  })

  it("goes on when a question is refused, and says which", async () => {
    const report = await spike({ mode: "refusing" }).run()
    expect(report.history.statusChanges.events).toBe(0)
    expect(report.history.problems).toEqual([
      "StatusChanges: API_ERROR: GitHub did not answer the request (StatusChanges): gh: Field 'previousStatus' doesn't exist on type 'ProjectV2ItemStatusChangedEvent'",
    ])
    expect(report.schema.DraftIssue).toEqual({
      problem: "API_ERROR: GitHub did not answer the request (Schema): gh: This type is not shown",
    })
    expect(report.schema.ProjectV2).toMatchObject({ kind: "OBJECT" })
    expect(report.items.countedByGitHub).toEqual({
      problem:
        "API_ERROR: GitHub did not answer the request (ItemCounts): gh: Field 'items' doesn't accept argument 'archivedStates'",
    })
    expect(report.requests.seldomAsked).toEqual({
      problem: "API_ERROR: GitHub did not answer the request (SecondPages): gh: Something went wrong",
    })
    expect(report.items.read).toBe(7)
  })
})

describe("endsInsideFence", () => {
  it("knows a fence that is never closed", () => {
    expect(endsInsideFence("text\n```\ncode")).toBe(true)
    expect(endsInsideFence("~~~~\ncode\n~~~")).toBe(true)
    expect(endsInsideFence("```js\ncode\n``` not closed: text follows")).toBe(true)
    expect(endsInsideFence("   ```\ncode\r\n")).toBe(true)
  })

  it("knows text without one", () => {
    expect(endsInsideFence("")).toBe(false)
    expect(endsInsideFence("text\n```\ncode\n```\nmore")).toBe(false)
    expect(endsInsideFence("```\ncode\n`````")).toBe(false)
    expect(endsInsideFence("~~~\n```\n~~~")).toBe(false)
    expect(endsInsideFence("    ```\nindented code, not a fence")).toBe(false)
    expect(endsInsideFence("``` inline `code` on one line")).toBe(false)
  })
})
