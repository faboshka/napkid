import { createHash } from "node:crypto"
import { basename, dirname, join } from "node:path"
import {
  ATTACHMENT_CONFIRM_BYTES,
  type ApplyChangeRequest,
  type ArchiveCompletedRequest,
  type ArchiveCompletedResult,
  type Attachment,
  type AttachmentRequest,
  type BulkChangeResult,
  type BulkProgressEvent,
  type ChooseStatusRequest,
  type ConfigRevision,
  type ConfigRevisionInfo,
  type ConfigUsage,
  type CreateIssueInput,
  type CreateWorkspaceRequest,
  type DiscardDraftRequest,
  type EmergencyDraft,
  type EmptyTrashResult,
  err,
  type FolderChoice,
  formatTimestamp,
  type GetConfigRevisionRequest,
  type GetRevisionRequest,
  type ImportAttachmentsRequest,
  type IpcResult,
  type IssueDetail,
  type IssueSummary,
  type IssuesChangedEvent,
  type LifecycleChangedEvent,
  type MergeTagsRequest,
  type MoveIssueRequest,
  type OpenProblemResult,
  type OpenWorkspaceRequest,
  ok,
  type PendingOperation,
  type RecentWorkspace,
  type RenameTagRequest,
  type RestoreConfigRequest,
  type RestoreRevisionRequest,
  type ReturnIssueRequest,
  type Revision,
  type RevisionInfo,
  type SaveDraftRequest,
  type StoredIssue,
  type StoredIssueDetail,
  type StoredIssueRequest,
  type StoredLocation,
  type TagInfo,
  type TrashIssueRequest,
  type TrashUsage,
  type UpdateConfigRequest,
  type WorkspaceProblem,
  type WorkspaceState,
  type WorkspaceStoppedEvent,
} from "@napkid/contracts"
import {
  attachmentDirectory,
  CoreError,
  createWorkspace,
  type Environment,
  type FileKind,
  type FileSystem,
  inspectDirectory,
  issueFileName,
  openWorkspace,
  pastedImageName,
  type WorkspaceSession,
} from "@napkid/core"
import type { AttachmentRequestTarget } from "./attachment-protocol"
import type { PreferencesStore, RecentEntry } from "./preferences-store"

export interface WorkspaceControllerOptions {
  readonly environment: Environment
  readonly preferences: Pick<PreferencesStore, "recent" | "writeRecent">
  /** Turns the absolute path of a folder into the filesystem of a workspace, or throws a `CoreError`. */
  readonly openDirectory: (path: string) => Promise<FileSystem>
  /** Shows the system's folder dialog. `null` when the user cancelled. */
  readonly chooseFolder: () => Promise<string | null>
  /** Shows the system's file dialog for one or more files. Empty when the user cancelled. */
  readonly chooseFiles: () => Promise<string[]>
  /**
   * Looks at a file the user wants to attach, by its absolute path, and offers its content. It must
   * be a regular file; anything else rejects.
   */
  readonly sourceFile: (path: string) => Promise<{ readonly size: number; read(): Promise<Uint8Array> }>
  /** Asks whether a large file is really to be attached (spec 8.6). */
  readonly confirmLargeFile: (name: string, bytes: number) => Promise<boolean>
  /** Shows a file in the system's file manager, by its absolute path. */
  readonly revealPath: (path: string) => void
  /**
   * Hands a file to the program the system has for it, by its absolute path. Resolves with what went
   * wrong, in the system's words, or with an empty text.
   */
  readonly openPath: (path: string) => Promise<string>
  readonly copyText: (text: string) => void
  readonly onStateChanged: (state: WorkspaceState) => void
  readonly onIssuesChanged: (event: IssuesChangedEvent) => void
  readonly onProblemsChanged: () => void
  /** A file was added to or removed from the attachments of an issue. */
  readonly onAttachmentsChanged: (event: { id: number }) => void
  /** The archive or the trash holds something else than before. */
  readonly onLifecycleChanged: (event: LifecycleChangedEvent) => void
  /** How far a change that rewrites issue files has come. */
  readonly onBulkProgress: (event: BulkProgressEvent) => void
  readonly onStopped: (event: WorkspaceStoppedEvent) => void
}

export interface WorkspaceController {
  state(): WorkspaceState
  chooseFolder(): Promise<IpcResult<FolderChoice | null>>
  create(request: CreateWorkspaceRequest): Promise<IpcResult<WorkspaceState>>
  open(request: OpenWorkspaceRequest): Promise<IpcResult<WorkspaceState>>
  close(): Promise<IpcResult<WorkspaceState>>
  refresh(): Promise<IpcResult<null>>
  /** Tries again to finish the change that waits for a file (spec 10.4). */
  retryPending(): Promise<IpcResult<null>>
  /** Opens the file of a Problem in the program the system has for it. The path stays in the main process. */
  openProblem(path: string): Promise<IpcResult<OpenProblemResult>>
  revealProblem(path: string): Promise<IpcResult<null>>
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
  listAttachments(id: number): Promise<IpcResult<Attachment[]>>
  /** Lets the user pick files in the system's dialog and attaches them. */
  chooseAttachments(id: number): Promise<IpcResult<Attachment[]>>
  /** Attaches files by path, and pasted data that is not a file. Paths come from the preload script only. */
  importAttachments(request: ImportAttachmentsRequest): Promise<IpcResult<Attachment[]>>
  deleteAttachment(request: AttachmentRequest): Promise<IpcResult<null>>
  revealAttachment(request: AttachmentRequest): Promise<IpcResult<null>>
  /** For the attachment protocol: an image of the open workspace, or `null` for everything else. */
  readAttachment(target: AttachmentRequestTarget): Promise<{ data: Uint8Array; contentType: string } | null>
  listRevisions(id: number): Promise<IpcResult<RevisionInfo[]>>
  getRevision(request: GetRevisionRequest): Promise<IpcResult<Revision>>
  restoreRevision(request: RestoreRevisionRequest): Promise<IpcResult<IssueDetail>>
  archiveIssue(id: number): Promise<IpcResult<null>>
  unarchiveIssue(request: ReturnIssueRequest): Promise<IpcResult<IssueDetail>>
  trashIssue(request: TrashIssueRequest): Promise<IpcResult<null>>
  restoreFromTrash(request: ReturnIssueRequest): Promise<IpcResult<IssueDetail>>
  deletePermanently(id: number): Promise<IpcResult<null>>
  emptyTrash(): Promise<IpcResult<EmptyTrashResult>>
  listStored(location: StoredLocation): Promise<IpcResult<StoredIssue[]>>
  getStored(request: StoredIssueRequest): Promise<IpcResult<StoredIssueDetail>>
  getTrashUsage(): Promise<IpcResult<TrashUsage>>
  /** Archives the completed issues that are due, when the window asks (spec 8.9). */
  archiveCompleted(request: ArchiveCompletedRequest): Promise<IpcResult<ArchiveCompletedResult>>
  getConfigUsage(): Promise<IpcResult<ConfigUsage>>
  /** Saves a configuration. What the workspace is afterwards goes out as a change of its state. */
  updateConfig(request: UpdateConfigRequest): Promise<IpcResult<BulkChangeResult>>
  listConfigRevisions(): Promise<IpcResult<ConfigRevisionInfo[]>>
  getConfigRevision(request: GetConfigRevisionRequest): Promise<IpcResult<ConfigRevision>>
  restoreConfigRevision(request: RestoreConfigRequest): Promise<IpcResult<BulkChangeResult>>
  listTags(): Promise<IpcResult<TagInfo[]>>
  renameTag(request: RenameTagRequest): Promise<IpcResult<BulkChangeResult>>
  mergeTags(request: MergeTagsRequest): Promise<IpcResult<BulkChangeResult>>
}

/** The file extension for pasted image data of a type the app shows inline. */
const PASTED_IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
}

const NO_WORKSPACE = "No workspace is open."
const STOPPED_MESSAGES: Record<WorkspaceStoppedEvent["code"], string> = {
  WORKSPACE_LOCK_LOST: "Another napkid instance took over this workspace. It has been closed here.",
  WORKSPACE_RECOVERY_REQUIRED:
    "A file changed while napkid was writing to it. The workspace has been closed; open it again to resolve this.",
  WORKSPACE_NOT_FOUND: "The folder of this workspace is gone or cannot be reached. The workspace has been closed here.",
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

/** The change that waits, as the window is told of it: what, which file, and why. No ID, no journal. */
function waiting(session: WorkspaceSession): PendingOperation | null {
  const pending = session.pendingOperation()
  return pending === null ? null : { operation: pending.operation, path: pending.path, message: pending.message }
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
  // The locks of the workspaces this process has closed (spec 10.8): a folder that went away while it
  // was open comes back with the lock it could not remove, and is not to be refused for it.
  const formerLocks = new Set<string>()
  let open: { path: string; files: FileSystem; session: WorkspaceSession; unsubscribe: () => void } | null = null

  function state(): WorkspaceState {
    return {
      workspace:
        open === null
          ? null
          : {
              id: open.session.workspaceId,
              config: open.session.config(),
              configVersion: open.session.configVersion(),
              configIssues: open.session.configIssues(),
              pending: waiting(open.session),
            },
      recent: preferences.recent().map(describe),
    }
  }

  function changed(): WorkspaceState {
    const current = state()
    options.onStateChanged(current)
    return current
  }

  // One request for a workspace at a time (spec 5.9): creating, opening, and closing each wait for
  // the one before. Two attempts to open at once meet each other's lock, and the later one is told
  // that the workspace is open in another window by the very window that has it in its hands
  // (docs/_internal/notes/2026-12-03-two-openings-at-once.md).
  let last: Promise<unknown> = Promise.resolve()
  function inTurn<T>(work: () => Promise<IpcResult<T>>): Promise<IpcResult<T>> {
    // A request that fails is answered with its failure, so the next one always gets its turn.
    const mine = last.then(async () => {
      try {
        return await work()
      } catch (error) {
        return failed(error, environment)
      }
    })
    last = mine
    return mine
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
      formerLocks,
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
      } else if (event.type === "attachments-changed") {
        options.onAttachmentsChanged({ id: event.id })
      } else if (event.type === "stored-changed") {
        options.onLifecycleChanged({ location: event.location })
      } else if (event.type === "pending-changed") {
        // Part of what the workspace is: the window shows it and offers to try again.
        if (open?.session === session) {
          changed()
        }
      } else if (event.type === "bulk-progress") {
        options.onBulkProgress({ done: event.done, total: event.total })
      } else if (event.type === "config-changed") {
        // The name may be another one now: the recent list and the title of the window follow it.
        if (open?.session === session) {
          remember(path, session.config().workspace.name).then(changed, (error: unknown) =>
            environment.log("error", String(error)),
          )
        }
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
    open = { path, files, session, unsubscribe }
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

  /**
   * The file of a Problem, for something that stays in the main process (spec 11.6). The window names
   * it by the path the list of Problems gave it, and only a path of that list is taken.
   */
  async function problemFile(path: string): Promise<IpcResult<{ absolute: string; kind: FileKind }>> {
    if (open === null) {
      return err("WORKSPACE_NOT_FOUND", NO_WORKSPACE)
    }
    const { files, session } = open
    if (!session.problems().some((problem) => problem.path === path)) {
      return err("INVALID_PATH", "That file is not among the problems of this workspace any more. Choose Retry.")
    }
    // What is there now, not what was there when the list was made. A link is described, never followed.
    const stat = await files.stat(path).catch(() => null)
    if (stat === null) {
      return err("INVALID_PATH", "The file is not there any more, or cannot be looked at. Choose Retry.")
    }
    return ok({ absolute: join(open.path, ...path.split("/")), kind: stat.kind })
  }

  async function importInto(
    session: WorkspaceSession,
    request: ImportAttachmentsRequest,
  ): Promise<IpcResult<Attachment[]>> {
    const imported: Attachment[] = []
    for (const path of request.paths) {
      const name = basename(path)
      let source: Awaited<ReturnType<WorkspaceControllerOptions["sourceFile"]>>
      try {
        source = await options.sourceFile(path)
      } catch {
        return err("VALIDATION_ERROR", `"${name}" cannot be attached: it is not a file that can be read.`)
      }
      if (source.size > ATTACHMENT_CONFIRM_BYTES && !(await options.confirmLargeFile(name, source.size))) {
        continue
      }
      let data: Uint8Array
      try {
        data = await source.read()
      } catch {
        return err("VALIDATION_ERROR", `"${name}" cannot be attached: it could not be read.`)
      }
      const result = await session.importAttachment(request.id, { name, data })
      if (!result.ok) {
        return result
      }
      imported.push(result.data)
    }
    for (const pasted of request.data) {
      // Pasted image data has no name worth keeping: it is named by the time (spec 8.6).
      const extension = PASTED_IMAGE_EXTENSIONS[pasted.type]
      const name = extension === undefined ? pasted.name || "pasted" : pastedImageName(environment.now(), extension)
      const result = await session.importAttachment(request.id, { name, data: pasted.bytes })
      if (!result.ok) {
        return result
      }
      imported.push(result.data)
    }
    return ok(imported)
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

    create: (request) =>
      inTurn(async () => {
        const path = resolve({ token: request.token })
        const created = await createWorkspace(await options.openDirectory(path), environment, { name: request.name })
        return created.ok ? ok(await openAt(path, {})) : created
      }),

    open: (request) => inTurn(async () => ok(await openAt(resolve(request), request))),

    close: () =>
      inTurn(async () => {
        await closeOpen()
        return ok(changed())
      }),

    async forgetRecent(key) {
      try {
        await preferences.writeRecent(preferences.recent().filter((entry) => keyOf(entry.path) !== key))
        return ok(changed())
      } catch (error) {
        return failed(error, environment)
      }
    },

    refresh: async () => withSession((session) => session.refresh()),
    retryPending: async () => withSession((session) => session.retryPendingOperation()),

    async openProblem(path) {
      const file = await problemFile(path)
      if (!file.ok) {
        return file
      }
      // Another program follows a link to wherever it leads, and that may be outside the workspace
      // (INV-10). What is left is a file the app reads itself: an issue file, or the configuration.
      if (file.data.kind !== "file") {
        return err(
          "INVALID_PATH",
          "napkid hands only a regular file to another program, and this is none. Use Reveal in file manager.",
        )
      }
      try {
        const trouble = await options.openPath(file.data.absolute)
        return ok(
          trouble === ""
            ? { opened: true, message: "" }
            : {
                opened: false,
                message: "The system could not open the file in another program. Use Reveal in file manager.",
              },
        )
      } catch (error) {
        return failed(error, environment)
      }
    },

    async revealProblem(path) {
      const file = await problemFile(path)
      if (!file.ok) {
        return file
      }
      options.revealPath(file.data.absolute)
      return ok(null)
    },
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

    listAttachments: async (id) => withSession((session) => session.listAttachments(id)),

    async chooseAttachments(id) {
      if (open === null) {
        return err("WORKSPACE_NOT_FOUND", NO_WORKSPACE)
      }
      const { session } = open
      try {
        const paths = await options.chooseFiles()
        return paths.length === 0 ? ok([]) : await importInto(session, { id, paths, data: [] })
      } catch (error) {
        return failed(error, environment)
      }
    },

    importAttachments: async (request) => withSession((session) => importInto(session, request)),
    deleteAttachment: async (request) => withSession((session) => session.deleteAttachment(request.id, request.name)),

    async revealAttachment(request) {
      if (open === null) {
        return err("WORKSPACE_NOT_FOUND", NO_WORKSPACE)
      }
      const { path, session } = open
      const listed = await session.listAttachments(request.id)
      if (!listed.ok) {
        return listed
      }
      // Only a file that the list shows is revealed: the name is never taken as a path.
      if (!listed.data.some((attachment) => attachment.name === request.name)) {
        return err("VALIDATION_ERROR", `Issue ${request.id} has no attachment "${request.name}".`)
      }
      options.revealPath(join(path, ...attachmentDirectory(request.id).split("/"), request.name))
      return ok(null)
    },

    async readAttachment(target) {
      if (open === null || open.session.workspaceId !== target.workspaceId) {
        return null
      }
      const result = await open.session.readAttachment(target.issueId, target.name)
      return result.ok ? result.data : null
    },

    listRevisions: async (id) => withSession((session) => session.listRevisions(id)),
    getRevision: async (request) => withSession((session) => session.getRevision(request.id, request.revision)),
    restoreRevision: async (request) => withSession((session) => session.restoreRevision(request)),

    archiveIssue: async (id) => withSession((session) => session.archiveIssue(id)),
    unarchiveIssue: async (request) => withSession((session) => session.unarchiveIssue(request)),
    trashIssue: async (request) => withSession((session) => session.trashIssue(request)),
    restoreFromTrash: async (request) => withSession((session) => session.restoreFromTrash(request)),
    deletePermanently: async (id) => withSession((session) => session.deletePermanently(id)),
    emptyTrash: async () => withSession((session) => session.emptyTrash()),
    listStored: async (location) => withSession((session) => session.listStored(location)),
    getStored: async (request) => withSession((session) => session.getStored(request)),
    getTrashUsage: async () => withSession((session) => session.trashUsage()),
    archiveCompleted: async (request) => withSession((session) => session.archiveCompleted(request)),

    getConfigUsage: async () => withSession((session) => session.configUsage()),
    updateConfig: async (request) => withSession((session) => session.updateConfig(request)),
    listConfigRevisions: async () => withSession((session) => session.listConfigRevisions()),
    getConfigRevision: async (request) => withSession((session) => session.getConfigRevision(request.revision)),
    restoreConfigRevision: async (request) => withSession((session) => session.restoreConfigRevision(request)),
    listTags: async () => withSession((session) => session.listTags()),
    renameTag: async (request) => withSession((session) => session.renameTag(request)),
    mergeTags: async (request) => withSession((session) => session.mergeTags(request)),
  }
}
