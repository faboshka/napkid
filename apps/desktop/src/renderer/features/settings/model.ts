import {
  type ConfigIssue,
  type ConfigUsage,
  type UsageCount,
  validateWorkspaceConfig,
  type WorkspaceConfig,
} from "@napkid/contracts"

// What the Settings view works out for itself (spec 7.2, 7.7). The main process decides everything
// again when a change is saved; this is what lets the view ask the right questions before that.

const ID_MAX_LENGTH = 32
const NONE: UsageCount = { active: 0, archived: 0 }

/**
 * An ID for a new status or priority (spec 7.2), from the name it is given: its letters and digits in
 * lower case, joined by hyphens. A name that leaves nothing, such as one in another script, gets
 * `fallback`, and an ID that is taken gets a number behind it.
 */
export function optionId(name: string, taken: readonly string[], fallback: string): string {
  const slug = name
    .normalize("NFKD")
    // A letter with an accent is the letter: the accent, now a character of its own, is dropped.
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  const base = (slug === "" ? fallback : slug).slice(0, ID_MAX_LENGTH).replace(/-+$/, "")
  if (!taken.includes(base)) {
    return base
  }
  for (let number = 2; ; number += 1) {
    const suffix = `-${number}`
    const candidate = `${base.slice(0, ID_MAX_LENGTH - suffix.length).replace(/-+$/, "")}${suffix}`
    if (!taken.includes(candidate)) {
      return candidate
    }
  }
}

/**
 * The tag among the known ones that a name differs from only by case, if there is one (spec 7.6).
 * Identity is the exact text, so the two are two tags; the user is told, not stopped.
 */
export function caseTwin(name: string, known: readonly string[]): string | null {
  const wanted = name.trim()
  return known.find((tag) => tag !== wanted && tag.toLowerCase() === wanted.toLowerCase()) ?? null
}

/** The list with one item at another position. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const result = [...list]
  const [item] = result.splice(from, 1)
  if (item === undefined || to < 0 || to >= list.length) {
    return [...list]
  }
  result.splice(to, 0, item)
  return result
}

/** How many issues carry a status or a priority, on the board and in the archive. */
export function usedBy(usage: ConfigUsage | null, kind: "statuses" | "priorities", id: string): UsageCount {
  return usage?.[kind][id] ?? NONE
}

export function usageText(count: UsageCount): string {
  const total = count.active + count.archived
  if (total === 0) {
    return "Not in use"
  }
  const issues = total === 1 ? "1 issue" : `${total} issues`
  return count.archived === 0 ? issues : `${issues}, ${count.archived} of them archived`
}

export function isChanged(current: WorkspaceConfig, draft: WorkspaceConfig): boolean {
  return JSON.stringify(current) !== JSON.stringify(draft)
}

/** What is wrong with a configuration by the rules of spec 7.2. Empty when it can be saved. */
export function configIssues(draft: WorkspaceConfig): ConfigIssue[] {
  const result = validateWorkspaceConfig(draft)
  return result.ok ? [] : result.issues
}

/** A fault of a configuration with the place it is in, in the words of the form. */
export function issueText(issue: ConfigIssue, draft: WorkspaceConfig): string {
  const [section, key, index, field] = issue.path.split(".")
  const option = (kind: "statuses" | "priorities"): string => {
    const found = draft[kind].options[Number(index)]
    const word = kind === "statuses" ? "Status" : "Priority"
    return found === undefined ? word : `${word} "${found.name.trim() === "" ? found.id : found.name}"`
  }
  let place: string
  if (section === "workspace") {
    place = "Workspace name"
  } else if ((section === "statuses" || section === "priorities") && key === "options" && index !== undefined) {
    place = field === undefined ? option(section) : `${option(section)}, ${field}`
  } else if (section === "statuses") {
    place = key === "default" ? "Default status" : "Statuses"
  } else if (section === "priorities") {
    place = key === "default" ? "Default priority" : "Priorities"
  } else if (section === "archiving") {
    place = "Days before archiving"
  } else if (section === "configuration_history") {
    place = "Versions to keep"
  } else {
    place = issue.path
  }
  return `${place}: ${issue.message}`
}

/** What saving a draft does to issue files (spec 7.7), as far as the counts can tell. */
export interface Impact {
  /** Statuses and priorities that are deleted while issues carry them: each needs an answer. */
  readonly deletedStatuses: readonly string[]
  readonly deletedPriorities: readonly string[]
  /** Statuses that change their category while issues carry them. */
  readonly recategorized: readonly string[]
  /** The most issue files the change can rewrite. An issue that two of the above concern counts twice. */
  readonly issues: UsageCount
}

export function impactOf(current: WorkspaceConfig, draft: WorkspaceConfig, usage: ConfigUsage | null): Impact {
  const inUse = (kind: "statuses" | "priorities", id: string): boolean => {
    const count = usedBy(usage, kind, id)
    return count.active + count.archived > 0
  }
  const after = new Map(draft.statuses.options.map((option) => [option.id, option]))
  const priorities = new Set(draft.priorities.options.map((option) => option.id))
  const deletedStatuses = current.statuses.options
    .map((option) => option.id)
    .filter((id) => !after.has(id) && inUse("statuses", id))
  const deletedPriorities = current.priorities.options
    .map((option) => option.id)
    .filter((id) => !priorities.has(id) && inUse("priorities", id))
  const recategorized = current.statuses.options
    .filter((option) => {
      const now = after.get(option.id)
      return now !== undefined && now.category !== option.category && inUse("statuses", option.id)
    })
    .map((option) => option.id)
  const counts = [
    ...[...deletedStatuses, ...recategorized].map((id) => usedBy(usage, "statuses", id)),
    ...deletedPriorities.map((id) => usedBy(usage, "priorities", id)),
  ]
  return {
    deletedStatuses,
    deletedPriorities,
    recategorized,
    issues: counts.reduce(
      (sum, count) => ({ active: sum.active + count.active, archived: sum.archived + count.archived }),
      NONE,
    ),
  }
}

/** The question before a save that rewrites issue files; `null` when it rewrites none. */
export function rewriteQuestion(impact: Impact): string | null {
  const total = impact.issues.active + impact.issues.archived
  if (total === 0) {
    return null
  }
  const where =
    impact.issues.archived === 0
      ? "on the board"
      : impact.issues.active === 0
        ? "in the archive"
        : `${impact.issues.active} on the board and ${impact.issues.archived} in the archive`
  const files = total === 1 ? "1 issue file" : `up to ${total} issue files`
  return `Saving rewrites ${files} (${where}). Each rewritten issue gets a revision. Issues in the trash are not touched.`
}

export function savedText(rewritten: number): string {
  if (rewritten === 0) {
    return "Saved."
  }
  return rewritten === 1 ? "Saved. 1 issue was rewritten." : `Saved. ${rewritten} issues were rewritten.`
}
