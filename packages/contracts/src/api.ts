import type {
  AppInfo,
  CloseAnswer,
  CloseGuardRequest,
  ExternalLinkRequest,
  ExternalLinkResult,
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
  OpenRecentRequestedEvent,
  OpenWorkspaceRequest,
  WorkspaceState,
  WorkspaceStoppedEvent,
} from "./calls"
import type { IpcResult } from "./ipc/result"
import type { CreateIssueInput, IssueDetail, IssueSummary, WorkspaceProblem } from "./issues"
import type { DiscardDraftRequest, EmergencyDraft, SaveDraftRequest } from "./recovery"

export type Unsubscribe = () => void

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
    onChanged(listener: (state: WorkspaceState) => void): Unsubscribe
    onStopped(listener: (event: WorkspaceStoppedEvent) => void): Unsubscribe
    onProblemsChanged(listener: () => void): Unsubscribe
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
  readonly recovery: {
    listDrafts(): Promise<IpcResult<EmergencyDraft[]>>
    saveDraft(request: SaveDraftRequest): Promise<IpcResult<null>>
    discardDraft(request: DiscardDraftRequest): Promise<IpcResult<null>>
  }
}
