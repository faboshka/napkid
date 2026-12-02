import { isBuiltin } from "node:module"
import { BUNDLE_NOTICES_HEADING } from "./notices.ts"

// What can be said about the migrator's one file by reading it, and about a run of it by what the
// run left (migrator spec 30.3). The scripts that assemble the file and try it use these.

export const FIRST_LINE = "#!/usr/bin/env node"

/** The name of the file in a release: the version in it is that of the app it is released with. */
export function releaseFileName(version: string): string {
  return `napkid-migrate-${version}.js`
}

const IMPORTED = /^(?:import|export)\b[^"'\n]*["']([^"'\n]+)["'];?[ \t]*$/gm
const REQUIRED = /\b(?:import|require|__require)\(\s*["']([^"'\n]+)["']\s*\)/g

/** The modules the file asks its runtime for: what it imports and what it requires, each once. */
export function modulesAskedFor(text: string): string[] {
  const names = [...text.matchAll(IMPORTED), ...text.matchAll(REQUIRED)].flatMap((match) => match[1] ?? [])
  return [...new Set(names)].sort()
}

/** What stands against handing the built file out as the whole program. Empty when nothing does. */
export function bundleProblems(text: string): string[] {
  const problems: string[] = []
  if (!text.startsWith(`${FIRST_LINE}\n`)) {
    problems.push(`The file does not begin with the line "${FIRST_LINE}", which lets a system start it.`)
  }
  for (const name of modulesAskedFor(text)) {
    if (!isBuiltin(name)) {
      problems.push(`The file asks for "${name}", which is no part of Node.js: it would not run by itself.`)
    }
  }
  return problems
}

/** What the released file lacks of the notices it has to carry (spec 16.3). */
export function noticesProblems(text: string, packages: readonly string[]): string[] {
  const start = text.indexOf(`// ${BUNDLE_NOTICES_HEADING}\n`)
  if (start === -1) {
    return ["The file does not carry its license and the notices of what is built into it."]
  }
  const lines = text.slice(start).split("\n")
  const problems: string[] = []
  if (!lines.includes("// MIT License")) {
    problems.push("The notices of the file do not hold the license of napkid.")
  }
  for (const name of packages) {
    // An entry begins with the name of the package and its version.
    if (!lines.some((line) => line.startsWith(`// ${name} `))) {
      problems.push(`The notices of the file do not name ${name}, which is built into it.`)
    }
  }
  return problems
}

/** How a start of the program ended. */
export interface Run {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

/** What a start of the program must show. */
export interface Expected {
  readonly what: string
  readonly status: number
  readonly stdout: RegExp
  readonly stderr: RegExp
}

/** Where a run differs from what it must show. Empty when it does not. */
export function runProblems(expected: Expected, run: Run): string[] {
  const problems: string[] = []
  const shown = (text: string) => JSON.stringify(text.length > 200 ? `${text.slice(0, 200)}...` : text)
  if (run.status !== expected.status) {
    problems.push(`${expected.what}: it ended with code ${run.status}, and ${expected.status} was expected.`)
  }
  if (!expected.stdout.test(run.stdout)) {
    problems.push(`${expected.what}: it wrote ${shown(run.stdout)}, which is not ${expected.stdout}.`)
  }
  if (!expected.stderr.test(run.stderr)) {
    problems.push(`${expected.what}: it said ${shown(run.stderr)} of its failure, which is not ${expected.stderr}.`)
  }
  return problems
}
