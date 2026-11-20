import type { AppInfo, Preferences, SetPreferenceRequest, ThemeChangedEvent } from "./app"
import type {
  AppCommand,
  ApplyChangeRequest,
  ChooseStatusRequest,
  CreateWorkspaceRequest,
  FolderChoice,
  IssuesChangedEvent,
  MoveIssueRequest,
  OpenWorkspaceRequest,
  WorkspaceState,
  WorkspaceStoppedEvent,
} from "./calls"
import type { IpcResult } from "./ipc/result"
import type { CreateIssueInput, IssueDetail, IssueSummary, WorkspaceProblem } from "./issues"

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
  }
  readonly issues: {
    listActive(): Promise<IpcResult<IssueSummary[]>>
    get(request: { id: number }): Promise<IpcResult<IssueDetail>>
    create(request: CreateIssueInput): Promise<IpcResult<IssueDetail>>
    applyChange(request: ApplyChangeRequest): Promise<IpcResult<IssueDetail>>
    move(request: MoveIssueRequest): Promise<IpcResult<IssueSummary>>
    onChanged(listener: (event: IssuesChangedEvent) => void): Unsubscribe
  }
}
