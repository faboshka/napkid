import {
  type ConfigIssue,
  defaultWorkspaceConfig,
  type IpcResult,
  ok,
  validateWorkspaceConfig,
} from "@napkid/contracts"
import { CoreError } from "../errors/core-error"
import { parseIssueFileName } from "../issues/issue-id"
import { STAGING_DIRECTORY, writeFileDurable } from "../persistence/durable-write"
import { type FileSystem, listIfPresent, removeIfPresent } from "../persistence/file-system"
import { recoverTransactions, runTransaction, setTransactionAside } from "../persistence/transaction"
import { readConfig, renderDefaultConfig } from "./config"
import { configSnapshotSteps } from "./config-history"
import type { Environment } from "./environment"
import { acquireLock, type FormerLocks } from "./lock"
import { WORKSPACE_PATHS } from "./paths"
import { scanActiveIssues } from "./scan"
import { createSession, failure, type WorkspaceSession } from "./session"
import { loadState, readState, renderState } from "./state"

/** What `.napkid/.gitignore` holds: the files that describe one machine, not the workspace (spec 5.6). */
export const GITIGNORE = "lock\nrecovery/\n"

/**
 * Writes `config.yaml`, which is what makes a directory a workspace (spec 5.7), and starts the history
 * of the configuration with it (spec 7.8). The workspace exists without that history: should this be
 * interrupted, opening the workspace finishes it or starts the history.
 */
export async function writeFirstConfig(
  fs: FileSystem,
  environment: Environment,
  config: Uint8Array,
  maxRevisions: number | null,
): Promise<void> {
  await writeFileDurable(fs, WORKSPACE_PATHS.config, config, { token: environment.randomId() })
  const first = { bytes: config, timestampMs: environment.now(), source: "application" } as const
  await runTransaction(
    { fs, id: environment.randomId(), now: environment.now() },
    { operation: "Record the first configuration", steps: await configSnapshotSteps(fs, [first], maxRevisions) },
  )
}

export interface DirectoryInspection {
  /** The directory is a workspace: it has `.napkid/config.yaml`. */
  readonly workspace: boolean
  /** Nothing in it besides, possibly, an unfinished `.napkid/`. */
  readonly empty: boolean
  /** Files that would be treated as issues (spec 5.7). */
  readonly issueCandidates: number
}

/** Looks at a directory before a workspace is created in it, for the confirmation of spec 5.7. Reads only. */
export async function inspectDirectory(fs: FileSystem): Promise<IpcResult<DirectoryInspection>> {
  try {
    const entries = await fs.list("")
    const others = entries.filter((entry) => entry.name !== WORKSPACE_PATHS.internal)
    return ok({
      workspace: (await fs.stat(WORKSPACE_PATHS.config))?.kind === "file",
      empty: others.length === 0,
      issueCandidates: others.filter((entry) => parseIssueFileName(entry.name).kind !== "not-a-candidate").length,
    })
  } catch (error) {
    return failure(error, () => undefined)
  }
}

/**
 * Creates a workspace in a directory (spec 5.7). `config.yaml` is written last and makes the directory
 * a workspace; until then a crash leaves a `.napkid/` that this function completes when it is called
 * again. A directory that already is a workspace is left alone: `created` is false, and it can be opened.
 */
export async function createWorkspace(
  fs: FileSystem,
  environment: Environment,
  options: { readonly name: string },
): Promise<IpcResult<{ created: boolean }>> {
  try {
    const name = options.name.trim()
    const validation = validateWorkspaceConfig(defaultWorkspaceConfig(name))
    if (!validation.ok) {
      throw new CoreError("VALIDATION_ERROR", "A workspace name is one line of 1 to 100 characters.", {
        details: validation.issues,
      })
    }
    if ((await fs.stat(WORKSPACE_PATHS.config)) !== null) {
      return ok({ created: false })
    }
    const encoder = new TextEncoder()
    await fs.makeDir(WORKSPACE_PATHS.internal)
    if ((await fs.stat(WORKSPACE_PATHS.gitignore)) === null) {
      await writeFileDurable(fs, WORKSPACE_PATHS.gitignore, encoder.encode(GITIGNORE), {
        token: environment.randomId(),
      })
    }
    // A state file that survived an interrupted attempt is kept: its counter must never go back (INV-8).
    if ((await readState(fs)) === null) {
      await removeIfPresent(fs, WORKSPACE_PATHS.state)
      const state = { workspaceId: environment.randomId(), nextId: 1 }
      await writeFileDurable(fs, WORKSPACE_PATHS.state, renderState(state), { token: environment.randomId() })
    }
    const config = encoder.encode(renderDefaultConfig(name))
    await writeFirstConfig(fs, environment, config, validation.config.configuration_history.max_revisions)
    return ok({ created: true })
  } catch (error) {
    return failure(error, environment.log)
  }
}

export interface OpenOptions {
  /** Takes over a lock that nobody can vouch for; the token comes from the `WORKSPACE_LOCKED` error. */
  readonly confirmTakeover?: string
  /** Gives up on a transaction that recovery cannot finish; the ID comes from `WORKSPACE_RECOVERY_REQUIRED`. */
  readonly setAside?: string
  /**
   * What this process remembers of the locks it held (spec 10.8): the same object for every workspace
   * it opens. With it, a lock that the process left in a folder which went away is taken back unasked.
   */
  readonly formerLocks?: FormerLocks
}

/**
 * Opens a workspace for editing, in the order of spec 5.8. It opens completely or not at all: any
 * failure releases the lock again and leaves the files as they were, apart from finished recovery.
 */
export async function openWorkspace(
  fs: FileSystem,
  environment: Environment,
  options: OpenOptions = {},
): Promise<IpcResult<WorkspaceSession>> {
  try {
    const configStat = await fs.stat(WORKSPACE_PATHS.config)
    if (configStat === null) {
      throw new CoreError(
        "WORKSPACE_NOT_FOUND",
        "This folder is not a napkid workspace: it has no .napkid/config.yaml.",
      )
    }
    const first = readConfig(await fs.readFile(WORKSPACE_PATHS.config))
    if (first.kind === "newer") {
      throw new CoreError(
        "WORKSPACE_UNSUPPORTED_VERSION",
        `This workspace was written by a newer version of napkid (format ${first.version}). Update napkid to open it. Nothing was changed.`,
        { details: { version: first.version } },
      )
    }

    const lock = await acquireLock(fs, environment, options)
    try {
      if (options.setAside !== undefined) {
        const directory = await setTransactionAside(fs, options.setAside)
        environment.log("warn", `Set the interrupted operation ${options.setAside} aside in ${directory}.`)
      }
      const recovery = await recoverTransactions(fs)
      if (!recovery.ok) {
        throw new CoreError(
          "WORKSPACE_RECOVERY_REQUIRED",
          `An interrupted operation ("${recovery.pending.operation}") could not be completed. ${recovery.pending.message}`,
          { details: recovery.pending },
        )
      }
      for (const id of recovery.completed) {
        environment.log("info", `Completed the interrupted operation ${id}.`)
      }
      // Files that a crash left half-way between "written" and "in place" (spec 10.3).
      for (const entry of await listIfPresent(fs, STAGING_DIRECTORY)) {
        await fs.remove(`${STAGING_DIRECTORY}/${entry.name}`)
      }

      const config = readConfig(await fs.readFile(WORKSPACE_PATHS.config))
      if (config.kind !== "valid") {
        const issues: readonly ConfigIssue[] =
          config.kind === "invalid"
            ? config.issues
            : [{ path: "schema_version", message: "Written by a newer napkid." }]
        throw new CoreError(
          "CONFIG_INVALID",
          "The configuration of this workspace is not valid. Fix .napkid/config.yaml.",
          {
            details: issues,
          },
        )
      }
      const state = await loadState(fs, environment)
      const scan = await scanActiveIssues(fs, config.config, environment.now())
      const { session, started } = createSession({
        fs,
        environment,
        lock,
        config: config.config,
        configVersion: config.hash,
        state,
        issues: scan.issues,
        problems: scan.problems,
      })
      await started
      return ok(session)
    } catch (error) {
      await lock.release().catch(() => undefined)
      throw error
    }
  } catch (error) {
    return failure(error, environment.log)
  }
}
