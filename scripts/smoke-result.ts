export interface SmokeExpectation {
  readonly version: string
  readonly platform: string
}

/**
 * The groups of the preload API, in the order the preload script defines them. A group that appears
 * without being added here on purpose fails the packaged build, like one that goes missing.
 */
export const API_GROUPS = [
  "app",
  "workspace",
  "issues",
  "attachments",
  "history",
  "lifecycle",
  "configHistory",
  "tags",
  "recovery",
] as const

/** The issue that the packaged build makes in its smoke test. */
export const SMOKE_ISSUE_TITLE = "Made by the packaged build"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function same(actual: unknown, expected: unknown): boolean {
  return JSON.stringify(actual) === JSON.stringify(expected)
}

/**
 * Judges what the packaged app reported about itself in smoke-test mode.
 * Returns the problems found; an empty list means the build passed.
 */
export function findSmokeProblems(result: unknown, expected: SmokeExpectation): string[] {
  if (!isRecord(result)) {
    return ["The result is not an object."]
  }
  if (result.completed !== true) {
    return [`The app did not complete its self-check: ${String(result.error ?? "no reason given")}`]
  }
  const probe = isRecord(result.probe) ? result.probe : {}
  const problems: string[] = []

  const expectedInfo = { ok: true, data: { name: "napkid", version: expected.version, platform: expected.platform } }
  if (!same(probe.info, expectedInfo)) {
    problems.push(`app.getInfo answered ${JSON.stringify(probe.info)}, expected ${JSON.stringify(expectedInfo)}.`)
  }
  if (!same(probe.apiKeys, API_GROUPS)) {
    problems.push(`The preload API exposes ${JSON.stringify(probe.apiKeys)}, expected ${JSON.stringify(API_GROUPS)}.`)
  }
  if (!same(probe.nodeGlobals, [])) {
    problems.push(`The page can see Node.js globals: ${JSON.stringify(probe.nodeGlobals)}.`)
  }
  if (probe.heading !== "napkid") {
    problems.push(`The page did not render its heading (found ${JSON.stringify(probe.heading)}).`)
  }
  const use = isRecord(probe.use) ? probe.use : {}
  const expectedUse = { step: "done", id: 1, card: `Issue 1: ${SMOKE_ISSUE_TITLE}`, closed: true }
  if (!same(use, expectedUse)) {
    problems.push(
      use.step === "done" || use.step === undefined
        ? `Making a workspace and an issue gave ${JSON.stringify(probe.use)}, expected ${JSON.stringify(expectedUse)}.`
        : `The app could not ${String(use.step)}: ${JSON.stringify(use.answer)}.`,
    )
  }
  if (!same(result.consoleErrors, [])) {
    problems.push(`The page logged errors: ${JSON.stringify(result.consoleErrors)}.`)
  }
  return problems
}
