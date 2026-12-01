import { parseArgs } from "node:util"
import { SCHEMA_VERSION } from "@napkid/contracts"
import type { FileSystem } from "@napkid/core"
import { ATTACHMENT_MODES, type AttachmentMode } from "./attachments/process.ts"
import { MigratorError, type MigratorErrorCode } from "./errors.ts"
import type { GhRunner } from "./github/gh.ts"
import { parseProjectUrl } from "./github/project-url.ts"
import { type Mapping, NO_MAPPING, parseMapping } from "./mapping/mapping-file.ts"
import { migrate } from "./migration/migrate.ts"
import { MIGRATOR_VERSION } from "./version.ts"

// The command line (migrator spec 6, 24.5). It never asks anything: it does what the arguments say
// or says why it cannot, and ends with a code a script can read.

export const USAGE = `napkid-migrate: turns a GitHub Project into a new napkid workspace.

Usage:
  napkid-migrate github --project <address> --output <folder> [options]

  --project <address>   The address of the project: https://github.com/users/NAME/projects/NUMBER
                        or https://github.com/orgs/NAME/projects/NUMBER
  --output <folder>     The folder of the new workspace. It must not exist; the folder it is in must.
  --config <file>       A mapping file, for what the discovery of the fields cannot settle
  --attachments <mode>  What becomes of the files and images that were uploaded to GitHub:
                        download (the default): fetch them and make them attachments of their issues
                        links-only: leave every reference as the address it is
                        skip: take the references out of the text
  --gh <path>           The GitHub CLI to use; gh from PATH otherwise
  --dry-run             Read and map everything, write nothing, and say what would be migrated
  --verbose             Say more: every page that is read, every issue
  --help                Show this text
  --version             Show the version

The GitHub CLI must be installed and signed in (gh auth login). Nothing is ever written to GitHub.
Where GitHub has the change of status that brought an issue into its completed status, the time of
that change is its time of completion; nothing else of the past of an issue is migrated.
An upload is downloaded without credentials; one that GitHub does not hand out that way keeps its
address in the text, and the report names it.`

export interface MainDeps {
  /** What starts the GitHub CLI at the given path. */
  readonly runner: (ghPath: string) => GhRunner
  readonly readTextFile: (path: string) => Promise<string>
  readonly openFolder: (path: string) => FileSystem
  /** What fetches an upload of GitHub. */
  readonly fetch: typeof fetch
  /** Makes a folder for what was fetched and is not written yet. */
  readonly temporaryDirectory: () => Promise<string>
  readonly signal: AbortSignal
  readonly now: () => number
  readonly sleep: (milliseconds: number) => Promise<void>
  /** What is said along the way, and the result. */
  readonly out: (line: string) => void
  /** Why the program stopped. */
  readonly err: (line: string) => void
}

const EXIT_CODES: Partial<Record<MigratorErrorCode, number>> = {
  ARGUMENTS_INVALID: 2,
  PROJECT_URL_INVALID: 2,
  MAPPING_INVALID: 2,
  CANCELLED: 130,
  GH_CANCELLED: 130,
}

function invalid(message: string): MigratorError {
  return new MigratorError("ARGUMENTS_INVALID", message)
}

function readArguments(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        project: { type: "string" },
        output: { type: "string" },
        config: { type: "string" },
        attachments: { type: "string" },
        gh: { type: "string" },
        "dry-run": { type: "boolean" },
        verbose: { type: "boolean" },
        help: { type: "boolean" },
        version: { type: "boolean" },
      },
    })
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : "The arguments could not be read.")
  }
}

async function run(args: readonly string[], deps: MainDeps): Promise<void> {
  const { values, positionals } = readArguments(args)
  if (values.help === true) {
    deps.out(USAGE)
    return
  }
  if (values.version === true) {
    deps.out(`napkid-migrate ${MIGRATOR_VERSION} (writes workspace format ${SCHEMA_VERSION})`)
    return
  }
  if (positionals.length !== 1 || positionals[0] !== "github") {
    throw invalid('Say what to migrate from, as the first word: "github".')
  }
  if (values.project === undefined || values.output === undefined) {
    throw invalid("--project and --output are both needed.")
  }
  if (values.output.trim() === "" || values.gh?.trim() === "" || values.config?.trim() === "") {
    throw invalid("A path that is given must not be empty.")
  }
  const attachments = (values.attachments ?? "download") as AttachmentMode
  if (!ATTACHMENT_MODES.includes(attachments)) {
    throw invalid(`--attachments is one of ${ATTACHMENT_MODES.join(", ")}; "${values.attachments}" is none of them.`)
  }
  const project = parseProjectUrl(values.project)
  let mapping: Mapping = NO_MAPPING
  if (values.config !== undefined) {
    const file = values.config
    const text = await deps.readTextFile(file).catch(() => {
      throw invalid(`The mapping file ${file} cannot be read.`)
    })
    mapping = parseMapping(text)
  }
  await migrate(
    {
      project,
      output: values.output,
      mapping,
      attachments,
      dryRun: values["dry-run"] === true,
      verbose: values.verbose === true,
    },
    {
      runner: deps.runner(values.gh ?? "gh"),
      signal: deps.signal,
      now: deps.now,
      sleep: deps.sleep,
      log: deps.out,
      openFolder: deps.openFolder,
      fetch: deps.fetch,
      temporaryDirectory: deps.temporaryDirectory,
    },
  )
}

/** Runs the program and returns its exit code (spec 24.5): 0 done, 1 failed, 2 not asked properly, 130 cancelled. */
export async function main(args: readonly string[], deps: MainDeps): Promise<number> {
  try {
    await run(args, deps)
    return 0
  } catch (error) {
    if (!(error instanceof MigratorError)) {
      throw error
    }
    // A run that the user ended says so, whatever it was doing at that moment.
    const cancelled = deps.signal.aborted
    deps.err(`${cancelled ? "CANCELLED" : error.code}: ${error.message}`)
    if (cancelled) {
      return 130
    }
    if (error.code === "ARGUMENTS_INVALID") {
      deps.err("")
      deps.err("Run napkid-migrate --help for the arguments.")
    }
    return EXIT_CODES[error.code] ?? 1
  }
}
