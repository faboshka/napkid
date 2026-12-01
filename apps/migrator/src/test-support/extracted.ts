import type { Environment } from "@napkid/core"
import type {
  ExtractedComment,
  ExtractedField,
  ExtractedFieldValue,
  ExtractedHistory,
  ExtractedItem,
  ExtractedProject,
  ExtractedStatusChange,
} from "../github/types.ts"

// A project as the extraction hands it on, made by hand for the tests of what follows the extraction.

export const STATUS: ExtractedField = {
  id: "F_status",
  name: "Status",
  dataType: "SINGLE_SELECT",
  options: [
    { id: "O_todo", name: "Todo", color: "GRAY" },
    { id: "O_doing", name: "In progress", color: "YELLOW" },
    { id: "O_done", name: "Done", color: "GREEN" },
  ],
}
export const PRIORITY: ExtractedField = {
  id: "F_priority",
  name: "Priority",
  dataType: "SINGLE_SELECT",
  options: [
    { id: "O_high", name: "High", color: "RED" },
    { id: "O_low", name: "Low", color: "BLUE" },
  ],
}
export const DUE: ExtractedField = { id: "F_due", name: "Target date", dataType: "DATE", options: null }

export const status = (optionId: string): ExtractedFieldValue => ({
  kind: "single-select",
  fieldId: "F_status",
  optionId,
})
export const priority = (optionId: string): ExtractedFieldValue => ({
  kind: "single-select",
  fieldId: "F_priority",
  optionId,
})
export const due = (date: string): ExtractedFieldValue => ({ kind: "date", fieldId: "F_due", date })

export function comment(number: number, more: Partial<ExtractedComment> = {}): ExtractedComment {
  return {
    id: `IC_${number}`,
    body: `Comment ${number}`,
    createdAt: `2026-03-0${number}T10:00:00Z`,
    lastEditedAt: null,
    author: "octocat",
    url: `https://github.com/some-org/frontend/issues/1#issuecomment-${number}`,
    ...more,
  }
}

export function issue(
  number: number,
  more: Partial<ExtractedItem> = {},
  repository = "some-org/frontend",
): ExtractedItem {
  return {
    projectItemId: `PVTI_${repository}_${number}`,
    archived: false,
    title: `Issue ${number}`,
    body: `Body of ${number}`,
    createdAt: `2026-01-0${number}T03:04:05Z`,
    updatedAt: "2026-02-03T04:05:06Z",
    labels: [],
    comments: [],
    fieldValues: [],
    source: {
      kind: "issue",
      repository,
      number,
      nodeId: `I_${repository}_${number}`,
      url: `https://github.com/${repository}/issues/${number}`,
      author: "octocat",
    },
    ...more,
  }
}

export function draft(number: number, more: Partial<ExtractedItem> = {}): ExtractedItem {
  return {
    projectItemId: `PVTI_draft_${number}`,
    archived: false,
    title: `Draft ${number}`,
    body: "",
    createdAt: `2026-01-0${number}T03:04:05Z`,
    updatedAt: "2026-02-03T04:05:06Z",
    labels: [],
    comments: [],
    fieldValues: [],
    source: { kind: "draft", draftIssueId: `DI_${number}`, author: "octocat" },
    ...more,
  }
}

export function projectOf(items: readonly ExtractedItem[], more: Partial<ExtractedProject> = {}): ExtractedProject {
  return {
    id: "PVT_1",
    number: 12,
    title: "Project Alpha",
    url: "https://github.com/orgs/some-org/projects/12",
    owner: { type: "organization", login: "some-org" },
    fields: [STATUS, PRIORITY, DUE],
    items,
    skipped: [],
    usage: { requests: 3, cost: 3, remaining: 4997 },
    ...more,
  }
}

/** A change of status on a day of April 2026, from "Todo" unless said otherwise. */
export function statusChange(day: number, to: string | null, from: string | null = "Todo"): ExtractedStatusChange {
  return { id: `SC_${day}`, at: `2026-04-0${day}T09:00:00Z`, from, to }
}

/** What was read of the past: changes by the ID of the project item, and the items that could not be read. */
export function historyOf(
  changes: Readonly<Record<string, readonly ExtractedStatusChange[]>>,
  unread: Readonly<Record<string, string>> = {},
  ofOtherProjects = 0,
): ExtractedHistory {
  return {
    changes: new Map(Object.entries(changes)),
    unread: new Map(Object.entries(unread)),
    ofOtherProjects,
  }
}

/** What a project without a change of status on record reads as: every issue asked, none with a change. */
export function noChanges(project: ExtractedProject): ExtractedHistory {
  const issues = project.items.filter((item) => item.source.kind === "issue")
  return historyOf(Object.fromEntries(issues.map((item) => [item.projectItemId, []])))
}

/** The moment the tests migrate at. */
export const MIGRATED_AT = "2026-12-01T08:00:00Z"

/** An environment for the core with a clock that stands still and IDs that count. */
export function fixedEnvironment(): Environment {
  let counter = 1
  return {
    now: () => Date.parse(MIGRATED_AT),
    randomId: () => `00000000-0000-4000-8000-${String(counter++).padStart(12, "0")}`,
    hostName: "test-host",
    processId: 100,
    appVersion: "0.0.0-test",
    isProcessAlive: () => false,
    repeat: () => () => undefined,
    after: () => () => undefined,
    log: () => undefined,
  }
}
