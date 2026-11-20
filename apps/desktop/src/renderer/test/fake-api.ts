import {
  type AppCommand,
  type AppInfo,
  type CreateIssueInput,
  defaultWorkspaceConfig,
  err,
  type FolderChoice,
  type IpcError,
  type IpcResult,
  type IssueDetail,
  type IssueSummary,
  type IssuesChangedEvent,
  type MoveIssueRequest,
  type NapkidApi,
  type OpenWorkspaceRequest,
  ok,
  type Preferences,
  type RecentWorkspace,
  type SetPreferenceRequest,
  type ThemeChangedEvent,
  type ThemePreference,
  type WorkspaceConfig,
  type WorkspaceProblem,
  type WorkspaceState,
  type WorkspaceStoppedEvent,
} from "@napkid/contracts"

const HASH = `sha256:${"0".repeat(64)}`

/** An issue for tests: everything has a default, so a test names only what it is about. */
export function issue(id: number, overrides: Partial<IssueSummary> = {}): IssueSummary {
  return {
    id,
    title: `Issue ${id}`,
    status: "backlog",
    rank: String(id).padStart(3, "0"),
    priority: null,
    dueDate: null,
    tags: [],
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    completedAt: null,
    warnings: [],
    version: HASH,
    ...overrides,
  }
}

export interface FakeWorkspace {
  readonly name?: string
  readonly issues?: readonly IssueSummary[]
  readonly problems?: readonly WorkspaceProblem[]
  readonly config?: (config: WorkspaceConfig) => WorkspaceConfig
}

export interface FakeApiOptions {
  readonly info?: IpcResult<AppInfo>
  readonly theme?: ThemePreference
  /** The workspace that is open when the window starts. */
  readonly workspace?: FakeWorkspace
  readonly recent?: readonly RecentWorkspace[]
}

export interface FakeApi {
  readonly api: NapkidApi
  /** Every request passed to `setPreference`, in order. */
  readonly setPreferenceRequests: SetPreferenceRequest[]
  readonly openRequests: OpenWorkspaceRequest[]
  readonly createRequests: CreateIssueInput[]
  readonly moveRequests: MoveIssueRequest[]
  readonly calls: string[]
  /** Makes the next `setPreference` fail the way a failed write in the main process does. */
  failNextSetPreference(): void
  /** Makes the next call with this name answer with the given error. */
  failNext(call: string, error: IpcError): void
  /** What the folder dialog returns next; `null` is a cancelled dialog. */
  chooseNext(choice: FolderChoice | null): void
  /** Delivers the event the main process sends when the theme changes outside the page, for example from the menu. */
  emitThemeChanged(theme: ThemePreference): void
  emitCommand(command: AppCommand): void
  emitStopped(event: WorkspaceStoppedEvent): void
  /** Changes the issues the way another program would, and tells the window. */
  changeIssues(change: (issues: IssueSummary[]) => IssueSummary[]): void
  changeProblems(problems: readonly WorkspaceProblem[]): void
  issues(): IssueSummary[]
  listenerCount(): number
}

/** An in-memory stand-in for the preload API, behaving like the main process behind it. */
export function createFakeApi(options: FakeApiOptions = {}): FakeApi {
  const info = options.info ?? ok({ name: "napkid", version: "9.8.7", platform: "linux" as const })
  let preferences: Preferences = { theme: options.theme ?? "system" }
  let failNext = false
  const themeListeners = new Set<(event: ThemeChangedEvent) => void>()
  const commandListeners = new Set<(command: AppCommand) => void>()
  const stateListeners = new Set<(state: WorkspaceState) => void>()
  const stoppedListeners = new Set<(event: WorkspaceStoppedEvent) => void>()
  const problemListeners = new Set<() => void>()
  const issueListeners = new Set<(event: IssuesChangedEvent) => void>()
  const failures = new Map<string, IpcError>()
  const setPreferenceRequests: SetPreferenceRequest[] = []
  const openRequests: OpenWorkspaceRequest[] = []
  const createRequests: CreateIssueInput[] = []
  const moveRequests: MoveIssueRequest[] = []
  const calls: string[] = []

  let recent: RecentWorkspace[] = [...(options.recent ?? [])]
  let nextFolder: FolderChoice | null = null
  let config: WorkspaceConfig | null = null
  let issues: IssueSummary[] = []
  let problems: WorkspaceProblem[] = []

  function openFake(workspace: FakeWorkspace, name: string): void {
    const base = defaultWorkspaceConfig(workspace.name ?? name)
    config = workspace.config?.(base) ?? base
    issues = [...(workspace.issues ?? [])]
    problems = [...(workspace.problems ?? [])]
    const entry = {
      key: `key-${name}`,
      name: config.workspace.name,
      folder: name,
      parent: "boards",
      lastOpenedAt: "2026-11-12T09:00:00Z",
    }
    recent = [entry, ...recent.filter((other) => other.key !== entry.key)]
  }
  if (options.workspace !== undefined) {
    openFake(options.workspace, "started")
    recent = [...(options.recent ?? [])]
  }

  const state = (): WorkspaceState => ({
    workspace: config === null ? null : { id: `id-${config.workspace.name}`, config },
    recent,
  })
  const sorted = (): IssueSummary[] => {
    const order = new Map((config?.statuses.options ?? []).map((status, position) => [status.id, position]))
    return [...issues].sort(
      (a, b) =>
        (order.get(a.status) ?? 0) - (order.get(b.status) ?? 0) ||
        ((a.rank ?? "") < (b.rank ?? "") ? -1 : (a.rank ?? "") > (b.rank ?? "") ? 1 : a.id - b.id),
    )
  }
  const detail = (summary: IssueSummary): IssueDetail => ({
    ...summary,
    description: { text: "", hash: HASH },
    updates: [],
  })
  /** Runs a call the way the bridge does: asynchronously, and with the planned failure if there is one. */
  function answer<T>(name: string, run: () => IpcResult<T>): Promise<IpcResult<T>> {
    calls.push(name)
    const failure = failures.get(name)
    if (failure !== undefined) {
      failures.delete(name)
      return Promise.resolve({ ok: false, error: failure })
    }
    return Promise.resolve(run())
  }
  const closed = <T>(): IpcResult<T> => err("WORKSPACE_NOT_FOUND", "No workspace is open.")
  const subscribe =
    <T>(listeners: Set<(payload: T) => void>) =>
    (listener: (payload: T) => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  const stateChanged = (): WorkspaceState => {
    const current = state()
    for (const listener of stateListeners) {
      listener(current)
    }
    return current
  }

  const emitThemeChanged = (theme: ThemePreference): void => {
    preferences = { ...preferences, theme }
    for (const listener of themeListeners) {
      listener({ theme })
    }
  }

  return {
    setPreferenceRequests,
    openRequests,
    createRequests,
    moveRequests,
    calls,
    failNextSetPreference: () => {
      failNext = true
    },
    failNext: (call, error) => {
      failures.set(call, error)
    },
    chooseNext: (choice) => {
      nextFolder = choice
    },
    emitThemeChanged,
    emitCommand: (command) => {
      for (const listener of commandListeners) {
        listener(command)
      }
    },
    emitStopped: (event) => {
      config = null
      for (const listener of stoppedListeners) {
        listener(event)
      }
      stateChanged()
    },
    changeIssues: (change) => {
      issues = change(issues)
      for (const listener of issueListeners) {
        listener({ type: "changed", id: 1 })
      }
    },
    changeProblems: (next) => {
      problems = [...next]
      for (const listener of problemListeners) {
        listener()
      }
    },
    issues: sorted,
    listenerCount: () => themeListeners.size,
    api: {
      app: {
        getInfo: () => Promise.resolve(info),
        getPreferences: () => Promise.resolve(ok(preferences)),
        setPreference: (request) => {
          setPreferenceRequests.push(request)
          if (failNext) {
            failNext = false
            return Promise.resolve(err("INTERNAL_ERROR", "The preference could not be saved."))
          }
          emitThemeChanged(request.value)
          return Promise.resolve(ok(preferences))
        },
        onThemeChanged: subscribe(themeListeners),
        onCommand: subscribe(commandListeners),
      },
      workspace: {
        getState: () => answer("getState", () => ok(state())),
        chooseFolder: () => answer("chooseFolder", () => ok(nextFolder)),
        create: (request) =>
          answer("create", () => {
            if (request.name.trim() === "") {
              return err("VALIDATION_ERROR", "A workspace name is one line of 1 to 100 characters.")
            }
            openFake({ name: request.name.trim() }, request.token)
            return ok(stateChanged())
          }),
        open: (request) => {
          openRequests.push(request)
          return answer("open", () => {
            const name = request.recentKey?.replace("key-", "") ?? request.token ?? "opened"
            openFake({ name: recent.find((entry) => entry.key === request.recentKey)?.name ?? name }, name)
            return ok(stateChanged())
          })
        },
        close: () =>
          answer("close", () => {
            config = null
            return ok(stateChanged())
          }),
        refresh: () => answer("refresh", () => (config === null ? closed() : ok(null))),
        getProblems: () => answer("getProblems", () => (config === null ? closed() : ok(problems))),
        chooseStatus: (request) =>
          answer("chooseStatus", () => {
            const fixed = issue(request.id, { status: request.status })
            issues = [...issues, fixed]
            problems = problems.filter((problem) => problem.id !== request.id)
            return ok(detail(fixed))
          }),
        forgetRecent: (request) =>
          answer("forgetRecent", () => {
            recent = recent.filter((entry) => entry.key !== request.key)
            return ok(stateChanged())
          }),
        onChanged: subscribe(stateListeners),
        onStopped: subscribe(stoppedListeners),
        onProblemsChanged: subscribe(problemListeners),
      },
      issues: {
        listActive: () => answer("listActive", () => (config === null ? closed() : ok(sorted()))),
        get: (request) =>
          answer("get", () => {
            const found = issues.find((entry) => entry.id === request.id)
            return found === undefined ? err("ISSUE_NOT_FOUND", "No such issue.") : ok(detail(found))
          }),
        create: (request) => {
          createRequests.push(request)
          return answer("createIssue", () => {
            if (request.title.trim() === "") {
              return err("VALIDATION_ERROR", "A title is one line of 1 to 200 characters.")
            }
            const id = issues.reduce((highest, entry) => Math.max(highest, entry.id), 0) + 1
            const created = issue(id, {
              title: request.title.trim(),
              status: request.status ?? config?.statuses.default ?? "backlog",
              rank: "000",
              priority: request.priority ?? null,
              dueDate: request.dueDate ?? null,
              tags: [...(request.tags ?? [])].map((tag) => tag.trim()),
            })
            issues = [...issues, created]
            return ok(detail(created))
          })
        },
        applyChange: () => answer("applyChange", () => err("INTERNAL_ERROR", "Not part of this fake.")),
        move: (request) => {
          moveRequests.push(request)
          return answer("move", () => {
            const moved = issues.find((entry) => entry.id === request.id)
            if (moved === undefined) {
              return err("ISSUE_NOT_FOUND", "No such issue.")
            }
            const previous = issues.find((entry) => entry.id === request.target.previousId)
            const updated = { ...moved, status: request.target.status, rank: `${previous?.rank ?? ""}5` }
            issues = issues.map((entry) => (entry.id === request.id ? updated : entry))
            return ok(updated)
          })
        },
        onChanged: subscribe(issueListeners),
      },
    },
  }
}
