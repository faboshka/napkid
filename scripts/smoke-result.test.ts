import { describe, expect, it } from "vitest"
import { findSmokeProblems } from "./smoke-result.ts"

const expected = { version: "1.2.3", platform: "win32" }

function passing() {
  return {
    completed: true,
    probe: {
      info: { ok: true, data: { name: "napkid", version: "1.2.3", platform: "win32" } },
      apiKeys: [
        "app",
        "workspace",
        "issues",
        "attachments",
        "history",
        "lifecycle",
        "configHistory",
        "tags",
        "recovery",
      ],
      nodeGlobals: [] as string[],
      heading: "napkid" as string | null,
      use: { step: "done", id: 1, card: "Issue 1: Made by the packaged build", closed: true } as Record<
        string,
        unknown
      >,
    },
    consoleErrors: [] as string[],
  }
}

describe("findSmokeProblems", () => {
  it("accepts a complete, clean report", () => {
    expect(findSmokeProblems(passing(), expected)).toEqual([])
  })

  it("rejects a report that is not an object", () => {
    for (const result of [null, undefined, "ok", 1, []]) {
      expect(findSmokeProblems(result, expected)).toHaveLength(1)
    }
  })

  it("rejects an app that did not finish, and passes its reason on", () => {
    expect(findSmokeProblems({ completed: false, error: "Timed out." }, expected)).toEqual([
      "The app did not complete its self-check: Timed out.",
    ])
    expect(findSmokeProblems({}, expected)).toHaveLength(1)
  })

  it("rejects a wrong version, a wrong platform, and a failed call", () => {
    expect(findSmokeProblems(passing(), { ...expected, version: "9.9.9" })).toHaveLength(1)
    expect(findSmokeProblems(passing(), { ...expected, platform: "linux" })).toHaveLength(1)
    const failed = {
      ...passing(),
      probe: { ...passing().probe, info: { ok: false, error: { code: "INTERNAL_ERROR" } } },
    }
    expect(findSmokeProblems(failed, expected)).toHaveLength(1)
  })

  it("INV-11: rejects a page that can see Node.js", () => {
    const leaking = { ...passing(), probe: { ...passing().probe, nodeGlobals: ["require", "process"] } }
    expect(findSmokeProblems(leaking, expected)).toEqual([`The page can see Node.js globals: ["require","process"].`])
  })

  it("rejects an API surface other than the intended one", () => {
    const wider = { ...passing(), probe: { ...passing().probe, apiKeys: [...passing().probe.apiKeys, "fs"] } }
    expect(findSmokeProblems(wider, expected)).toHaveLength(1)
    const narrower = { ...passing(), probe: { ...passing().probe, apiKeys: ["app"] } }
    expect(findSmokeProblems(narrower, expected)).toEqual([
      'The preload API exposes ["app"], expected ["app","workspace","issues","attachments","history","lifecycle","configHistory","tags","recovery"].',
    ])
  })

  it("rejects a page that did not render or that logged errors", () => {
    const blank = { ...passing(), probe: { ...passing().probe, heading: null } }
    expect(findSmokeProblems(blank, expected)).toHaveLength(1)
    const noisy = { ...passing(), consoleErrors: ["Refused to apply inline style"] }
    expect(findSmokeProblems(noisy, expected)).toHaveLength(1)
  })

  it("rejects a build that could not make a workspace and an issue, and says at which step (spec 18.2)", () => {
    const withUse = (use: Record<string, unknown>) => ({ ...passing(), probe: { ...passing().probe, use } })
    expect(
      findSmokeProblems(
        withUse({ step: "create the workspace", answer: { ok: false, error: { code: "PERMISSION_DENIED" } } }),
        expected,
      ),
    ).toEqual(['The app could not create the workspace: {"ok":false,"error":{"code":"PERMISSION_DENIED"}}.'])
    // Made, and not as it should be: the wrong ID, no card on the board, a workspace that stayed open.
    for (const use of [
      { step: "done", id: 2, card: "Issue 2: Made by the packaged build", closed: true },
      { step: "done", id: 1, card: null, closed: true },
      { step: "done", id: 1, card: "Issue 1: Made by the packaged build", closed: false },
    ]) {
      const problems = findSmokeProblems(withUse(use), expected)
      expect(problems).toHaveLength(1)
      expect(problems[0]).toContain("Making a workspace and an issue gave")
    }
    // A build from before this check reports nothing about it, and does not pass for that.
    const { use: _left, ...older } = passing().probe
    expect(findSmokeProblems({ ...passing(), probe: older }, expected)).toHaveLength(1)
  })

  it("reports every problem at once", () => {
    const broken = { completed: true, probe: {}, consoleErrors: ["x"] }
    expect(findSmokeProblems(broken, expected)).toHaveLength(6)
  })
})
