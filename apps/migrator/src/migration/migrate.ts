import { formatTimestamp, SCHEMA_VERSION } from "@napkid/contracts"
import { createNodeEnvironment, type FileSystem } from "@napkid/core"
import { MigratorError } from "../errors.ts"
import { extractProject } from "../github/extract.ts"
import { createGh, type GhRunner } from "../github/gh.ts"
import { DEFAULT_RETRY } from "../github/graphql.ts"
import type { ProjectReference } from "../github/project-url.ts"
import { mapConfiguration } from "../mapping/configuration.ts"
import { resolveFields } from "../mapping/fields.ts"
import type { Mapping } from "../mapping/mapping-file.ts"
import { buildReport, type MigrationReport, renderReport, sourceName } from "../reporting/report.ts"
import { MIGRATOR_VERSION } from "../version.ts"
import {
  checkDestination,
  claimDestination,
  releaseDestination,
  trackWrites,
  validateWorkspace,
  writeWorkspace,
} from "./generate.ts"
import { prepareIssues } from "./issues.ts"

// A migration from its first check to its report (migrator spec 21). Everything about the outside
// world comes in from the caller: the process that stands for `gh`, the clock, the folder to write
// into, and the signal that ends the run.

export interface MigrationOptions {
  readonly project: ProjectReference
  /** The path of the workspace to create, as it was given. */
  readonly output: string
  readonly mapping: Mapping
  readonly dryRun: boolean
  readonly verbose: boolean
}

export interface MigrationDeps {
  readonly runner: GhRunner
  /** Aborted when the user ends the run (spec 22.4). */
  readonly signal: AbortSignal
  readonly now: () => number
  readonly sleep: (milliseconds: number) => Promise<void>
  readonly log: (line: string) => void
  /** The folder of the new workspace as the core writes into it. */
  readonly openFolder: (path: string) => FileSystem
}

export interface MigrationOutcome {
  readonly report: MigrationReport
  /** The absolute path of the workspace: written, or the one a dry run would write. */
  readonly path: string
}

export const REPORT_DIRECTORY = ".napkid/import"

const encode = (text: string) => new TextEncoder().encode(text)

function summary(report: MigrationReport): string[] {
  const { counts, warnings } = report
  const rows: [string, number][] = [
    ["Active issues:", counts.active],
    ["Archived issues:", counts.archived],
    ["Updates:", counts.comments],
    ["Skipped items:", warnings.skipped.length],
    ["Warnings:", warnings.messages.length],
  ]
  const width = Math.max(...rows.map(([, count]) => String(count).length))
  return [
    ...rows.map(([label, count]) => `${label.padEnd(17)}${String(count).padStart(width)}`),
    ...warnings.messages.map((message) => `  - ${message}`),
  ]
}

/**
 * Migrates one project into one new workspace, or, as a dry run, does everything but write
 * (spec 6.6). Either it returns with the workspace complete, validated, and reported on, or it
 * fails and has removed what it wrote (spec 22.3).
 */
export async function migrate(options: MigrationOptions, deps: MigrationDeps): Promise<MigrationOutcome> {
  const { log } = deps
  const proceed = (): void => {
    if (deps.signal.aborted) {
      throw new MigratorError("CANCELLED", "Cancelled.")
    }
  }

  log("napkid GitHub migrator")
  log("")
  // Before anything is asked of GitHub (spec 6.5).
  const path = await checkDestination(options.output)

  log("Checking GitHub CLI...")
  const gh = createGh(deps.runner, { signal: deps.signal })
  const ghVersion = await gh.version()
  await gh.checkAuthentication()
  log("Authentication verified.")
  log("")
  proceed()

  log("Reading the project...")
  const project = await extractProject(
    {
      gh,
      retry: DEFAULT_RETRY,
      sleep: deps.sleep,
      onItems: (read, total) => {
        if (options.verbose) {
          log(`  ${read} / ${total} items read`)
        }
      },
    },
    options.project,
  )
  log(`Project: ${project.title}`)
  log(`Found ${project.items.length + project.skipped.length} project items.`)
  log("")
  proceed()

  log("Resolving fields...")
  const fields = resolveFields(project.fields, options.mapping)
  const configuration = mapConfiguration(project.title, fields, options.mapping)
  log(`  Status: ${fields.status?.name ?? "none; napkid's own statuses are used"}`)
  log(`  Priority: ${fields.priority?.name ?? "not mapped"}`)
  log(`  Due date: ${fields.dueDate?.name ?? "not mapped"}`)
  log("")

  const migratedAt = formatTimestamp(deps.now())
  const issues = prepareIssues(project, fields, configuration, migratedAt)
  if (options.verbose) {
    for (const one of issues) {
      const place = one.issue.archivedAt === null ? one.issue.status : "archive"
      log(`  ${String(one.issue.id).padStart(6, "0")}  ${place}  ${sourceName(one.source)}`)
    }
    for (const skipped of project.skipped) {
      log(`  skipped  ${skipped.reason}  ${skipped.projectItemId}`)
    }
    log("")
  }
  const report = buildReport({
    project,
    fields,
    configuration,
    issues,
    migratedAt,
    versions: { migrator: MIGRATOR_VERSION, workspaceSchema: SCHEMA_VERSION, gh: ghVersion },
  })

  if (options.dryRun) {
    log("Dry run: nothing was written.")
    log("")
    log(`Would create: ${path}`)
    log("")
    for (const line of summary(report)) {
      log(line)
    }
    log("")
    log("Every count was read in full from GitHub; none is an estimate.")
    return { report, path }
  }

  const model = { config: configuration.config, issues: issues.map((one) => one.issue) }
  const environment = { ...createNodeEnvironment({ appVersion: `napkid-migrate ${MIGRATOR_VERSION}` }), now: deps.now }
  proceed()
  await claimDestination(path)
  const folder = trackWrites(deps.openFolder(path))
  try {
    log("Writing workspace...")
    await writeWorkspace(folder.fs, environment, model)
    proceed()
    log("Validating workspace...")
    await validateWorkspace(folder.fs, environment, model)
    proceed()
    log("Writing migration report...")
    await folder.fs.makeDir(REPORT_DIRECTORY)
    await folder.fs.createExclusive(`${REPORT_DIRECTORY}/migration-report.md`, encode(renderReport(report)))
    await folder.fs.createExclusive(
      `${REPORT_DIRECTORY}/migration-report.json`,
      encode(`${JSON.stringify(report, null, 2)}\n`),
    )
  } catch (error) {
    // What was written goes, and what was not written stays (spec 22.3).
    const removed = await folder.removeWritten().then(
      () => true,
      () => false,
    )
    const released = removed && (await releaseDestination(path))
    const left = released
      ? "What was written has been removed."
      : `Not everything in ${path} could be removed; it is not a workspace.`
    if (error instanceof MigratorError) {
      throw new MigratorError(error.code, `${error.message} ${left}`)
    }
    const reason = error instanceof Error ? error.message : "an unexpected failure"
    throw new MigratorError("WRITE_FAILED", `The workspace could not be written: ${reason}. ${left}`)
  }

  log("")
  log(`Migration ${report.result}.`)
  log("")
  log(`Workspace: ${path}`)
  log("")
  for (const line of summary(report)) {
    log(line)
  }
  return { report, path }
}
