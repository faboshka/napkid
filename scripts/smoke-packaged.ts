import { spawnSync } from "node:child_process"
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { findSmokeProblems } from "./smoke-result.ts"

// Starts the unpacked build that `pnpm package` produced for this machine in smoke-test mode and
// checks what it reports about itself (spec 18.2). The app is driven this way, not by a test runner,
// because the fuses of a release build forbid the inspector a test runner needs (docs/adr/0002).

const TIMEOUT_MS = 120_000
const desktop = join(import.meta.dirname, "..", "apps", "desktop")
const manifest = JSON.parse(readFileSync(join(desktop, "package.json"), "utf8")) as { version: string }

const EXECUTABLES: Readonly<Partial<Record<NodeJS.Platform, string>>> = {
  darwin: "release/mac*/napkid.app/Contents/MacOS/napkid",
  win32: "release/win*-unpacked/napkid.exe",
  linux: "release/linux*-unpacked/napkid",
}

function findExecutable(): string {
  const pattern = EXECUTABLES[process.platform]
  if (pattern === undefined) {
    throw new Error(`No packaged build is defined for ${process.platform}.`)
  }
  // Output directories of other architectures carry the architecture in their name; x64 carries none.
  const forThisMachine = globSync(pattern, { cwd: desktop }).filter((candidate) => {
    const directory = candidate.replaceAll("\\", "/").split("/")[1] ?? ""
    return process.arch === "x64" ? !/arm64|armv7l|ia32/.test(directory) : directory.includes(process.arch)
  })
  const [executable] = forThisMachine
  if (executable === undefined) {
    throw new Error(
      `No unpacked build for ${process.platform} ${process.arch} under apps/desktop/release. Run: pnpm package`,
    )
  }
  return join(desktop, executable)
}

const executable = findExecutable()
const workDirectory = mkdtempSync(join(tmpdir(), "napkid-smoke-"))
const resultPath = join(workDirectory, "result.json")
let problems: string[]

try {
  console.log(`Starting ${executable}`)
  const run = spawnSync(
    executable,
    [`--user-data-dir=${join(workDirectory, "user-data")}`, `--smoke-test=${resultPath}`],
    {
      stdio: "inherit",
      timeout: TIMEOUT_MS,
    },
  )
  let result: unknown
  try {
    result = JSON.parse(readFileSync(resultPath, "utf8"))
  } catch {
    result = { completed: false, error: `The app wrote no result (exit code ${run.status}, signal ${run.signal}).` }
  }
  problems = findSmokeProblems(result, { version: manifest.version, platform: process.platform })
  if (run.status !== 0) {
    problems.push(`The app exited with code ${run.status} (signal ${run.signal}).`)
  }
} finally {
  // On Windows the runtime can hold files for a moment after it exits.
  rmSync(workDirectory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
}

if (problems.length > 0) {
  console.error(`Packaged smoke test FAILED:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`)
  process.exit(1)
}
console.log(`Packaged smoke test passed: napkid ${manifest.version} on ${process.platform} ${process.arch}.`)
