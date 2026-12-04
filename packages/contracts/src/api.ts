import type {
  AppInfo,
  CloseAnswer,
  CloseGuardRequest,
  ExternalLinkRequest,
  ExternalLinkResult,
  PageFailureReport,
  Preferences,
  SetPreferenceRequest,
  ThemeChangedEvent,
} from "./app"
import type {
  AppCommand,
  ApplyChangeRequest,
  ChooseStatusRequest,
  CreateWorkspaceRequest,
  FolderChoice,
  IssuesChangedEvent,
  MoveIssueRequest,
  OpenProblemResult,
  OpenRecentRequestedEvent,
  OpenWorkspaceRequest,
  ProblemFileRequest,
  WorkspaceState,
  WorkspaceStoppedEvent,
} from "./calls"
import type { Attachment, AttachmentRequest, AttachmentsChangedEvent } from "./attachments"
import type {
  BulkChangeResult,
  BulkProgressEvent,
  ConfigRevision,
  ConfigRevisionInfo,
  ConfigUsage,
  GetConfigRevisionRequest,
  MergeTagsRequest,
  RenameTagRequest,
  RestoreConfigRequest,
  TagInfo,
  UpdateConfigRequest,
} from "./config"
import type { GetRevisionRequest, RestoreRevisionRequest, Revision, RevisionInfo } from "./history"
import type { IpcResult } from "./ipc/result"
import type {
  ArchiveCompletedRequest,
  ArchiveCompletedResult,
  EmptyTrashResult,
  LifecycleChangedEvent,
  ReturnIssueRequest,
  StoredIssue,
  StoredIssueDetail,
  StoredIssueRequest,
  TrashIssueRequest,
  TrashUsage,
} from "./lifecycle"
import type { CreateIssueInput, IssueDetail, IssueSummary, WorkspaceProblem } from "./issues"
import type { DiscardDraftRequest, EmergencyDraft, SaveDraftRequest } from "./recovery"

export type Unsubscribe = () => void

/**
 * A file the user dropped on the window or pasted into it, as the page holds it. This package knows
 * no browser types, so it names only what is used of one.
 */
export interface UserFile {
  readonly name: string
  readonly type: string
  arrayBuffer(): Promise<ArrayBuffer>
}

/** Everything the preload script exposes to the renderer as `window.napkid` (spec 4.2). */
export interface NapkidApi {
  readonly app: {
    getInfo(): Promise<IpcResult<AppInfo>>
    getPreferences(): Promise<IpcResult<Preferences>>
    setPreference(request: SetPreferenceRequest): Promise<IpcResult<Preferences>>
    onThemeChanged(listener: (event: ThemeChangedEvent) => void): Unsubscribe
    /** A menu item or shortcut that the window has to act on. */
    onCommand(listener: (command: AppCommand) => void): Unsubscribe
    /** Asks the user, in a dialog of the main process, and opens an `https` link in the browser (spec 14.6). */
    openExternalLink(request: ExternalLinkRequest): Promise<IpcResult<ExternalLinkResult>>
    /** Tells the main process whether closing the window has to wait for an answer (spec 12.9). */
    setCloseGuard(request: CloseGuardRequest): Promise<IpcResult<null>>
    answerCloseRequest(request: CloseAnswer): Promise<IpcResult<null>>
    /** Has the main process write to the log where the page failed while it was drawn (spec 12.15). */
    reportPageFailure(request: PageFailureReport): Promise<IpcResult<null>>
    /** The user wants to close the window while the guard is on. */
    onCloseRequested(listener: () => void): Unsubscribe
  }
  readonly workspace: {
    getState(): Promise<IpcResult<WorkspaceState>>
    /** Shows the system's folder dialog. `null` when the user cancelled it. */
    chooseFolder(): Promise<IpcResult<FolderChoice | null>>
    create(request: CreateWorkspaceRequest): Promise<IpcResult<WorkspaceState>>
    open(request: OpenWorkspaceRequest): Promise<IpcResult<WorkspaceState>>
    close(): Promise<IpcResult<WorkspaceState>>
    refresh(): Promise<IpcResult<null>>
    getProblems(): Promise<IpcResult<WorkspaceProblem[]>>
    chooseStatus(request: ChooseStatusRequest): Promise<IpcResult<IssueDetail>>
    forgetRecent(request: { key: string }): Promise<IpcResult<WorkspaceState>>
    /** Tries again to finish a change that waits for a file. The state that follows says whether one still waits. */
    retryPending(): Promise<IpcResult<null>>
    /** Opens the file of a Problem in the program the system has for it (spec 11.6). */
    openProblem(request: ProblemFileRequest): Promise<IpcResult<OpenProblemResult>>
    /** Shows the file of a Problem in the system's file manager (spec 11.6). */
    revealProblem(request: ProblemFileRequest): Promise<IpcResult<null>>
    getConfigUsage(): Promise<IpcResult<ConfigUsage>>
    /** Saves a configuration (spec 7.7). What the workspace is afterwards arrives through `onChanged`. */
    updateConfig(request: UpdateConfigRequest): Promise<IpcResult<BulkChangeResult>>
    onChanged(listener: (state: WorkspaceState) => void): Unsubscribe
    onStopped(listener: (event: WorkspaceStoppedEvent) => void): Unsubscribe
    onProblemsChanged(listener: () => void): Unsubscribe
    /** How far a change that rewrites issue files has come (spec 7.7). */
    onBulkProgress(listener: (event: BulkProgressEvent) => void): Unsubscribe
    onOpenRecentRequested(listener: (event: OpenRecentRequestedEvent) => void): Unsubscribe
  }
  readonly issues: {
    listActive(): Promise<IpcResult<IssueSummary[]>>
    get(request: { id: number }): Promise<IpcResult<IssueDetail>>
    create(request: CreateIssueInput): Promise<IpcResult<IssueDetail>>
    applyChange(request: ApplyChangeRequest): Promise<IpcResult<IssueDetail>>
    move(request: MoveIssueRequest): Promise<IpcResult<IssueSummary>>
    reveal(request: { id: number }): Promise<IpcResult<null>>
    copyPath(request: { id: number }): Promise<IpcResult<null>>
    onChanged(listener: (event: IssuesChangedEvent) => void): Unsubscribe
  }
  readonly attachments: {
    list(request: { id: number }): Promise<IpcResult<Attachment[]>>
    /** Shows the system's file dialog and imports what the user picks. */
    choose(request: { id: number }): Promise<IpcResult<Attachment[]>>
    /**
     * Imports files the user dropped or pasted. The preload script takes their paths, or their bytes
     * when they are not files on disk, and hands them to the main process. The page sees neither.
     */
    importFiles(id: number, files: readonly UserFile[]): Promise<IpcResult<Attachment[]>>
    delete(request: AttachmentRequest): Promise<IpcResult<null>>
    reveal(request: AttachmentRequest): Promise<IpcResult<null>>
    onChanged(listener: (event: AttachmentsChangedEvent) => void): Unsubscribe
  }
  readonly history: {
    listRevisions(request: { id: number }): Promise<IpcResult<RevisionInfo[]>>
    getRevision(request: GetRevisionRequest): Promise<IpcResult<Revision>>
    restoreRevision(request: RestoreRevisionRequest): Promise<IpcResult<IssueDetail>>
  }
  readonly lifecycle: {
    archive(request: { id: number }): Promise<IpcResult<null>>
    unarchive(request: ReturnIssueRequest): Promise<IpcResult<IssueDetail>>
    trash(request: TrashIssueRequest): Promise<IpcResult<null>>
    restoreFromTrash(request: ReturnIssueRequest): Promise<IpcResult<IssueDetail>>
    deletePermanently(request: { id: number }): Promise<IpcResult<null>>
    emptyTrash(): Promise<IpcResult<EmptyTrashResult>>
    listArchived(): Promise<IpcResult<StoredIssue[]>>
    listTrashed(): Promise<IpcResult<StoredIssue[]>>
    /** An archived or trashed issue in full, for the read-only view. */
    get(request: StoredIssueRequest): Promise<IpcResult<StoredIssueDetail>>
    getTrashUsage(): Promise<IpcResult<TrashUsage>>
    /** Archives the completed issues that are due (spec 8.9), except those named as unsaved. */
    archiveCompleted(request: ArchiveCompletedRequest): Promise<IpcResult<ArchiveCompletedResult>>
    onChanged(listener: (event: LifecycleChangedEvent) => void): Unsubscribe
  }
  readonly configHistory: {
    list(): Promise<IpcResult<ConfigRevisionInfo[]>>
    get(request: GetConfigRevisionRequest): Promise<IpcResult<ConfigRevision>>
    restore(request: RestoreConfigRequest): Promise<IpcResult<BulkChangeResult>>
  }
  readonly tags: {
    list(): Promise<IpcResult<TagInfo[]>>
    rename(request: RenameTagRequest): Promise<IpcResult<BulkChangeResult>>
    merge(request: MergeTagsRequest): Promise<IpcResult<BulkChangeResult>>
  }
  readonly recovery: {
    listDrafts(): Promise<IpcResult<EmergencyDraft[]>>
    saveDraft(request: SaveDraftRequest): Promise<IpcResult<null>>
    discardDraft(request: DiscardDraftRequest): Promise<IpcResult<null>>
  }
}
