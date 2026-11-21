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
  if (!same(result.consoleErrors, [])) {
    problems.push(`The page logged errors: ${JSON.stringify(result.consoleErrors)}.`)
  }
  return problems
}
