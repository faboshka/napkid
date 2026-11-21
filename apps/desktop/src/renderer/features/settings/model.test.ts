import { type ConfigUsage, defaultWorkspaceConfig, OPTION_ID, type WorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import {
  caseTwin,
  configIssues,
  impactOf,
  isChanged,
  issueText,
  moved,
  optionId,
  rewriteQuestion,
  savedText,
  usageText,
  usedBy,
} from "./model"

const saved = defaultWorkspaceConfig("Board")

function changed(change: (config: WorkspaceConfig) => void): WorkspaceConfig {
  const config = structuredClone(saved)
  change(config)
  return config
}

const usage: ConfigUsage = {
  statuses: { todo: { active: 2, archived: 1 }, done: { active: 0, archived: 4 }, backlog: { active: 1, archived: 0 } },
  priorities: { high: { active: 3, archived: 0 } },
}

describe("settings model", () => {
  it("makes an ID from a name: lower case, hyphens, never taken, always valid (spec 7.2)", () => {
    expect(optionId("In Review", [], "status")).toBe("in-review")
    expect(optionId("  Won't fix!  ", [], "status")).toBe("won-t-fix")
    expect(optionId("Résumé 2", [], "status")).toBe("resume-2")
    expect(optionId("Todo", ["todo"], "status")).toBe("todo-2")
    expect(optionId("Todo", ["todo", "todo-2"], "status")).toBe("todo-3")
    // A name that leaves nothing, such as one in another script, gets the fallback.
    expect(optionId("مؤجل", [], "status")).toBe("status")
    expect(optionId("***", ["priority"], "priority")).toBe("priority-2")
    const long = optionId("x".repeat(60), [], "status")
    expect(long).toHaveLength(32)
    const taken = optionId("x".repeat(60), [long], "status")
    expect(taken).toHaveLength(32)
    expect(taken.endsWith("-2")).toBe(true)
    for (const id of [long, taken, optionId("a - b", [], "s"), optionId("9 lives", [], "s")]) {
      expect(id).toMatch(OPTION_ID)
    }
  })

  it("finds the tag that a name differs from only by case (spec 7.6)", () => {
    expect(caseTwin("release", ["Release", "backend"])).toBe("Release")
    expect(caseTwin("  RELEASE ", ["backend", "release"])).toBe("release")
    // The same text is the same tag, and no twin of itself.
    expect(caseTwin("release", ["release"])).toBeNull()
    expect(caseTwin("release", ["release", "Release"])).toBe("Release")
    expect(caseTwin("other", ["release"])).toBeNull()
    expect(caseTwin("", ["release"])).toBeNull()
  })

  it("moves an item within a list, and leaves the list alone for a place that is not there", () => {
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"])
    expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"])
    expect(moved(["a", "b", "c"], 1, 1)).toEqual(["a", "b", "c"])
    expect(moved(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"])
    expect(moved(["a", "b", "c"], 2, 3)).toEqual(["a", "b", "c"])
    expect(moved(["a"], 5, 0)).toEqual(["a"])
  })

  it("says how many issues carry a status or a priority", () => {
    expect(usedBy(usage, "statuses", "todo")).toEqual({ active: 2, archived: 1 })
    expect(usedBy(usage, "statuses", "nobody")).toEqual({ active: 0, archived: 0 })
    expect(usedBy(null, "priorities", "high")).toEqual({ active: 0, archived: 0 })
    expect(usageText({ active: 0, archived: 0 })).toBe("Not in use")
    expect(usageText({ active: 1, archived: 0 })).toBe("1 issue")
    expect(usageText({ active: 2, archived: 1 })).toBe("3 issues, 1 of them archived")
    expect(usageText({ active: 0, archived: 4 })).toBe("4 issues, 4 of them archived")
  })

  it("knows a draft from the configuration it started as, and what is wrong with it", () => {
    expect(isChanged(saved, structuredClone(saved))).toBe(false)
    const draft = changed((config) => {
      config.workspace.name = ""
      config.statuses.default = "done"
      config.archiving.automatic.after_days = 0
    })
    expect(isChanged(saved, draft)).toBe(true)
    expect(configIssues(saved)).toEqual([])
    expect(configIssues(draft).map((issue) => issueText(issue, draft))).toEqual([
      "Workspace name: Must be one line of 1 to 100 characters.",
      "Days before archiving: A whole number of days from 1 to 3650.",
      "Default status: The default status must be in the active category.",
    ])
  })

  it("names the place of a fault in the words of the form", () => {
    const draft = changed((config) => {
      const [first, second] = config.statuses.options
      if (first !== undefined && second !== undefined) {
        first.name = ""
        second.color = "blue"
      }
      config.priorities.options.push({ id: "low", name: "Low again", color: "#000000" })
      config.configuration_history.max_revisions = 0
      config.priorities.default = "nowhere"
    })
    expect(configIssues(draft).map((issue) => issueText(issue, draft))).toEqual([
      'Status "backlog", name: Must be one line of 1 to 40 characters.',
      'Status "Todo", color: A color is written as #RRGGBB.',
      "Versions to keep: A whole number from 1, or no limit.",
      'Priorities: The priority ID "low" is used more than once.',
      'Default priority: The default priority "nowhere" does not exist.',
    ])
    expect(issueText({ path: "something.else", message: "Odd." }, draft)).toBe("something.else: Odd.")
  })

  it("finds what a save rewrites: deleted options in use, and statuses that change their category", () => {
    const nothing = changed((config) => {
      config.workspace.name = "Renamed"
      config.statuses.options.reverse()
      config.statuses.options = config.statuses.options.filter((option) => option.id !== "in-review")
    })
    expect(impactOf(saved, nothing, usage)).toEqual({
      deletedStatuses: [],
      deletedPriorities: [],
      recategorized: [],
      issues: { active: 0, archived: 0 },
    })
    expect(rewriteQuestion(impactOf(saved, nothing, usage))).toBeNull()

    const draft = changed((config) => {
      config.statuses.options = config.statuses.options.filter((option) => option.id !== "todo")
      config.priorities.options = config.priorities.options.filter((option) => !["high", "low"].includes(option.id))
      for (const option of config.statuses.options) {
        if (option.id === "done" || option.id === "in-progress") {
          option.category = option.category === "active" ? "completed" : "active"
        }
      }
    })
    const impact = impactOf(saved, draft, usage)
    // "low" and "in-progress" are carried by nothing, so they are no concern.
    expect(impact).toEqual({
      deletedStatuses: ["todo"],
      deletedPriorities: ["high"],
      recategorized: ["done"],
      issues: { active: 5, archived: 5 },
    })
    expect(rewriteQuestion(impact)).toBe(
      "Saving rewrites up to 10 issue files (5 on the board and 5 in the archive). Each rewritten issue gets a revision. Issues in the trash are not touched.",
    )
    // Without the counts nothing is known to be in use.
    expect(impactOf(saved, draft, null).issues).toEqual({ active: 0, archived: 0 })
  })

  it("words the question for one file, for the board alone, and for the archive alone", () => {
    const question = (active: number, archived: number) =>
      rewriteQuestion({ deletedStatuses: [], deletedPriorities: [], recategorized: [], issues: { active, archived } })
    expect(question(1, 0)).toContain("rewrites 1 issue file (on the board).")
    expect(question(3, 0)).toContain("rewrites up to 3 issue files (on the board).")
    expect(question(0, 2)).toContain("rewrites up to 2 issue files (in the archive).")
    expect(question(0, 0)).toBeNull()
  })

  it("says what a change did", () => {
    expect(savedText(0)).toBe("Saved.")
    expect(savedText(1)).toBe("Saved. 1 issue was rewritten.")
    expect(savedText(12)).toBe("Saved. 12 issues were rewritten.")
  })
})
