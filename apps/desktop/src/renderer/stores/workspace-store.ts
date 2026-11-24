import type {
  CreateIssueInput,
  FolderChoice,
  IpcError,
  IpcResult,
  IssueDetail,
  IssueSummary,
  MoveTarget,
  NapkidApi,
  OpenProblemResult,
  OpenWorkspaceRequest,
  RecentWorkspace,
  WorkspaceInfo,
  WorkspaceProblem,
  WorkspaceState,
} from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"
import { settle } from "@/lib/settle"

/**
 * The open workspace as the window knows it (spec 12.14): a projection of what the main process holds.
 * The core is authoritative; this store asks again whenever it is told that something changed.
 */
export interface WorkspaceStoreState {
  /** False until the main process has said whether a workspace is open. */
  readonly ready: boolean
  readonly workspace: WorkspaceInfo | null
  readonly recent: readonly RecentWorkspace[]
  readonly issues: readonly IssueSummary[]
  readonly problems: readonly WorkspaceProblem[]
  /** The most recent failure. It stays until it is dismissed or an operation succeeds (INV-13). */
  readonly error: IpcError | null
  /** Why the workspace was closed without the user asking, if it was. */
  readonly notice: string | null
  /** A try to finish the change that waits is on its way (spec 10.4). */
  readonly retrying: boolean
  /** Why the last try did not get through, until the next one or until nothing waits any more. */
  readonly retryFailure: string | null
  /**
   * The order of the cards while a move is on its way to disk: status ID to issue IDs. The board shows
   * this instead of the stored order, so a card does not jump back while the move is being written.
   */
  readonly pendingOrder: Readonly<Record<string, readonly number[]>> | null
  readonly load: () => Promise<void>
  readonly stateChanged: (state: WorkspaceState) => Promise<void>
  readonly stopped: (message: string) => void
  /** Says something that the user should read once, above whatever the window shows. */
  readonly announce: (message: string) => void
  readonly chooseFolder: () => Promise<FolderChoice | null>
  readonly createWorkspace: (token: string, name: string) => Promise<IpcResult<WorkspaceState>>
  readonly openWorkspace: (request: OpenWorkspaceRequest) => Promise<IpcResult<WorkspaceState>>
  readonly closeWorkspace: () => Promise<void>
  readonly forgetRecent: (key: string) => Promise<void>
  readonly reloadIssues: () => Promise<void>
  readonly reloadProblems: () => Promise<void>
  readonly refresh: () => Promise<void>
  /** Tries again to finish the change that waits for a file. */
  readonly retryPending: () => Promise<void>
  readonly createIssue: (input: CreateIssueInput) => Promise<IpcResult<IssueDetail>>
  readonly moveIssue: (
    id: number,
    target: MoveTarget,
    order: Readonly<Record<string, readonly number[]>>,
  ) => Promise<void>
  readonly chooseStatus: (id: number, status: string) => Promise<IpcResult<IssueDetail>>
  /** Hands the file of a Problem to the program the system has for it. The answer says whether it was taken. */
  readonly openProblem: (path: string) => Promise<IpcResult<OpenProblemResult>>
  /** Shows the file of a Problem in the system's file manager. */
  readonly revealProblem: (path: string) => Promise<IpcResult<null>>
  readonly dismissError: () => void
  readonly dismissNotice: () => void
}

export type WorkspaceStore = StoreApi<WorkspaceStoreState>

export function createWorkspaceStore(api: NapkidApi): WorkspaceStore {
  return createStore<WorkspaceStoreState>()((set, get) => {
    /** Keeps the outcome of a workspace-level call: the new state, or the failure for everyone to see. */
    async function adopt(result: IpcResult<WorkspaceState>): Promise<IpcResult<WorkspaceState>> {
      if (result.ok) {
        set({ error: null })
        await get().stateChanged(result.data)
      }
      return result
    }

    return {
      ready: false,
      workspace: null,
      recent: [],
      issues: [],
      problems: [],
      error: null,
      notice: null,
      retrying: false,
      retryFailure: null,
      pendingOrder: null,

      async load() {
        const result = await settle(api.workspace.getState())
        if (result.ok) {
          await get().stateChanged(result.data)
        } else {
          set({ error: result.error })
        }
        set({ ready: true })
      },

      async stateChanged(state) {
        const switched = state.workspace?.id !== get().workspace?.id
        set({
          workspace: state.workspace,
          recent: state.recent,
          ...(switched ? { issues: [], problems: [], pendingOrder: null } : {}),
          // What a try said is about the change that waited then.
          ...(switched || (state.workspace?.pending ?? null) === null ? { retryFailure: null } : {}),
        })
        if (state.workspace !== null) {
          await Promise.all([get().reloadIssues(), get().reloadProblems()])
        }
      },

      stopped(message) {
        // The workspace is closed from this moment on, and the notice says why. Calls that were on
        // their way come back with failures of their own, which would only repeat it.
        set({ notice: message, error: null, workspace: null, issues: [], problems: [], pendingOrder: null })
      },

      announce(message) {
        set({ notice: message })
      },

      async chooseFolder() {
        const result = await settle(api.workspace.chooseFolder())
        if (!result.ok) {
          set({ error: result.error })
          return null
        }
        return result.data
      },

      createWorkspace: async (token, name) => adopt(await settle(api.workspace.create({ token, name }))),
      openWorkspace: async (request) => adopt(await settle(api.workspace.open(request))),

      async closeWorkspace() {
        const result = await adopt(await settle(api.workspace.close()))
        if (!result.ok) {
          set({ error: result.error })
        }
      },

      async forgetRecent(key) {
        const result = await adopt(await settle(api.workspace.forgetRecent({ key })))
        if (!result.ok) {
          set({ error: result.error })
        }
      },

      async reloadIssues() {
        const result = await settle(api.issues.listActive())
        if (result.ok) {
          set({ issues: result.data })
        } else if (get().workspace !== null) {
          set({ error: result.error })
        }
      },

      async reloadProblems() {
        const result = await settle(api.workspace.getProblems())
        if (result.ok) {
          set({ problems: result.data })
        } else if (get().workspace !== null) {
          set({ error: result.error })
        }
      },

      async refresh() {
        const result = await settle(api.workspace.refresh())
        // A look that found the workspace gone has closed it, and the notice has said so.
        if (get().workspace === null) {
          return
        }
        set({ error: result.ok ? null : result.error })
        await Promise.all([get().reloadIssues(), get().reloadProblems()])
      },

      async retryPending() {
        if (get().retrying) {
          return
        }
        set({ retrying: true, retryFailure: null })
        const result = await settle(api.workspace.retryPending())
        // When the change is through, the main process says so with the state of the workspace, and
        // that is what makes this store read the issues and the Problems again.
        set({ retrying: false, retryFailure: result.ok ? null : result.error.message })
      },

      async createIssue(input) {
        const result = await settle(api.issues.create(input))
        if (result.ok) {
          set({ error: null })
          await get().reloadIssues()
        }
        return result
      },

      async moveIssue(id, target, order) {
        set({ pendingOrder: order })
        const result = await settle(api.issues.move({ id, target }))
        await get().reloadIssues()
        // Whatever happened, the stored order is what counts now: on failure the card is back in its place.
        set({ pendingOrder: null, error: result.ok ? null : result.error })
      },

      async chooseStatus(id, status) {
        const result = await settle(api.workspace.chooseStatus({ id, status }))
        if (result.ok) {
          set({ error: null })
          await Promise.all([get().reloadIssues(), get().reloadProblems()])
        }
        return result
      },

      openProblem: (path) => settle(api.workspace.openProblem({ path })),
      revealProblem: (path) => settle(api.workspace.revealProblem({ path })),

      dismissError: () => set({ error: null }),
      dismissNotice: () => set({ notice: null }),
    }
  })
}
