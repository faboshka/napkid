import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { bundleProblems, type Expected, noticesProblems, releaseFileName, runProblems } from "./migrator-bundle.ts"

// Tries the file of the migrator that a release holds (migrator spec 29, 30.3): copied to a folder
// that has nothing of the repository, and started there with Node.js. It shows that the one file is
// the whole program on this system. It asks GitHub nothing: every start ends before a request.
//
// A whole migration is not among the starts. That needs a program that answers as `gh` does, and on
// Windows only an .exe can be started without a shell. The tests drive the whole run, on every
// system, from the command line down to real folders.

const TIMEOUT_MS = 60_000
const root = join(import.meta.dirname, "..")
const version = (JSON.parse(readFileSync(join(root, "apps", "desktop", "package.json"), "utf8")) as { version: string })
  .version
const released = join(root, "apps", "migrator", "release", releaseFileName(version))
if (!existsSync(released)) {
  console.error(`apps/migrator/release/${releaseFileName(version)} is not there. Run: pnpm package:migrator`)
  process.exit(1)
}

// A space and a letter beyond ASCII in the path, as the folder of a user may have (spec 29).
const work = mkdtempSync(join(tmpdir(), "napkid migrate smoke ü-"))
const program = join(work, releaseFileName(version))
const project = "https://github.com/orgs/some-org/projects/1"
const problems: string[] = []

function start(expected: Expected, args: readonly string[], nodeArguments: readonly string[] = []): void {
  // From its own folder, so that nothing is found by its place in the repository.
  const run = spawnSync(process.execPath, [...nodeArguments, program, ...args], {
    cwd: work,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
  })
  if (run.error !== undefined) {
    problems.push(`${expected.what}: it could not be started (${String(run.error)}).`)
    return
  }
  problems.push(...runProblems(expected, run))
}

const NOTHING = /^$/
const escaped = version.replaceAll(".", "\\.")

try {
  copyFileSync(released, program)
  const text = readFileSync(program, "utf8")
  problems.push(...bundleProblems(text), ...noticesProblems(text, ["yaml", "zod"]))

  start(
    {
      what: "Asked for its version",
      status: 0,
      stdout: new RegExp(`^napkid-migrate ${escaped} \\(writes workspace format [0-9]+\\)\\r?\\n$`),
      stderr: NOTHING,
    },
    ["--version"],
  )
  start(
    { what: "Asked for its help", status: 0, stdout: /napkid-migrate github --project <address>/, stderr: NOTHING },
    ["--help"],
  )
  start({ what: "Started with nothing to do", status: 2, stdout: NOTHING, stderr: /^ARGUMENTS_INVALID: / }, [])
  start({ what: "Given an address that is no project", status: 2, stdout: NOTHING, stderr: /^PROJECT_URL_INVALID: / }, [
    "github",
    "--project",
    "https://example.com/not-a-project",
    "--output",
    join(work, "never"),
  ])

  // The destination is looked at before anything is started or asked.
  const taken = join(work, "taken")
  mkdirSync(taken)
  start(
    {
      what: "Given an output folder that exists",
      status: 1,
      stdout: /^napkid GitHub migrator/,
      stderr: /^OUTPUT_UNUSABLE: /,
    },
    ["github", "--project", project, "--output", taken],
  )
  if (readdirSync(taken).length > 0) {
    problems.push("Given an output folder that exists: something was written into it.")
  }

  // A real program is started in the place of `gh`, without a shell: Node.js itself, whose answer
  // to --version is not that of the GitHub CLI. The run ends there, before anything is asked.
  const created = join(work, "new workspace")
  start(
    {
      what: "Given a program that is not the GitHub CLI",
      status: 1,
      stdout: /Checking GitHub CLI\.\.\./,
      stderr: /^GH_FAILED: The executable did not answer as the GitHub CLI does\. Check --gh\./,
    },
    ["github", "--project", project, "--output", created, "--gh", process.execPath],
  )
  start(
    {
      what: "Given a GitHub CLI that is not there",
      status: 1,
      stdout: /Checking GitHub CLI\.\.\./,
      stderr: /^GH_NOT_FOUND: The GitHub CLI was not found/,
    },
    ["github", "--project", project, "--output", created, "--gh", join(work, "no-such-gh")],
  )
  if (existsSync(created)) {
    problems.push("A run that failed before it read anything left a folder behind.")
  }

  // Under an older Node.js the program says so and does nothing else. The older one is played by
  // this one, told another number before the program is loaded.
  const older = join(work, "older-node.cjs")
  writeFileSync(older, 'Object.defineProperty(process.versions, "node", { value: "20.11.0" })\n')
  start(
    {
      what: "Started under a Node.js that is too old",
      status: 1,
      stdout: NOTHING,
      stderr: /^napkid-migrate needs Node\.js 24 or newer\. This is Node\.js 20\.11\.0\.\r?\n$/,
    },
    ["--version"],
    ["--require", older],
  )
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
}

if (problems.length > 0) {
  console.error(`Smoke test of the migrator FAILED:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`)
  process.exit(1)
}
console.log(
  `Smoke test of the migrator passed: ${releaseFileName(version)} on ${process.platform} ${process.arch}, away from the repository, is the whole program: it carries its notices, asks for nothing but Node.js, answers for its version and its help, refuses what it cannot use, starts a program in the place of gh, and says what it needs under an older Node.js.`,
)
