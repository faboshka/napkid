import { describe, expect, it } from "vitest"
import { lifecycleCalls } from "./calls"
import { IPC_CHANNELS, IPC_EVENTS } from "./ipc/channels"
import {
  ArchiveCompletedRequestSchema,
  ArchiveCompletedResultSchema,
  EmptyTrashResultSchema,
  LifecycleChangedEventSchema,
  ReturnIssueRequestSchema,
  StoredIssueDetailSchema,
  StoredIssueRequestSchema,
  StoredIssueSchema,
  TrashIssueRequestSchema,
  TrashUsageSchema,
} from "./lifecycle"

const HASH = `sha256:${"a".repeat(64)}`
const TIME = "2026-11-12T09:00:00Z"

const row = {
  id: 7,
  name: "000007.md",
  title: "Old work",
  status: "done",
  archivedAt: TIME,
  trashedAt: null,
  problem: null,
}

const issue = {
  id: 7,
  title: "Old work",
  status: "done",
  rank: "V",
  priority: null,
  dueDate: null,
  tags: [],
  createdAt: TIME,
  updatedAt: TIME,
  completedAt: TIME,
  warnings: [],
  version: HASH,
  description: { text: "", hash: HASH },
  updates: [],
  archivedAt: TIME,
  unarchivedAt: null,
  trashedAt: null,
  restoredAt: null,
}

describe("archive and trash (spec 8.7 to 8.11)", () => {
  it("lists an issue by what the views show, and a file that cannot be read by its name and the reason", () => {
    expect(StoredIssueSchema.parse(row)).toEqual(row)
    const unreadable = { ...row, title: null, status: null, archivedAt: null, problem: "The file is not valid UTF-8." }
    expect(StoredIssueSchema.parse(unreadable)).toEqual(unreadable)
    expect(StoredIssueSchema.safeParse({ ...row, id: 0 }).success).toBe(false)
    expect(StoredIssueSchema.safeParse({ ...row, archivedAt: "last week" }).success).toBe(false)
    // No path leaves the main process (spec 14.4).
    expect(StoredIssueSchema.safeParse({ ...row, path: ".napkid/archive/000007.md" }).success).toBe(false)
  })

  it("hands an archived or trashed issue out in full, with what a deletion would remove", () => {
    const detail = { location: "archive", issue, attachments: ["shot.png"], revisions: 4 }
    expect(StoredIssueDetailSchema.parse(detail)).toEqual(detail)
    expect(StoredIssueDetailSchema.safeParse({ ...detail, location: "board" }).success).toBe(false)
    expect(StoredIssueDetailSchema.safeParse({ ...detail, revisions: -1 }).success).toBe(false)
    expect(StoredIssueDetailSchema.safeParse({ ...detail, folder: "/somewhere" }).success).toBe(false)
  })

  it("names an issue by its ID and by where it is kept", () => {
    expect(StoredIssueRequestSchema.safeParse({ id: 7, location: "trash" }).success).toBe(true)
    expect(StoredIssueRequestSchema.safeParse({ id: 7 }).success).toBe(false)
    expect(StoredIssueRequestSchema.safeParse({ id: 7, location: "history" }).success).toBe(false)
    expect(TrashIssueRequestSchema.safeParse({ id: 7, from: "board" }).success).toBe(true)
    expect(TrashIssueRequestSchema.safeParse({ id: 7, from: "archive" }).success).toBe(true)
    expect(TrashIssueRequestSchema.safeParse({ id: 7, from: "trash" }).success).toBe(false)
    expect(TrashIssueRequestSchema.safeParse({ id: 7, from: "board", path: "000007.md" }).success).toBe(false)
  })

  it("brings an issue back with replacements for what the configuration no longer has", () => {
    for (const request of [
      { id: 7 },
      { id: 7, status: "todo" },
      { id: 7, priority: "high" },
      { id: 7, status: "todo", priority: null },
    ]) {
      expect(ReturnIssueRequestSchema.safeParse(request).success, JSON.stringify(request)).toBe(true)
    }
    for (const request of [{}, { id: 7, status: null }, { id: 7, rank: "a" }, { id: 7, to: "archive" }]) {
      expect(ReturnIssueRequestSchema.safeParse(request).success, JSON.stringify(request)).toBe(false)
    }
  })

  it("counts what the trash holds", () => {
    const usage = { count: 2, markdownBytes: 900, historyBytes: 4000, attachmentBytes: 100, totalBytes: 5000 }
    expect(TrashUsageSchema.parse(usage)).toEqual(usage)
    expect(TrashUsageSchema.safeParse({ ...usage, count: -1 }).success).toBe(false)
    expect(TrashUsageSchema.safeParse({ ...usage, totalBytes: 1.5 }).success).toBe(false)
    expect(EmptyTrashResultSchema.parse({ deleted: 2 })).toEqual({ deleted: 2 })
  })

  it("asks for automatic archiving with the issues the window has unsaved text for", () => {
    expect(ArchiveCompletedRequestSchema.parse({ unsaved: [3, 9] })).toEqual({ unsaved: [3, 9] })
    expect(ArchiveCompletedRequestSchema.safeParse({}).success).toBe(false)
    expect(ArchiveCompletedRequestSchema.safeParse({ unsaved: [0] }).success).toBe(false)
    // The window cannot name what is archived, or when: the main process decides both.
    expect(ArchiveCompletedRequestSchema.safeParse({ unsaved: [], archive: [3] }).success).toBe(false)
    expect(ArchiveCompletedRequestSchema.safeParse({ unsaved: [], now: TIME }).success).toBe(false)
    expect(ArchiveCompletedResultSchema.parse({ archived: [3] })).toEqual({ archived: [3] })
  })

  it("says which list changed", () => {
    expect(LifecycleChangedEventSchema.parse({ location: "trash" })).toEqual({ location: "trash" })
    expect(LifecycleChangedEventSchema.safeParse({ location: "board" }).success).toBe(false)
    expect(IPC_EVENTS.lifecycleChanged).toBe("lifecycle:changed")
  })

  it("has a channel of its own for every call", () => {
    const channels = Object.values(lifecycleCalls).map((call) => call.channel)
    expect(new Set(channels).size).toBe(channels.length)
    expect(channels.every((channel) => channel.startsWith("lifecycle:"))).toBe(true)
    expect(Object.keys(lifecycleCalls).sort()).toEqual([
      "archive",
      "archiveCompleted",
      "deletePermanently",
      "emptyTrash",
      "get",
      "getTrashUsage",
      "listArchived",
      "listTrashed",
      "restoreFromTrash",
      "trash",
      "unarchive",
    ])
    const all = Object.values(IPC_CHANNELS)
    expect(new Set(all).size).toBe(all.length)
  })
})
