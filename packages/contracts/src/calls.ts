import { z } from "zod"
import { AttachmentRequestSchema, AttachmentSchema, ImportAttachmentsRequestSchema } from "./attachments"
import {
  BulkChangeResultSchema,
  ConfigRevisionInfoSchema,
  ConfigRevisionSchema,
  ConfigUsageSchema,
  GetConfigRevisionRequestSchema,
  MergeTagsRequestSchema,
  RenameTagRequestSchema,
  RestoreConfigRequestSchema,
  TagInfoSchema,
  UpdateConfigRequestSchema,
} from "./config"
import { HashSchema, IssueIdSchema, TimestampSchema } from "./fields"
import { GetRevisionRequestSchema, RestoreRevisionRequestSchema, RevisionInfoSchema, RevisionSchema } from "./history"
import type { IpcCall } from "./ipc/call"
import { IPC_CHANNELS } from "./ipc/channels"
import {
  CreateIssueInputSchema,
  IssueChangeSchema,
  IssueDetailSchema,
  IssueSummarySchema,
  MoveTargetSchema,
  WorkspaceProblemSchema,
} from "./issues"
import {
  ArchiveCompletedRequestSchema,
  ArchiveCompletedResultSchema,
  EmptyTrashResultSchema,
  ReturnIssueRequestSchema,
  StoredIssueDetailSchema,
  StoredIssueRequestSchema,
  StoredIssueSchema,
  TrashIssueRequestSchema,
  TrashUsageSchema,
} from "./lifecycle"
import { DiscardDraftRequestSchema, EmergencyDraftSchema, SaveDraftRequestSchema } from "./recovery"
import { ConfigIssueSchema, WorkspaceConfigSchema } from "./workspace"

// The operations of the workspace and issue groups (spec 13.2), with the shapes that cross the process
// boundary. No absolute path is in any of them (spec 14.4): a folder is named by a token that the main
// process hands out, and shown by its own name and the name of the folder it is in.

/**
 * A change that is recorded and not finished, because a file it has to write cannot be got at
 * (spec 10.4). Nothing is lost, and nothing else can be changed until it is through.
 */
export const PendingOperationSchema = z.strictObject({
  /** What the change is, in a few words. */
  operation: z.string(),
  /** The file that is in the way, relative to the workspace. */
  path: z.string(),
  /** Why it cannot be written, in words that are safe to show. */
  message: z.string(),
})
export type PendingOperation = z.infer<typeof PendingOperationSchema>

/** The open workspace. */
export const WorkspaceInfoSchema = z.strictObject({
  id: z.string(),
  config: WorkspaceConfigSchema,
  /** The version of `config.yaml` that `config` was read from. A change names the version it was made from. */
  configVersion: HashSchema,
  /**
   * What is wrong with `config.yaml` as another program left it (spec 7.10). While this is not empty,
   * `config` is the last valid configuration, and it cannot be changed in the app.
   */
  configIssues: z.array(ConfigIssueSchema),
  /** The change that waits for a file, if one does. */
  pending: PendingOperationSchema.nullable(),
})
export type WorkspaceInfo = z.infer<typeof WorkspaceInfoSchema>

export const RecentWorkspaceSchema = z.strictObject({
  /** Names the entry in later calls. */
  key: z.string(),
  name: z.string(),
  folder: z.string(),
  /** The folder that `folder` is in; empty at the top of a drive. */
  parent: z.string(),
  lastOpenedAt: TimestampSchema,
})
export type RecentWorkspace = z.infer<typeof RecentWorkspaceSchema>

export const WorkspaceStateSchema = z.strictObject({
  workspace: WorkspaceInfoSchema.nullable(),
  recent: z.array(RecentWorkspaceSchema),
})
export type WorkspaceState = z.infer<typeof WorkspaceStateSchema>

/** A folder the user picked in the system dialog, and what is in it (spec 5.7). */
export const FolderChoiceSchema = z.strictObject({
  token: z.string(),
  folder: z.string(),
  /** It already is a workspace: creating there opens it instead. */
  workspace: z.boolean(),
  empty: z.boolean(),
  /** Files that would be treated as issues. */
  issueCandidates: z.number().int().min(0),
})
export type FolderChoice = z.infer<typeof FolderChoiceSchema>

export const OpenWorkspaceRequestSchema = z.strictObject({
  /** Exactly one of these names the folder: a token from `chooseFolder`, or the key of a recent entry. */
  token: z.string().exactOptional(),
  recentKey: z.string().exactOptional(),
  /** Confirms the takeover of a lock nobody can vouch for; from a `WORKSPACE_LOCKED` error (spec 10.8). */
  confirmTakeover: z.string().exactOptional(),
  /** Gives up on an interrupted operation; from a `WORKSPACE_RECOVERY_REQUIRED` error (spec 10.5). */
  setAside: z.string().exactOptional(),
})
export type OpenWorkspaceRequest = z.infer<typeof OpenWorkspaceRequestSchema>

export const CreateWorkspaceRequestSchema = z.strictObject({ token: z.string(), name: z.string() })
export type CreateWorkspaceRequest = z.infer<typeof CreateWorkspaceRequestSchema>

export const ChooseStatusRequestSchema = z.strictObject({ id: IssueIdSchema, status: z.string() })
export type ChooseStatusRequest = z.infer<typeof ChooseStatusRequestSchema>

/** A file that is listed as a Problem, by its path as the list gives it (spec 11.6). */
export const ProblemFileRequestSchema = z.strictObject({ path: z.string().min(1).max(1024) })
export type ProblemFileRequest = z.infer<typeof ProblemFileRequestSchema>

/**
 * What became of the wish to open the file of a Problem in the program the system has for it:
 * the system took the file, or it did not, and the message says why in words that can be shown.
 */
export const OpenProblemResultSchema = z.strictObject({ opened: z.boolean(), message: z.string() })
export type OpenProblemResult = z.infer<typeof OpenProblemResultSchema>

export const ApplyChangeRequestSchema = z.strictObject({ id: IssueIdSchema, change: IssueChangeSchema })
export type ApplyChangeRequest = z.input<typeof ApplyChangeRequestSchema>

export const MoveIssueRequestSchema = z.strictObject({ id: IssueIdSchema, target: MoveTargetSchema })
export type MoveIssueRequest = z.infer<typeof MoveIssueRequestSchema>

const Nothing = z.null()

export const workspaceCalls = {
  getState: { channel: IPC_CHANNELS.workspaceGetState, request: z.undefined(), response: WorkspaceStateSchema },
  chooseFolder: {
    channel: IPC_CHANNELS.workspaceChooseFolder,
    request: z.undefined(),
    response: FolderChoiceSchema.nullable(),
  },
  create: {
    channel: IPC_CHANNELS.workspaceCreate,
    request: CreateWorkspaceRequestSchema,
    response: WorkspaceStateSchema,
  },
  open: { channel: IPC_CHANNELS.workspaceOpen, request: OpenWorkspaceRequestSchema, response: WorkspaceStateSchema },
  close: { channel: IPC_CHANNELS.workspaceClose, request: z.undefined(), response: WorkspaceStateSchema },
  refresh: { channel: IPC_CHANNELS.workspaceRefresh, request: z.undefined(), response: Nothing },
  getProblems: {
    channel: IPC_CHANNELS.workspaceGetProblems,
    request: z.undefined(),
    response: z.array(WorkspaceProblemSchema),
  },
  chooseStatus: {
    channel: IPC_CHANNELS.workspaceChooseStatus,
    request: ChooseStatusRequestSchema,
    response: IssueDetailSchema,
  },
  forgetRecent: {
    channel: IPC_CHANNELS.workspaceForgetRecent,
    request: z.strictObject({ key: z.string() }),
    response: WorkspaceStateSchema,
  },
  /** How often each status and priority is carried by an active or archived issue (spec 7.7). */
  getConfigUsage: {
    channel: IPC_CHANNELS.workspaceGetConfigUsage,
    request: z.undefined(),
    response: ConfigUsageSchema,
  },
  /** Tries again to finish the change that waits for a file (spec 10.4). Answers at once when none waits. */
  retryPending: { channel: IPC_CHANNELS.workspaceRetryPending, request: z.undefined(), response: Nothing },
  /** Hands the file of a Problem to the program the system has for it. The path stays in the main process. */
  openProblem: {
    channel: IPC_CHANNELS.workspaceOpenProblem,
    request: ProblemFileRequestSchema,
    response: OpenProblemResultSchema,
  },
  /** Shows the file of a Problem in the system's file manager. */
  revealProblem: { channel: IPC_CHANNELS.workspaceRevealProblem, request: ProblemFileRequestSchema, response: Nothing },
  /** Saves a configuration. The new state of the workspace follows as an event. */
  updateConfig: {
    channel: IPC_CHANNELS.workspaceUpdateConfig,
    request: UpdateConfigRequestSchema,
    response: BulkChangeResultSchema,
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

/** The versions of the configuration (spec 7.8). */
export const configHistoryCalls = {
  list: {
    channel: IPC_CHANNELS.configHistoryList,
    request: z.undefined(),
    response: z.array(ConfigRevisionInfoSchema),
  },
  get: {
    channel: IPC_CHANNELS.configHistoryGet,
    request: GetConfigRevisionRequestSchema,
    response: ConfigRevisionSchema,
  },
  restore: {
    channel: IPC_CHANNELS.configHistoryRestore,
    request: RestoreConfigRequestSchema,
    response: BulkChangeResultSchema,
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

/** Tags across the active and the archived issues (spec 7.6). */
export const tagCalls = {
  list: { channel: IPC_CHANNELS.tagsList, request: z.undefined(), response: z.array(TagInfoSchema) },
  rename: { channel: IPC_CHANNELS.tagsRename, request: RenameTagRequestSchema, response: BulkChangeResultSchema },
  merge: { channel: IPC_CHANNELS.tagsMerge, request: MergeTagsRequestSchema, response: BulkChangeResultSchema },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

export const issueCalls = {
  listActive: {
    channel: IPC_CHANNELS.issuesListActive,
    request: z.undefined(),
    response: z.array(IssueSummarySchema),
  },
  get: {
    channel: IPC_CHANNELS.issuesGet,
    request: z.strictObject({ id: IssueIdSchema }),
    response: IssueDetailSchema,
  },
  create: { channel: IPC_CHANNELS.issuesCreate, request: CreateIssueInputSchema, response: IssueDetailSchema },
  applyChange: {
    channel: IPC_CHANNELS.issuesApplyChange,
    request: ApplyChangeRequestSchema,
    response: IssueDetailSchema,
  },
  move: { channel: IPC_CHANNELS.issuesMove, request: MoveIssueRequestSchema, response: IssueSummarySchema },
  /** Shows the issue file in the system's file manager. The path never reaches the renderer (spec 14.4). */
  reveal: { channel: IPC_CHANNELS.issuesReveal, request: z.strictObject({ id: IssueIdSchema }), response: Nothing },
  /** Puts the path of the issue file on the clipboard, without showing it to the renderer. */
  copyPath: {
    channel: IPC_CHANNELS.issuesCopyPath,
    request: z.strictObject({ id: IssueIdSchema }),
    response: Nothing,
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

const IssueRequestSchema = z.strictObject({ id: IssueIdSchema })

/** Attachments (spec 8.6). Files are named by issue and file name; a path never crosses to the page. */
export const attachmentCalls = {
  list: { channel: IPC_CHANNELS.attachmentsList, request: IssueRequestSchema, response: z.array(AttachmentSchema) },
  /** Shows the system's file dialog and imports what the user picks. Empty when the dialog is cancelled. */
  choose: {
    channel: IPC_CHANNELS.attachmentsChoose,
    request: IssueRequestSchema,
    response: z.array(AttachmentSchema),
  },
  import: {
    channel: IPC_CHANNELS.attachmentsImport,
    request: ImportAttachmentsRequestSchema,
    response: z.array(AttachmentSchema),
  },
  delete: { channel: IPC_CHANNELS.attachmentsDelete, request: AttachmentRequestSchema, response: Nothing },
  reveal: { channel: IPC_CHANNELS.attachmentsReveal, request: AttachmentRequestSchema, response: Nothing },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

/** History (spec 9). */
export const historyCalls = {
  listRevisions: {
    channel: IPC_CHANNELS.historyListRevisions,
    request: IssueRequestSchema,
    response: z.array(RevisionInfoSchema),
  },
  getRevision: {
    channel: IPC_CHANNELS.historyGetRevision,
    request: GetRevisionRequestSchema,
    response: RevisionSchema,
  },
  restoreRevision: {
    channel: IPC_CHANNELS.historyRestoreRevision,
    request: RestoreRevisionRequestSchema,
    response: IssueDetailSchema,
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

/** Archive and trash (spec 8.7 to 8.11). */
export const lifecycleCalls = {
  archive: { channel: IPC_CHANNELS.lifecycleArchive, request: IssueRequestSchema, response: Nothing },
  unarchive: {
    channel: IPC_CHANNELS.lifecycleUnarchive,
    request: ReturnIssueRequestSchema,
    response: IssueDetailSchema,
  },
  trash: { channel: IPC_CHANNELS.lifecycleTrash, request: TrashIssueRequestSchema, response: Nothing },
  restoreFromTrash: {
    channel: IPC_CHANNELS.lifecycleRestoreFromTrash,
    request: ReturnIssueRequestSchema,
    response: IssueDetailSchema,
  },
  /** Removes a trashed issue with its attachments, its history, and its drafts. It cannot be undone. */
  deletePermanently: {
    channel: IPC_CHANNELS.lifecycleDeletePermanently,
    request: IssueRequestSchema,
    response: Nothing,
  },
  emptyTrash: {
    channel: IPC_CHANNELS.lifecycleEmptyTrash,
    request: z.undefined(),
    response: EmptyTrashResultSchema,
  },
  listArchived: {
    channel: IPC_CHANNELS.lifecycleListArchived,
    request: z.undefined(),
    response: z.array(StoredIssueSchema),
  },
  listTrashed: {
    channel: IPC_CHANNELS.lifecycleListTrashed,
    request: z.undefined(),
    response: z.array(StoredIssueSchema),
  },
  get: { channel: IPC_CHANNELS.lifecycleGet, request: StoredIssueRequestSchema, response: StoredIssueDetailSchema },
  getTrashUsage: {
    channel: IPC_CHANNELS.lifecycleGetTrashUsage,
    request: z.undefined(),
    response: TrashUsageSchema,
  },
  archiveCompleted: {
    channel: IPC_CHANNELS.lifecycleArchiveCompleted,
    request: ArchiveCompletedRequestSchema,
    response: ArchiveCompletedResultSchema,
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

/** Emergency drafts (spec 10.7). */
export const recoveryCalls = {
  listDrafts: {
    channel: IPC_CHANNELS.recoveryListDrafts,
    request: z.undefined(),
    response: z.array(EmergencyDraftSchema),
  },
  saveDraft: { channel: IPC_CHANNELS.recoverySaveDraft, request: SaveDraftRequestSchema, response: Nothing },
  discardDraft: {
    channel: IPC_CHANNELS.recoveryDiscardDraft,
    request: DiscardDraftRequestSchema,
    response: Nothing,
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>

/** The menu asks for a recent workspace; the window opens it, after asking about unsaved text (spec 12.9). */
export const OpenRecentRequestedEventSchema = z.strictObject({ key: z.string() })
export type OpenRecentRequestedEvent = z.infer<typeof OpenRecentRequestedEventSchema>

/** Something in the index of active issues changed. A prompt to ask again, not the data itself (spec 13.3). */
export const IssuesChangedEventSchema = z.strictObject({
  type: z.enum(["added", "changed", "removed"]),
  id: IssueIdSchema,
  /** The version of the file now, for an issue that was added or changed. */
  version: HashSchema.exactOptional(),
})
export type IssuesChangedEvent = z.infer<typeof IssuesChangedEventSchema>

/** The open workspace stopped accepting changes and was closed (spec 10.4, 10.8). */
export const WorkspaceStoppedEventSchema = z.strictObject({
  code: z.enum(["WORKSPACE_LOCK_LOST", "WORKSPACE_RECOVERY_REQUIRED", "WORKSPACE_NOT_FOUND"]),
  message: z.string(),
})
export type WorkspaceStoppedEvent = z.infer<typeof WorkspaceStoppedEventSchema>

/** What a menu item or a shortcut asks the window to do (spec 12.10, 12.13). */
export const APP_COMMANDS = [
  "new-workspace",
  "open-workspace",
  "close-workspace",
  "refresh",
  "new-issue",
  "find",
] as const
export const AppCommandSchema = z.enum(APP_COMMANDS)
export type AppCommand = z.infer<typeof AppCommandSchema>
