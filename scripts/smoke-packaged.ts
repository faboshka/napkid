import { spawnSync } from "node:child_process"
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fuseProblems, RELEASE_FUSES } from "./fuses.ts"
import { findSmokeProblems, SMOKE_ISSUE_TITLE } from "./smoke-result.ts"

// Starts the unpacked build that `pnpm package` produced for this machine in smoke-test mode, lets it
// make a workspace and an issue and quit, and checks what it reports about itself, what it left on
// disk, and what the build is made of (spec 18.2). The app is driven this way, not by a test runner,
// because the fuses of a release build forbid the inspector a test runner needs (docs/_internal/adr/0002).

const TIMEOUT_MS = 180_000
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

/**
 * Where the files beside the app's archive are, which binary holds the fuses, and, where an app is a
 * signed bundle, the bundle.
 */
function partsOf(executable: string): { resources: string; fused: string; bundle: string | null } {
  if (process.platform === "darwin") {
    const contents = dirname(dirname(executable))
    return {
      resources: join(contents, "Resources"),
      fused: join(contents, "Frameworks", "Electron Framework.framework", "Electron Framework"),
      bundle: dirname(contents),
    }
  }
  return { resources: join(dirname(executable), "resources"), fused: executable, bundle: null }
}

const executable = findExecutable()
const { resources, fused, bundle } = partsOf(executable)
const workDirectory = mkdtempSync(join(tmpdir(), "napkid-smoke-"))
const resultPath = join(workDirectory, "result.json")
const workspace = join(workDirectory, "workspace")
const marker = join(workDirectory, "node-options-were-read.txt")
const preload = join(workDirectory, "preload.cjs")
let problems: string[]

try {
  mkdirSync(workspace)
  // What a release build must not do, asked of it in earnest: if it read these, the marker would be
  // written, the app would stop for a debugger, or it would be a plain Node.js and report nothing.
  writeFileSync(preload, `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "read")\n`)
  console.log(`Starting ${executable}`)
  const run = spawnSync(
    executable,
    [
      `--user-data-dir=${join(workDirectory, "user-data")}`,
      `--smoke-test=${resultPath}`,
      `--smoke-workspace=${workspace}`,
      "--inspect-brk=0",
    ],
    {
      stdio: "inherit",
      timeout: TIMEOUT_MS,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: `--require=${preload}` },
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
  if (existsSync(marker)) {
    problems.push("The build read NODE_OPTIONS from the environment.")
  }

  // What the app said it did is on disk, where another program finds it, and the workspace is let go of.
  const issue = join(workspace, "000001.md")
  if (!existsSync(issue) || !readFileSync(issue, "utf8").includes(`title: "${SMOKE_ISSUE_TITLE}"`)) {
    problems.push("The issue the app made is not in the workspace folder as 000001.md with its title.")
  }
  if (!existsSync(join(workspace, ".napkid", "config.yaml"))) {
    problems.push("The workspace the app made has no configuration.")
  }
  if (existsSync(join(workspace, ".napkid", "lock"))) {
    problems.push("The app quit and left the lock of the workspace behind.")
  }

  // What the build is made of (spec 14.2, 16.3).
  problems.push(...fuseProblems(readFileSync(fused), RELEASE_FUSES))
  for (const name of ["THIRD-PARTY-NOTICES.txt", "LICENSE.napkid.txt"]) {
    if (!existsSync(join(resources, name)) || readFileSync(join(resources, name)).byteLength === 0) {
      problems.push(`The build does not carry ${name}.`)
    }
  }

  // The signature of a macOS build is ad hoc (docs/_internal/adr/0002), and it has to hold for the whole bundle:
  // every file sealed, every helper signed, and the binary that holds the fuses signed after they were
  // set. Starting the app does not show that on every machine, and only the build for this processor
  // is started at all, so each build that was made is verified. A build without it is refused as
  // damaged where it was downloaded, and is ended as it starts on Apple silicon.
  for (const built of bundle === null ? [] : globSync("release/mac*/napkid.app", { cwd: desktop })) {
    const verify = spawnSync("codesign", ["--verify", "--deep", "--strict", join(desktop, built)], { encoding: "utf8" })
    if (verify.status !== 0) {
      const reason = verify.error === undefined ? verify.stderr.trim() : String(verify.error)
      problems.push(`The signature of ${built} does not hold for the whole bundle: ${reason}`)
    }
  }
} finally {
  // On Windows the runtime can hold files for a moment after it exits.
  rmSync(workDirectory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
}

if (problems.length > 0) {
  console.error(`Packaged smoke test FAILED:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`)
  process.exit(1)
}
console.log(
  `Packaged smoke test passed: napkid ${manifest.version} on ${process.platform} ${process.arch} started, made a workspace and an issue, and quit; its fuses are set${
    bundle === null ? "" : ", the signature of every macOS build holds for the whole bundle,"
  } and its notices are in it.`,
)
