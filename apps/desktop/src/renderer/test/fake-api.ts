import {
  type AppCommand,
  type AppInfo,
  type ApplyChangeRequest,
  type CreateIssueInput,
  type DiscardDraftRequest,
  defaultWorkspaceConfig,
  type EmergencyDraft,
  type ExternalLinkResult,
  err,
  type FolderChoice,
  type IpcError,
  type IpcResult,
  type IssueDetail,
  type IssueSummary,
  type IssuesChangedEvent,
  type MoveIssueRequest,
  type NapkidApi,
  type OpenRecentRequestedEvent,
  type OpenWorkspaceRequest,
  ok,
  type Preferences,
  type RecentWorkspace,
  type SaveDraftRequest,
  type SetPreferenceRequest,
  type ThemeChangedEvent,
  type ThemePreference,
  type WorkspaceConfig,
  type WorkspaceProblem,
  type WorkspaceState,
  type WorkspaceStoppedEvent,
} from "@napkid/contracts"

const HASH = `sha256:${"0".repeat(64)}`

/** Stands in for the region hash of the core: equal for equal text, in the shape the contract asks for. */
export function fakeHash(text: string): string {
  let value = 2166136261
  for (const character of text) {
    value = Math.imul(value ^ (character.codePointAt(0) ?? 0), 16777619) >>> 0
  }
  return `sha256:${value.toString(16).padStart(8, "0").repeat(8)}`
}

/** Text as the core stores it in a region: LF line endings, no blank lines around it. */
function normalize(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/^(\s*\n)+/, "")
    .replace(/(\n\s*)+$/, "")
}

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
  /** The description of each issue, by ID. An issue without an entry has an empty one. */
  readonly descriptions?: Readonly<Record<number, string>>
  /** Emergency drafts that are on disk when the workspace opens. */
  readonly drafts?: readonly EmergencyDraft[]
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
  readonly applyRequests: ApplyChangeRequest[]
  readonly saveDraftRequests: SaveDraftRequest[]
  readonly discardDraftRequests: DiscardDraftRequest[]
  /** The addresses handed to `openExternalLink`. */
  readonly linkRequests: string[]
  readonly revealRequests: number[]
  readonly copyPathRequests: number[]
  /** The answers the window gave to close requests. */
  readonly closeAnswers: boolean[]
  readonly calls: string[]
  /** Makes the next `setPreference` fail the way a failed write in the main process does. */
  failNextSetPreference(): void
  /** Makes the next call with this name answer with the given error. */
  failNext(call: string, error: IpcError): void
  /** Holds the next call with this name back until the returned function is called. */
  holdNext(call: string): () => void
  /** What the folder dialog returns next; `null` is a cancelled dialog. */
  chooseNext(choice: FolderChoice | null): void
  /** What the link question of the main process answers next. */
  answerLinksWith(outcome: ExternalLinkResult["outcome"]): void
  /** Delivers the event the main process sends when the theme changes outside the page, for example from the menu. */
  emitThemeChanged(theme: ThemePreference): void
  emitCommand(command: AppCommand): void
  emitStopped(event: WorkspaceStoppedEvent): void
  /** The user closes the window. */
  emitCloseRequested(): void
  emitOpenRecent(key: string): void
  /** Changes the issues the way another program would, and tells the window. */
  changeIssues(change: (issues: IssueSummary[]) => IssueSummary[]): void
  /** Changes one issue the way another program would: its fields, its description, or both. */
  changeIssue(id: number, change: { fields?: Partial<IssueSummary>; description?: string }): void
  /** Deletes an issue file the way another program would. */
  removeIssue(id: number): void
  /** Turns an issue file into one the app cannot manage, the way a bad edit in another program would. */
  breakIssue(id: number, message: string): void
  /** Puts a broken issue file back exactly as it was. */
  repairIssue(id: number): void
  changeProblems(problems: readonly WorkspaceProblem[]): void
  issues(): IssueSummary[]
  description(id: number): string
  drafts(): EmergencyDraft[]
  closeGuardArmed(): boolean
  listenerCount(): number
}

const FIELD_OF = {
  "set-title": "title",
  "set-status": "status",
  "set-priority": "priority",
  "set-due-date": "dueDate",
  "set-tags": "tags",
} as const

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
  const closeListeners = new Set<() => void>()
  const openRecentListeners = new Set<(event: OpenRecentRequestedEvent) => void>()
  const failures = new Map<string, IpcError>()
  const held = new Map<string, Promise<void>>()
  const setPreferenceRequests: SetPreferenceRequest[] = []
  const openRequests: OpenWorkspaceRequest[] = []
  const createRequests: CreateIssueInput[] = []
  const moveRequests: MoveIssueRequest[] = []
  const applyRequests: ApplyChangeRequest[] = []
  const saveDraftRequests: SaveDraftRequest[] = []
  const discardDraftRequests: DiscardDraftRequest[] = []
  const linkRequests: string[] = []
  const revealRequests: number[] = []
  const copyPathRequests: number[] = []
  const closeAnswers: boolean[] = []
  const calls: string[] = []

  let recent: RecentWorkspace[] = [...(options.recent ?? [])]
  let nextFolder: FolderChoice | null = null
  let linkOutcome: ExternalLinkResult["outcome"] = "opened"
  let closeGuard = false
  let config: WorkspaceConfig | null = null
  let issues: IssueSummary[] = []
  let problems: WorkspaceProblem[] = []
  let versions = 0
  const descriptions = new Map<number, string>()
  const drafts = new Map<number, EmergencyDraft>()
  /** Issues whose file has become a Problem: the reason, and the issue as it was. */
  const broken = new Map<number, { message: string; issue: IssueSummary }>()

  function openFake(workspace: FakeWorkspace, name: string): void {
    const base = defaultWorkspaceConfig(workspace.name ?? name)
    config = workspace.config?.(base) ?? base
    issues = [...(workspace.issues ?? [])]
    problems = [...(workspace.problems ?? [])]
    descriptions.clear()
    drafts.clear()
    broken.clear()
    for (const [id, text] of Object.entries(workspace.descriptions ?? {})) {
      descriptions.set(Number(id), normalize(text))
    }
    for (const draft of workspace.drafts ?? []) {
      drafts.set(draft.issueId, draft)
    }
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
  const detail = (summary: IssueSummary): IssueDetail => {
    const text = descriptions.get(summary.id) ?? ""
    return { ...summary, description: { text, hash: fakeHash(text) }, updates: [] }
  }
  const nextVersion = (): string => {
    versions += 1
    return `sha256:${String(versions).padStart(64, "0")}`
  }
  const tellIssues = (event: IssuesChangedEvent): void => {
    for (const listener of issueListeners) {
      listener(event)
    }
  }
  /** Stores a new state of an issue, as a write to its file would, and returns it. */
  function write(updated: IssueSummary): IssueSummary {
    const written = { ...updated, version: nextVersion(), updatedAt: "2026-11-12T10:00:00Z" }
    issues = issues.map((entry) => (entry.id === written.id ? written : entry))
    tellIssues({ type: "changed", id: written.id, version: written.version })
    return written
  }
  /** Runs a call the way the bridge does: asynchronously, and with the planned failure if there is one. */
  async function answer<T>(name: string, run: () => IpcResult<T>): Promise<IpcResult<T>> {
    calls.push(name)
    const waiting = held.get(name)
    if (waiting !== undefined) {
      held.delete(name)
      await waiting
    }
    const failure = failures.get(name)
    if (failure !== undefined) {
      failures.delete(name)
      return { ok: false, error: failure }
    }
    return run()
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

  /** The issue a call is about, or the failure the core would answer with. */
  function find(id: number): { ok: true; issue: IssueSummary } | { ok: false; result: IpcResult<never> } {
    const reason = broken.get(id)?.message
    if (reason !== undefined) {
      return {
        ok: false,
        result: err("ISSUE_READ_ONLY", `Issue ${id} cannot be changed in napkid. ${reason}`),
      }
    }
    const found = issues.find((entry) => entry.id === id)
    if (found === undefined) {
      return { ok: false, result: err("ISSUE_NOT_FOUND", `Issue ${id} does not exist among the active issues.`) }
    }
    return { ok: true, issue: found }
  }

  function applyChange(request: ApplyChangeRequest): IpcResult<IssueDetail> {
    const found = find(request.id)
    if (!found.ok) {
      return found.result
    }
    const { change } = request
    const conflict = (what: string): IpcResult<never> =>
      err("ISSUE_CONFLICT", `${what} of issue ${request.id} was changed in the meantime. Nothing was saved.`, {
        current: detail(found.issue),
      })
    if (change.type === "set-description") {
      const current = descriptions.get(request.id) ?? ""
      const text = normalize(change.text)
      if (text === current) {
        return ok(detail(found.issue))
      }
      if (change.baseHash !== fakeHash(current)) {
        return conflict("The description")
      }
      descriptions.set(request.id, text)
      drafts.delete(request.id)
      return ok(detail(write(found.issue)))
    }
    const field = FIELD_OF[change.type]
    const before = found.issue[field]
    const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
    const value = change.type === "set-title" ? change.value.trim() : change.value
    if (same(before, value)) {
      return ok(detail(found.issue))
    }
    if (!same(before, change.seen)) {
      return conflict(`The field "${field}"`)
    }
    if (change.type === "set-title" && (value === "" || change.value.length > 200)) {
      return err("VALIDATION_ERROR", "A title is one line of 1 to 200 characters.")
    }
    return ok(detail(write({ ...found.issue, [field]: value })))
  }

  return {
    setPreferenceRequests,
    openRequests,
    createRequests,
    moveRequests,
    applyRequests,
    saveDraftRequests,
    discardDraftRequests,
    linkRequests,
    revealRequests,
    copyPathRequests,
    closeAnswers,
    calls,
    failNextSetPreference: () => {
      failNext = true
    },
    failNext: (call, error) => {
      failures.set(call, error)
    },
    holdNext: (call) => {
      let release: () => void = () => undefined
      held.set(
        call,
        new Promise<void>((resolve) => {
          release = resolve
        }),
      )
      return () => release()
    },
    chooseNext: (choice) => {
      nextFolder = choice
    },
    answerLinksWith: (outcome) => {
      linkOutcome = outcome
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
    emitCloseRequested: () => {
      for (const listener of closeListeners) {
        listener()
      }
    },
    emitOpenRecent: (key) => {
      for (const listener of openRecentListeners) {
        listener({ key })
      }
    },
    changeIssues: (change) => {
      issues = change(issues)
      tellIssues({ type: "changed", id: 1 })
    },
    changeIssue: (id, change) => {
      const found = issues.find((entry) => entry.id === id)
      if (found === undefined) {
        throw new Error(`The fake workspace has no issue ${id}.`)
      }
      if (change.description !== undefined) {
        descriptions.set(id, normalize(change.description))
      }
      write({ ...found, ...change.fields })
    },
    removeIssue: (id) => {
      issues = issues.filter((entry) => entry.id !== id)
      tellIssues({ type: "removed", id })
    },
    breakIssue: (id, message) => {
      const found = issues.find((entry) => entry.id === id)
      if (found === undefined) {
        throw new Error(`The fake workspace has no issue ${id}.`)
      }
      broken.set(id, { message, issue: found })
      issues = issues.filter((entry) => entry.id !== id)
      problems = [...problems, { path: `${String(id).padStart(6, "0")}.md`, code: "frontmatter-invalid", message, id }]
      tellIssues({ type: "removed", id })
      for (const listener of problemListeners) {
        listener()
      }
    },
    repairIssue: (id) => {
      const repaired = broken.get(id)?.issue
      if (repaired === undefined) {
        throw new Error(`Issue ${id} of the fake workspace is not broken.`)
      }
      broken.delete(id)
      issues = [...issues, repaired]
      problems = problems.filter((problem) => problem.id !== id)
      // The same bytes as before, so the same version.
      tellIssues({ type: "added", id, version: repaired.version })
      for (const listener of problemListeners) {
        listener()
      }
    },
    changeProblems: (next) => {
      problems = [...next]
      for (const listener of problemListeners) {
        listener()
      }
    },
    issues: sorted,
    description: (id) => descriptions.get(id) ?? "",
    drafts: () => [...drafts.values()],
    closeGuardArmed: () => closeGuard,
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
        openExternalLink: (request) => {
          linkRequests.push(request.url)
          // Like the main process, the fake opens nothing but https, whatever it is told to answer.
          const opens = request.url.startsWith("https://")
          return answer("openExternalLink", () => ok({ outcome: opens ? linkOutcome : "refused" }))
        },
        setCloseGuard: (request) =>
          answer("setCloseGuard", () => {
            closeGuard = request.armed
            return ok(null)
          }),
        answerCloseRequest: (request) =>
          answer("answerCloseRequest", () => {
            closeAnswers.push(request.proceed)
            return ok(null)
          }),
        onCloseRequested: subscribe(closeListeners),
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
        onOpenRecentRequested: subscribe(openRecentListeners),
      },
      issues: {
        listActive: () => answer("listActive", () => (config === null ? closed() : ok(sorted()))),
        get: (request) =>
          answer("get", () => {
            const found = find(request.id)
            return found.ok ? ok(detail(found.issue)) : found.result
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
            descriptions.set(id, normalize(request.description ?? ""))
            return ok(detail(created))
          })
        },
        applyChange: (request) => {
          applyRequests.push(request)
          return answer("applyChange", () => applyChange(request))
        },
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
        reveal: (request) => {
          revealRequests.push(request.id)
          return answer("reveal", () => {
            const found = find(request.id)
            return found.ok ? ok(null) : found.result
          })
        },
        copyPath: (request) => {
          copyPathRequests.push(request.id)
          return answer("copyPath", () => {
            const found = find(request.id)
            return found.ok ? ok(null) : found.result
          })
        },
        onChanged: subscribe(issueListeners),
      },
      recovery: {
        listDrafts: () =>
          answer("listDrafts", () =>
            config === null ? closed() : ok([...drafts.values()].sort((a, b) => a.issueId - b.issueId)),
          ),
        saveDraft: (request) => {
          saveDraftRequests.push(request)
          return answer("saveDraft", () => {
            drafts.set(request.issueId, { ...request, savedAt: "2026-11-12T10:00:00Z" })
            return ok(null)
          })
        },
        discardDraft: (request) => {
          discardDraftRequests.push(request)
          return answer("discardDraft", () => {
            drafts.delete(request.issueId)
            return ok(null)
          })
        },
      },
    },
  }
}
