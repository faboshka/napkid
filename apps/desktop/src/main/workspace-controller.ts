import { createHash } from "node:crypto"
import { basename, dirname, join } from "node:path"
import {
  type ApplyChangeRequest,
  type ChooseStatusRequest,
  type CreateIssueInput,
  type CreateWorkspaceRequest,
  type DiscardDraftRequest,
  type EmergencyDraft,
  err,
  type FolderChoice,
  formatTimestamp,
  type IpcResult,
  type IssueDetail,
  type IssueSummary,
  type IssuesChangedEvent,
  type MoveIssueRequest,
  type OpenWorkspaceRequest,
  ok,
  type RecentWorkspace,
  type SaveDraftRequest,
  type WorkspaceProblem,
  type WorkspaceState,
  type WorkspaceStoppedEvent,
} from "@napkid/contracts"
import {
  CoreError,
  createWorkspace,
  type Environment,
  type FileSystem,
  inspectDirectory,
  issueFileName,
  openWorkspace,
  type WorkspaceSession,
} from "@napkid/core"
import type { PreferencesStore, RecentEntry } from "./preferences-store"

export interface WorkspaceControllerOptions {
  readonly environment: Environment
  readonly preferences: Pick<PreferencesStore, "recent" | "writeRecent">
  /** Turns the absolute path of a folder into the filesystem of a workspace, or throws a `CoreError`. */
  readonly openDirectory: (path: string) => Promise<FileSystem>
  /** Shows the system's folder dialog. `null` when the user cancelled. */
  readonly chooseFolder: () => Promise<string | null>
  /** Shows a file in the system's file manager, by its absolute path. */
  readonly revealPath: (path: string) => void
  readonly copyText: (text: string) => void
  readonly onStateChanged: (state: WorkspaceState) => void
  readonly onIssuesChanged: (event: IssuesChangedEvent) => void
  readonly onProblemsChanged: () => void
  readonly onStopped: (event: WorkspaceStoppedEvent) => void
}

export interface WorkspaceController {
  state(): WorkspaceState
  chooseFolder(): Promise<IpcResult<FolderChoice | null>>
  create(request: CreateWorkspaceRequest): Promise<IpcResult<WorkspaceState>>
  open(request: OpenWorkspaceRequest): Promise<IpcResult<WorkspaceState>>
  close(): Promise<IpcResult<WorkspaceState>>
  refresh(): Promise<IpcResult<null>>
  getProblems(): IpcResult<WorkspaceProblem[]>
  chooseStatus(request: ChooseStatusRequest): Promise<IpcResult<IssueDetail>>
  forgetRecent(key: string): Promise<IpcResult<WorkspaceState>>
  listActive(): IpcResult<IssueSummary[]>
  getIssue(id: number): Promise<IpcResult<IssueDetail>>
  createIssue(input: CreateIssueInput): Promise<IpcResult<IssueDetail>>
  applyChange(request: ApplyChangeRequest): Promise<IpcResult<IssueDetail>>
  moveIssue(request: MoveIssueRequest): Promise<IpcResult<IssueSummary>>
  /** Shows the file of an active issue in the file manager. The path stays in the main process. */
  revealIssue(id: number): IpcResult<null>
  copyIssuePath(id: number): IpcResult<null>
  listDrafts(): Promise<IpcResult<EmergencyDraft[]>>
  saveDraft(request: SaveDraftRequest): Promise<IpcResult<null>>
  discardDraft(request: DiscardDraftRequest): Promise<IpcResult<null>>
}

const NO_WORKSPACE = "No workspace is open."
const STOPPED_MESSAGES: Record<WorkspaceStoppedEvent["code"], string> = {
  WORKSPACE_LOCK_LOST: "Another napkid instance took over this workspace. It has been closed here.",
  WORKSPACE_RECOVERY_REQUIRED:
    "A file changed while napkid was writing to it. The workspace has been closed; open it again to resolve this.",
}

/** Names a recent entry towards the renderer without showing it the path (spec 14.4). */
function keyOf(path: string): string {
  return createHash("sha256").update(path).digest("hex").slice(0, 16)
}

function describe(entry: RecentEntry): RecentWorkspace {
  const parent = basename(dirname(entry.path))
  return {
    key: keyOf(entry.path),
    name: entry.name,
    folder: basename(entry.path) || entry.path,
    parent,
    lastOpenedAt: entry.lastOpenedAt,
  }
}

function failed(error: unknown, environment: Environment): IpcResult<never> {
  if (error instanceof CoreError) {
    return err(error.code, error.message, error.details)
  }
  environment.log("error", error instanceof Error ? (error.stack ?? error.message) : String(error))
  return err("INTERNAL_ERROR", "Something went wrong inside napkid.")
}

/**
 * Holds the one open workspace of the app (spec 4.4) and everything that needs absolute paths: folders
 * the user picked, and the recent list. The renderer names folders by tokens and keys.
 */
export function createWorkspaceController(options: WorkspaceControllerOptions): WorkspaceController {
  const { environment, preferences } = options
  const chosen = new Map<string, string>()
  let open: { path: string; session: WorkspaceSession; unsubscribe: () => void } | null = null

  function state(): WorkspaceState {
    return {
      workspace: open === null ? null : { id: open.session.workspaceId, config: open.session.config() },
      recent: preferences.recent().map(describe),
    }
  }

  function changed(): WorkspaceState {
    const current = state()
    options.onStateChanged(current)
    return current
  }

  async function closeOpen(): Promise<void> {
    if (open !== null) {
      const { session, unsubscribe } = open
      open = null
      unsubscribe()
      await session.close()
    }
  }

  function resolve(request: { token?: string; recentKey?: string }): string {
    const path =
      request.token !== undefined
        ? chosen.get(request.token)
        : preferences.recent().find((entry) => keyOf(entry.path) === request.recentKey)?.path
    if (path === undefined) {
      throw new CoreError("WORKSPACE_NOT_FOUND", "That folder is not known any more. Choose it again.")
    }
    return path
  }

  async function remember(path: string, name: string): Promise<void> {
    const entry: RecentEntry = { path, name, lastOpenedAt: formatTimestamp(environment.now()) }
    const others = preferences.recent().filter((other) => other.path !== path)
    // The list is a convenience: failing to store it must not fail the opening.
    await preferences.writeRecent([entry, ...others]).catch((error: unknown) => {
      environment.log("warn", `The list of recent workspaces could not be saved: ${String(error)}`)
    })
  }

  async function openAt(path: string, request: OpenWorkspaceRequest): Promise<WorkspaceState> {
    if (open?.path === path) {
      return state()
    }
    const files = await options.openDirectory(path)
    const result = await openWorkspace(files, environment, {
      ...(request.confirmTakeover === undefined ? {} : { confirmTakeover: request.confirmTakeover }),
      ...(request.setAside === undefined ? {} : { setAside: request.setAside }),
    })
    if (!result.ok) {
      throw new CoreError(result.error.code, result.error.message, { details: result.error.details })
    }
    // One workspace at a time (spec 5.9): the previous one is closed once the new one is open.
    await closeOpen()
    const session = result.data
    const unsubscribe = session.on((event) => {
      if (event.type === "problems-changed") {
        options.onProblemsChanged()
      } else if (event.type === "closed") {
        options.onStopped({ code: event.code, message: STOPPED_MESSAGES[event.code] })
        closeOpen().then(changed, (error: unknown) => environment.log("error", String(error)))
      } else {
        options.onIssuesChanged(
          event.type === "issue-removed"
            ? { type: "removed", id: event.id }
            : { type: event.type === "issue-added" ? "added" : "changed", id: event.id, version: event.version },
        )
      }
    })
    open = { path, session, unsubscribe }
    await remember(path, session.config().workspace.name)
    return changed()
  }

  function withSession<T>(use: (session: WorkspaceSession) => T): T | IpcResult<never> {
    return open === null ? err("WORKSPACE_NOT_FOUND", NO_WORKSPACE) : use(open.session)
  }

  /** Hands the absolute path of an active issue's file to something that stays in the main process. */
  function withIssueFile(id: number, use: (path: string) => void): IpcResult<null> {
    if (open === null) {
      return err("WORKSPACE_NOT_FOUND", NO_WORKSPACE)
    }
    if (!open.session.listActive().some((issue) => issue.id === id)) {
      return err("ISSUE_NOT_FOUND", `Issue ${id} does not exist among the active issues.`)
    }
    use(join(open.path, issueFileName(id)))
    return ok(null)
  }

  return {
    state,

    async chooseFolder() {
      try {
        const path = await options.chooseFolder()
        if (path === null) {
          return ok(null)
        }
        const inspection = await inspectDirectory(await options.openDirectory(path))
        if (!inspection.ok) {
          return inspection
        }
        const token = environment.randomId()
        chosen.set(token, path)
        return ok({ token, folder: basename(path) || path, ...inspection.data })
      } catch (error) {
        return failed(error, environment)
      }
    },

    async create(request) {
      try {
        const path = resolve({ token: request.token })
        const created = await createWorkspace(await options.openDirectory(path), environment, { name: request.name })
        if (!created.ok) {
          return created
        }
        return ok(await openAt(path, {}))
      } catch (error) {
        return failed(error, environment)
      }
    },

    async open(request) {
      try {
        return ok(await openAt(resolve(request), request))
      } catch (error) {
        return failed(error, environment)
      }
    },

    async close() {
      try {
        await closeOpen()
        return ok(changed())
      } catch (error) {
        return failed(error, environment)
      }
    },

    async forgetRecent(key) {
      try {
        await preferences.writeRecent(preferences.recent().filter((entry) => keyOf(entry.path) !== key))
        return ok(changed())
      } catch (error) {
        return failed(error, environment)
      }
    },

    refresh: async () => withSession((session) => session.refresh()),
    getProblems: () => withSession((session) => ok(session.problems())),
    chooseStatus: async (request) => withSession((session) => session.chooseStatus(request.id, request.status)),
    listActive: () => withSession((session) => ok(session.listActive())),
    getIssue: async (id) => withSession((session) => session.getIssue(id)),
    createIssue: async (input) => withSession((session) => session.createIssue(input)),
    applyChange: async (request) => withSession((session) => session.applyChange(request.id, request.change)),
    moveIssue: async (request) => withSession((session) => session.moveIssue(request.id, request.target)),
    revealIssue: (id) => withIssueFile(id, options.revealPath),
    copyIssuePath: (id) => withIssueFile(id, options.copyText),
    listDrafts: async () => withSession((session) => session.listDrafts()),
    saveDraft: async (request) => withSession((session) => session.saveDraft(request)),
    discardDraft: async (request) => withSession((session) => session.discardDraft(request)),
  }
}
