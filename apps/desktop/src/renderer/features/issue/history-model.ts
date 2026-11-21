import type { RevisionEvent, RevisionInfo, WorkspaceConfig } from "@napkid/contracts"

// How revisions are put into words (spec 9.4). Pure functions of the metadata and the configuration.

type Value = string | readonly string[] | null

const FIELD_LABELS = {
  title: "Title",
  status: "Status",
  priority: "Priority",
  due_date: "Due date",
  tags: "Tags",
  completed_at: "Completion time",
}

/** A stored value as the user knows it: the name of a status or priority, or the value itself. */
function shown(field: keyof typeof FIELD_LABELS, value: string, config: WorkspaceConfig): string {
  // An ID that the configuration no longer has is shown as it is (spec 9.4).
  if (field === "status") {
    return config.statuses.options.find((option) => option.id === value)?.name ?? value
  }
  if (field === "priority") {
    return config.priorities.options.find((option) => option.id === value)?.name ?? value
  }
  if (field === "completed_at") {
    return formatRevisionTime(value)
  }
  return field === "title" ? `"${value}"` : value
}

function valueText(field: keyof typeof FIELD_LABELS, value: Value, config: WorkspaceConfig): string | null {
  if (value === null || (typeof value !== "string" && value.length === 0)) {
    return null
  }
  return typeof value === "string" ? shown(field, value, config) : value.join(", ")
}

/** One event of a revision as a sentence. */
export function describeEvent(
  event: RevisionEvent,
  info: Pick<RevisionInfo, "source">,
  config: WorkspaceConfig,
): string {
  switch (event.type) {
    case "issue_created":
      return info.source === "external" ? "Issue file found, written outside napkid" : "Issue created"
    case "external_change":
      return "Changed outside napkid"
    case "description_changed":
      return "Description updated"
    case "rank_changed":
      return "Moved within its column"
    case "field_changed": {
      const label = FIELD_LABELS[event.field]
      const from = valueText(event.field, event.from, config)
      const to = valueText(event.field, event.to, config)
      if (from === null) {
        return to === null ? `${label} changed` : `${label} set to ${to}`
      }
      return to === null ? `${label} cleared (was ${from})` : `${label} changed from ${from} to ${to}`
    }
    case "update_added":
      return "Update added"
    case "update_edited":
      return "Update edited"
    case "update_deleted":
      return "Update deleted"
    case "update_restored":
      return "Update restored"
    case "revision_restored":
      return `Restored to revision ${event.revision}`
    case "archived":
      return info.source === "automatic" ? "Archived automatically" : "Archived"
    case "unarchived":
      return "Brought back from the archive"
    case "trashed":
      return "Moved to the trash"
    case "restored_from_trash":
      return "Restored from the trash"
    case "unknown":
      return `Changed (${event.name})`
  }
}

/** What a revision did, in one line. One whose metadata cannot be read says so. */
export function summarize(info: RevisionInfo, config: WorkspaceConfig): string {
  if (info.events.length === 0) {
    return info.damaged ? "Not readable" : "Changed"
  }
  return info.events.map((event) => describeEvent(event, info, config)).join("; ")
}

/** A revision that only moved the issue within its column. The Activity view folds these (spec 9.4). */
export function isReorderOnly(info: RevisionInfo): boolean {
  return info.events.length > 0 && info.events.every((event) => event.type === "rank_changed")
}

export function formatRevisionTime(timestamp: string | null): string {
  return timestamp === null
    ? "Unknown time"
    : new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

export const SOURCE_LABELS: Readonly<Record<NonNullable<RevisionInfo["source"]>, string>> = {
  application: "napkid",
  external: "another program",
  automatic: "napkid, automatically",
  // A change to the configuration or to a tag, which rewrote the issue with others (spec 7.7).
  migration: "a change in Settings",
}
