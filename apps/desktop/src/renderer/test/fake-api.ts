import {
  type AppCommand,
  type AppInfo,
  type ApplyChangeRequest,
  type Attachment,
  type AttachmentRequest,
  attachmentDirectory,
  type AttachmentsChangedEvent,
  type BulkChangeResult,
  type BulkProgressEvent,
  type ConfigIssue,
  type ConfigRevision,
  type ConfigUsage,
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
  type IssueUpdate,
  inlineImageType,
  type IssuesChangedEvent,
  type LifecycleChangedEvent,
  type MoveIssueRequest,
  type NapkidApi,
  type OpenRecentRequestedEvent,
  type OpenWorkspaceRequest,
  ok,
  type PendingOperation,
  type Preferences,
  type RecentWorkspace,
  type RestoreRevisionRequest,
  type ReturnIssueRequest,
  type PageFailureReport,
  type Revision,
  type RevisionEvent,
  type SaveDraftRequest,
  type SetPreferenceRequest,
  type StoredIssue,
  type StoredIssueDetail,
  type StoredLocation,
  type TagInfo,
  type ThemeChangedEvent,
  type ThemePreference,
  type UpdateConfigRequest,
  type UpdatesOrder,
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
  /** The updates of each issue, by ID, oldest first. */
  readonly updates?: Readonly<Record<number, readonly IssueUpdate[]>>
  /** The names of the files in the attachment folder of each issue. */
  readonly attachments?: Readonly<Record<number, readonly string[]>>
  /** The history of each issue, oldest first. An issue without an entry has one revision: its creation. */
  readonly revisions?: Readonly<Record<number, readonly Revision[]>>
  /** The issues in the archive and in the trash. Their descriptions, updates, and attachments are given like those of active issues. */
  readonly archived?: readonly IssueSummary[]
  readonly trashed?: readonly IssueSummary[]
  /** Files in the archive or in the trash that cannot be read as issues. */
  readonly unusable?: Readonly<Partial<Record<StoredLocation, readonly StoredIssue[]>>>
}

/** An update for tests. */
export function update(id: string, text: string, overrides: Partial<IssueUpdate> = {}): IssueUpdate {
  return { id, at: "2026-11-02T10:00:00Z", editedAt: null, deletedAt: null, text, hash: fakeHash(text), ...overrides }
}

const TOMBSTONE = "*This update was deleted.*"

export interface FakeApiOptions {
  readonly info?: IpcResult<AppInfo>
  readonly theme?: ThemePreference
  /** The width of the side panel as the last run left it. */
  readonly panelWidth?: number
  /** The order of updates that was chosen in Settings. */
  readonly updatesOrder?: UpdatesOrder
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
  /** The names of the files handed to `importFiles`, per call. */
  readonly importRequests: Array<{ id: number; names: string[] }>
  readonly deleteAttachmentRequests: AttachmentRequest[]
  readonly revealAttachmentRequests: AttachmentRequest[]
  readonly restoreRequests: RestoreRevisionRequest[]
  /** Every lifecycle call that changes something, with its request, in order. */
  readonly lifecycleRequests: Array<{ call: string; request: unknown }>
  /** Every call that changes the configuration or a tag, with its request, in order. */
  readonly settingsRequests: Array<{ call: string; request: unknown }>
  /** The addresses handed to `openExternalLink`. */
  readonly linkRequests: string[]
  readonly revealRequests: number[]
  /** The files of Problems that the window asked to have opened or shown, as `open <path>` or `reveal <path>`. */
  readonly problemRequests: string[]
  /** What the system says next when it is asked to open a file: `null` when it takes the file. */
  systemRefusesToOpen(message: string | null): void
  readonly copyPathRequests: number[]
  /** The answers the window gave to close requests. */
  readonly closeAnswers: boolean[]
  /** What the page had written to the log of a failure while it was drawn, in order. */
  readonly pageFailures: PageFailureReport[]
  readonly calls: string[]
  /** Makes the next `setPreference` fail the way a failed write in the main process does. */
  failNextSetPreference(): void
  /** Makes the next call with this name answer with the given error. */
  failNext(call: string, error: IpcError): void
  /** Holds the next call with this name back until the returned function is called. */
  holdNext(call: string): () => void
  /** What the folder dialog returns next; `null` is a cancelled dialog. */
  chooseNext(choice: FolderChoice | null): void
  /** The files the file dialog returns next, by name; none is a cancelled dialog. */
  chooseFilesNext(names: readonly string[]): void
  /** Puts a file into the attachment folder of an issue, or takes one out, the way another program would. */
  changeAttachments(id: number, names: readonly string[]): void
  attachments(id: number): string[]
  updates(id: number): IssueUpdate[]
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
  /** Changes one issue the way another program would: its fields, its description, its updates, or all of them. */
  changeIssue(
    id: number,
    change: { fields?: Partial<IssueSummary>; description?: string; updates?: readonly IssueUpdate[] },
  ): void
  /** Deletes an issue file the way another program would. */
  removeIssue(id: number): void
  /** Turns an issue file into one the app cannot manage, the way a bad edit in another program would. */
  breakIssue(id: number, message: string): void
  /** Puts a broken issue file back exactly as it was. */
  repairIssue(id: number): void
  changeProblems(problems: readonly WorkspaceProblem[]): void
  /** Changes config.yaml the way another program would, into something valid, and tells the window. */
  changeConfigOutside(change: (config: WorkspaceConfig) => void): void
  /** Makes config.yaml something napkid cannot use, the way a bad edit in another program would; none puts it right. */
  breakConfig(issues: readonly ConfigIssue[]): void
  /** The configuration in effect. */
  config(): WorkspaceConfig
  /** Says how far a change that rewrites issues has come, as the main process does while it writes. */
  emitProgress(event: BulkProgressEvent): void
  /**
   * Leaves a change recorded and waiting for a file, the way a busy file does, and tells the window.
   * `finish` runs when a try gets through; `null` takes the waiting change away.
   */
  makeWait(pending: PendingOperation | null, finish?: () => void): void
  /** Makes the next tries fail with this reason, as while the file is still in the way; `null` lets them through. */
  keepBlocked(reason: string | null): void
  /** The issues the next automatic archiving finds due. */
  makeDue(ids: readonly number[]): void
  /** The IDs in the archive and in the trash. */
  stored(location: StoredLocation): number[]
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
  let preferences: Preferences = {
    theme: options.theme ?? "system",
    panelWidth: options.panelWidth ?? null,
    updatesOrder: options.updatesOrder ?? "oldest-first",
  }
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
  const problemRequests: string[] = []
  let openRefusal: string | null = null
  const copyPathRequests: number[] = []
  const closeAnswers: boolean[] = []
  const pageFailures: PageFailureReport[] = []
  const importRequests: Array<{ id: number; names: string[] }> = []
  const deleteAttachmentRequests: AttachmentRequest[] = []
  const revealAttachmentRequests: AttachmentRequest[] = []
  const restoreRequests: RestoreRevisionRequest[] = []
  const attachmentListeners = new Set<(event: AttachmentsChangedEvent) => void>()
  const lifecycleListeners = new Set<(event: LifecycleChangedEvent) => void>()
  const lifecycleRequests: Array<{ call: string; request: unknown }> = []
  const settingsRequests: Array<{ call: string; request: unknown }> = []
  const progressListeners = new Set<(event: BulkProgressEvent) => void>()
  const calls: string[] = []

  let recent: RecentWorkspace[] = [...(options.recent ?? [])]
  let nextFolder: FolderChoice | null = null
  let linkOutcome: ExternalLinkResult["outcome"] = "opened"
  let closeGuard = false
  let config: WorkspaceConfig | null = null
  let workspaceId = ""
  let configVersions = 0
  let configVersion = HASH
  let configIssues: readonly ConfigIssue[] = []
  let pending: PendingOperation | null = null
  let finishPending: () => void = () => undefined
  let stillBlocked: string | null = null
  /** The versions of the configuration, oldest first. */
  let configHistory: ConfigRevision[] = []
  let issues: IssueSummary[] = []
  let problems: WorkspaceProblem[] = []
  let versions = 0
  const descriptions = new Map<number, string>()
  const drafts = new Map<string, EmergencyDraft>()
  const updates = new Map<number, IssueUpdate[]>()
  /** What a deleted update said, for a restore: in the real app the history holds it. */
  const beforeDeletion = new Map<string, string>()
  const attachmentNames = new Map<number, string[]>()
  const revisions = new Map<number, Revision[]>()
  let chosenFiles: string[] = []
  let updateCount = 0
  const draftKey = (region: { issueId: number; type: string; updateId?: string | null }): string =>
    `${region.issueId}:${region.type}:${region.updateId ?? ""}`
  /** Issues whose file has become a Problem: the reason, and the issue as it was. */
  const broken = new Map<number, { message: string; issue: IssueSummary }>()
  const NOW = "2026-11-12T10:00:00Z"
  const stored: Record<StoredLocation, Map<number, IssueSummary>> = { archive: new Map(), trash: new Map() }
  let unusable: Partial<Record<StoredLocation, readonly StoredIssue[]>> = {}
  /** The lifecycle times of each issue that has any (spec 6.2). */
  const times = new Map<number, Pick<IssueDetail, "archivedAt" | "unarchivedAt" | "trashedAt" | "restoredAt">>()
  const NO_TIMES = { archivedAt: null, unarchivedAt: null, trashedAt: null, restoredAt: null }
  let due: number[] = []

  /** Makes what is in `config` a version of the configuration, as every change to the file does. */
  function recordConfig(source: "application" | "external", timestamp: string): void {
    if (config === null) {
      return
    }
    configVersions += 1
    configVersion = `sha256:${String(configVersions).padStart(64, "c")}`
    configHistory = [
      ...configHistory.map((entry) => ({ ...entry, current: false })),
      {
        revision: configHistory.length + 1,
        timestamp,
        source,
        damaged: false,
        current: true,
        text: `workspace:\n  name: ${JSON.stringify(config.workspace.name)}\n`,
        config: structuredClone(config),
      },
    ]
  }

  function openFake(workspace: FakeWorkspace, name: string): void {
    const base = defaultWorkspaceConfig(workspace.name ?? name)
    config = workspace.config?.(base) ?? base
    workspaceId = `id-${config.workspace.name}`
    configIssues = []
    pending = null
    stillBlocked = null
    configHistory = []
    recordConfig("application", "2026-11-01T00:00:00Z")
    issues = [...(workspace.issues ?? [])]
    problems = [...(workspace.problems ?? [])]
    descriptions.clear()
    drafts.clear()
    broken.clear()
    updates.clear()
    attachmentNames.clear()
    revisions.clear()
    times.clear()
    due = []
    unusable = workspace.unusable ?? {}
    stored.archive = new Map((workspace.archived ?? []).map((entry) => [entry.id, entry]))
    stored.trash = new Map((workspace.trashed ?? []).map((entry) => [entry.id, entry]))
    for (const id of stored.archive.keys()) {
      times.set(id, { ...NO_TIMES, archivedAt: "2026-11-10T08:00:00Z" })
    }
    for (const id of stored.trash.keys()) {
      times.set(id, { ...NO_TIMES, trashedAt: "2026-11-11T08:00:00Z" })
    }
    for (const [id, text] of Object.entries(workspace.descriptions ?? {})) {
      descriptions.set(Number(id), normalize(text))
    }
    for (const draft of workspace.drafts ?? []) {
      drafts.set(draftKey(draft), draft)
    }
    for (const [id, list] of Object.entries(workspace.updates ?? {})) {
      updates.set(Number(id), [...list])
    }
    for (const [id, names] of Object.entries(workspace.attachments ?? {})) {
      attachmentNames.set(Number(id), [...names])
    }
    for (const [id, list] of Object.entries(workspace.revisions ?? {})) {
      revisions.set(Number(id), [...list])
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
    workspace:
      config === null ? null : { id: workspaceId, config, configVersion, configIssues: [...configIssues], pending },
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
    return {
      ...summary,
      description: { text, hash: fakeHash(text) },
      updates: [...(updates.get(summary.id) ?? [])],
      ...(times.get(summary.id) ?? NO_TIMES),
    }
  }
  /** The files of an issue as the list call describes them. */
  const listed = (id: number): Attachment[] => {
    const texts = [descriptions.get(id) ?? "", ...(updates.get(id) ?? []).map((entry) => entry.text)]
    return [...(attachmentNames.get(id) ?? [])].sort().map((name) => {
      const path = `${attachmentDirectory(id)}/${name}`
      const image = inlineImageType(name) !== null
      return {
        name,
        size: name.length,
        image,
        referenced: texts.some((text) => text.includes(`(${path})`)),
        reference: image ? `![${name.slice(0, name.lastIndexOf("."))}](${path})` : `[${name}](${path})`,
      }
    })
  }
  const tellAttachments = (id: number): void => {
    for (const listener of attachmentListeners) {
      listener({ id })
    }
  }
  /** Adds files to an issue under names that are not taken, and tells the window. */
  function attach(id: number, names: readonly string[]): Attachment[] {
    const current = attachmentNames.get(id) ?? []
    const added: string[] = []
    for (const wanted of names) {
      // Pasted image data is named by the time, as the main process does.
      let name = wanted === "image.png" ? "pasted-20261112-100000.png" : wanted
      const dot = name.lastIndexOf(".")
      for (let suffix = 2; current.includes(name) || added.includes(name); suffix += 1) {
        name = dot <= 0 ? `${wanted}-${suffix}` : `${wanted.slice(0, dot)}-${suffix}${wanted.slice(dot)}`
      }
      added.push(name)
    }
    attachmentNames.set(id, [...current, ...added])
    tellAttachments(id)
    return listed(id).filter((attachment) => added.includes(attachment.name))
  }
  /** The history of an issue; the first look gives it the revision of its creation. */
  const historyOf = (id: number): Revision[] => {
    const known = revisions.get(id)
    if (known !== undefined) {
      return known
    }
    const first: Revision[] = [snapshotOf(id, 1, [{ type: "issue_created" }], "2026-11-01T00:00:00Z")]
    revisions.set(id, first)
    return first
  }
  function snapshotOf(id: number, revision: number, events: RevisionEvent[], timestamp: string): Revision {
    const summary = issues.find((entry) => entry.id === id) ?? issue(id)
    const text = descriptions.get(id) ?? ""
    return {
      revision,
      timestamp,
      source: "application",
      events,
      damaged: false,
      markdown: `---\nid: ${id}\ntitle: ${summary.title}\nstatus: ${summary.status}\n---\n\n${text}\n`,
      issue: {
        title: summary.title,
        status: summary.status,
        priority: summary.priority,
        dueDate: summary.dueDate,
        tags: [...summary.tags],
        description: text,
        updates: [...(updates.get(id) ?? [])],
      },
    }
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
  /** Stores a new state of an issue, as a write to its file would, with its revision, and returns it. */
  function write(updated: IssueSummary, events: RevisionEvent[] = [{ type: "external_change" }]): IssueSummary {
    const written = { ...updated, version: nextVersion(), updatedAt: "2026-11-12T10:00:00Z" }
    const history = historyOf(written.id)
    issues = issues.map((entry) => (entry.id === written.id ? written : entry))
    history.push(snapshotOf(written.id, history.length + 1, events, "2026-11-12T10:00:00Z"))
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
      drafts.delete(draftKey({ issueId: request.id, type: "description" }))
      return ok(detail(write(found.issue, [{ type: "description_changed" }])))
    }
    if (change.type === "add-update") {
      const text = normalize(change.text)
      if (text === "") {
        return err("VALIDATION_ERROR", "An update needs some text.")
      }
      updateCount += 1
      const added = update(`u-${updateCount}`, text, { at: "2026-11-12T10:00:00Z" })
      updates.set(request.id, [...(updates.get(request.id) ?? []), added])
      drafts.delete(draftKey({ issueId: request.id, type: "update", updateId: null }))
      return ok(detail(write(found.issue, [{ type: "update_added", updateId: added.id }])))
    }
    if (!("seen" in change)) {
      const list = updates.get(request.id) ?? []
      const current = list.find((entry) => entry.id === change.updateId)
      if (current === undefined || current.hash !== change.seenHash) {
        return conflict("An update")
      }
      const replace = (next: IssueUpdate, type: "update_edited" | "update_deleted" | "update_restored") => {
        updates.set(
          request.id,
          list.map((entry) => (entry.id === next.id ? next : entry)),
        )
        drafts.delete(draftKey({ issueId: request.id, type: "update", updateId: next.id }))
        return ok(detail(write(found.issue, [{ type, updateId: next.id }])))
      }
      if (change.type === "edit-update") {
        const text = normalize(change.text)
        if (current.deletedAt !== null) {
          return err("VALIDATION_ERROR", "A deleted update cannot be edited. Restore it first.")
        }
        if (text === "") {
          return err("VALIDATION_ERROR", "An update needs some text. To remove it, delete it.")
        }
        return text === current.text
          ? ok(detail(found.issue))
          : replace({ ...current, text, hash: fakeHash(text), editedAt: "2026-11-12T10:00:00Z" }, "update_edited")
      }
      if (change.type === "delete-update") {
        if (current.deletedAt !== null) {
          return ok(detail(found.issue))
        }
        beforeDeletion.set(`${request.id}:${current.id}`, current.text)
        return replace(
          { ...current, text: TOMBSTONE, hash: fakeHash(TOMBSTONE), deletedAt: "2026-11-12T10:00:00Z" },
          "update_deleted",
        )
      }
      const text = beforeDeletion.get(`${request.id}:${current.id}`)
      if (current.deletedAt === null) {
        return ok(detail(found.issue))
      }
      if (text === undefined) {
        return err(
          "VALIDATION_ERROR",
          "The text of this update is not in the history of the issue, so it cannot be restored.",
        )
      }
      return replace({ ...current, text, hash: fakeHash(text), deletedAt: null }, "update_restored")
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
    const wireField = {
      title: "title",
      status: "status",
      priority: "priority",
      dueDate: "due_date",
      tags: "tags",
    } as const
    return ok(
      detail(
        write({ ...found.issue, [field]: value }, [
          { type: "field_changed", field: wireField[field], from: before, to: value },
        ]),
      ),
    )
  }

  const tellLifecycle = (location: StoredLocation): void => {
    for (const listener of lifecycleListeners) {
      listener({ location })
    }
  }
  const rows = (location: StoredLocation): StoredIssue[] =>
    [
      ...[...stored[location].values()].map((entry) => ({
        id: entry.id,
        name: `${String(entry.id).padStart(6, "0")}.md`,
        title: entry.title,
        status: entry.status,
        archivedAt: times.get(entry.id)?.archivedAt ?? null,
        trashedAt: times.get(entry.id)?.trashedAt ?? null,
        problem: null,
      })),
      ...(unusable[location] ?? []),
    ].sort((a, b) => a.id - b.id)

  /** Takes an issue off the board, or from the archive into the trash, as the core does. */
  function sendAway(id: number, from: "board" | "archive", to: StoredLocation): IpcResult<null> {
    let moved: IssueSummary
    if (from === "board") {
      const found = find(id)
      if (!found.ok) {
        return found.result
      }
      moved = found.issue
      issues = issues.filter((entry) => entry.id !== id)
    } else {
      const found = stored.archive.get(id)
      if (found === undefined) {
        return err("ISSUE_NOT_FOUND", `Issue ${id} is not in the archive.`)
      }
      moved = found
      stored.archive.delete(id)
    }
    stored[to].set(id, { ...moved, version: nextVersion(), updatedAt: NOW })
    times.set(id, { ...(times.get(id) ?? NO_TIMES), [to === "archive" ? "archivedAt" : "trashedAt"]: NOW })
    historyOf(id).push(
      snapshotOf(id, historyOf(id).length + 1, [{ type: to === "archive" ? "archived" : "trashed" }], NOW),
    )
    if (from === "board") {
      tellIssues({ type: "removed", id })
    } else {
      tellLifecycle("archive")
    }
    tellLifecycle(to)
    return ok(null)
  }

  /** Brings an issue back to the board, with the checks of spec 8.10. */
  function bringBack(request: ReturnIssueRequest, from: StoredLocation): IpcResult<IssueDetail> {
    const found = stored[from].get(request.id)
    if (found === undefined || config === null) {
      return err("ISSUE_NOT_FOUND", `Issue ${request.id} is not in the ${from}.`)
    }
    const hasStatus = (status: string): boolean =>
      config?.statuses.options.some((option) => option.id === status) === true
    const hasPriority = (priority: string | null): boolean =>
      priority === null || config?.priorities.options.some((option) => option.id === priority) === true
    const status = hasStatus(found.status) ? found.status : request.status
    if (status === undefined || !hasStatus(status)) {
      return err(
        "VALIDATION_ERROR",
        `The status "${status ?? found.status}" of issue ${request.id} is not a status of this workspace. Choose one to bring the issue back with.`,
        { field: "status", value: status ?? found.status },
      )
    }
    const priority = hasPriority(found.priority) ? found.priority : request.priority
    if (priority === undefined || !hasPriority(priority)) {
      return err(
        "VALIDATION_ERROR",
        `The priority "${priority ?? found.priority}" of issue ${request.id} is not a priority of this workspace. Choose one, or none.`,
        { field: "priority", value: priority ?? found.priority },
      )
    }
    stored[from].delete(request.id)
    const back = { ...found, status, priority, version: nextVersion(), updatedAt: NOW }
    issues = [...issues, back]
    times.set(request.id, {
      ...(times.get(request.id) ?? NO_TIMES),
      archivedAt: null,
      trashedAt: null,
      [from === "archive" ? "unarchivedAt" : "restoredAt"]: NOW,
    })
    historyOf(request.id).push(
      snapshotOf(
        request.id,
        historyOf(request.id).length + 1,
        [{ type: from === "archive" ? "unarchived" : "restored_from_trash" }],
        NOW,
      ),
    )
    tellIssues({ type: "added", id: request.id, version: back.version })
    tellLifecycle(from)
    return ok(detail(back))
  }

  function forgetTrashed(id: number): void {
    stored.trash.delete(id)
    times.delete(id)
    descriptions.delete(id)
    updates.delete(id)
    attachmentNames.delete(id)
    revisions.delete(id)
    for (const [key, draft] of drafts) {
      if (draft.issueId === id) {
        drafts.delete(key)
      }
    }
  }

  const tellProgress = (event: BulkProgressEvent): void => {
    for (const listener of progressListeners) {
      listener(event)
    }
  }
  /** Writes issues the way a bulk change does: active ones with a revision, archived ones in place. */
  function rewrite(
    unsaved: readonly number[],
    change: (issue: IssueSummary) => { issue: IssueSummary; events: RevisionEvent[] } | null,
  ): IpcResult<BulkChangeResult> {
    const active = issues.flatMap((entry) => {
      const changed = change(entry)
      return changed === null ? [] : [changed]
    })
    const archived = [...stored.archive.values()].flatMap((entry) => {
      const changed = change(entry)
      return changed === null ? [] : [changed]
    })
    const open = [...active, ...archived].map((entry) => entry.issue.id).filter((id) => unsaved.includes(id))
    if (open.length > 0) {
      return err(
        "VALIDATION_ERROR",
        `This change rewrites issues that have unsaved text: ${open.map((id) => `#${id}`).join(", ")}. Save or discard it first. Nothing was changed.`,
        { reason: "unsaved", issues: open },
      )
    }
    const total = active.length + archived.length
    active.forEach((entry, index) => {
      write(entry.issue, entry.events)
      const history = historyOf(entry.issue.id)
      const last = history.at(-1)
      if (last !== undefined) {
        history[history.length - 1] = { ...last, source: "migration" }
      }
      tellProgress({ done: index + 1, total })
    })
    for (const entry of archived) {
      stored.archive.set(entry.issue.id, entry.issue)
    }
    if (archived.length > 0) {
      tellProgress({ done: total, total })
      tellLifecycle("archive")
    }
    return ok({ rewritten: total })
  }
  const carried = (): IssueSummary[] => [...issues, ...stored.archive.values()]
  function configUsage(): ConfigUsage {
    const usage: ConfigUsage = { statuses: {}, priorities: {} }
    const add = (kind: "statuses" | "priorities", id: string | null, place: "active" | "archived"): void => {
      if (id !== null) {
        const before = usage[kind][id] ?? { active: 0, archived: 0 }
        usage[kind][id] = { ...before, [place]: before[place] + 1 }
      }
    }
    for (const entry of issues) {
      add("statuses", entry.status, "active")
      add("priorities", entry.priority, "active")
    }
    for (const entry of stored.archive.values()) {
      add("statuses", entry.status, "archived")
      add("priorities", entry.priority, "archived")
    }
    return usage
  }
  /** Puts another configuration into effect, with the issues that it concerns, as the core does (spec 7.7). */
  function applyConfig(
    next: WorkspaceConfig,
    request: Pick<UpdateConfigRequest, "seen" | "statusReplacements" | "priorityReplacements" | "unsaved">,
  ): IpcResult<BulkChangeResult> {
    const current = config
    if (current === null) {
      return closed()
    }
    if (configIssues.length > 0) {
      return err("CONFIG_INVALID", "config.yaml was changed by another program and is not valid.", [...configIssues])
    }
    if (request.seen !== configVersion) {
      return err("CONFIG_CONFLICT", "The configuration was changed in the meantime. Nothing was saved.")
    }
    if (JSON.stringify(next) === JSON.stringify(current)) {
      return ok({ rewritten: 0 })
    }
    const statuses = new Map(next.statuses.options.map((option) => [option.id, option]))
    const priorities = new Set(next.priorities.options.map((option) => option.id))
    const usage = configUsage()
    const needed = {
      statuses: Object.keys(usage.statuses).filter(
        (id) => !statuses.has(id) && !statuses.has(request.statusReplacements[id] ?? ""),
      ),
      priorities: Object.keys(usage.priorities).filter((id) => {
        const by = request.priorityReplacements[id]
        return !priorities.has(id) && by !== null && !priorities.has(by ?? "")
      }),
    }
    if (needed.statuses.length + needed.priorities.length > 0) {
      return err("VALIDATION_ERROR", "Issues carry a status or a priority that this change deletes.", {
        reason: "replacement-needed",
        ...needed,
      })
    }
    const before = new Map(current.statuses.options.map((option) => [option.id, option]))
    const result = rewrite(request.unsaved, (entry) => {
      const status = statuses.has(entry.status)
        ? entry.status
        : (request.statusReplacements[entry.status] ?? entry.status)
      const priority =
        entry.priority === null || priorities.has(entry.priority)
          ? entry.priority
          : (request.priorityReplacements[entry.priority] ?? null)
      const category = statuses.get(status)?.category
      const recategorized = status === entry.status && before.get(status)?.category !== category
      const completedAt =
        status !== entry.status || recategorized
          ? category === "completed"
            ? (entry.completedAt ?? NOW)
            : null
          : entry.completedAt
      if (status === entry.status && priority === entry.priority && completedAt === entry.completedAt) {
        return null
      }
      const events: RevisionEvent[] = []
      if (status !== entry.status) {
        events.push({ type: "field_changed", field: "status", from: entry.status, to: status })
      } else if (completedAt !== entry.completedAt) {
        events.push({ type: "field_changed", field: "completed_at", from: entry.completedAt, to: completedAt })
      }
      if (priority !== entry.priority) {
        events.push({ type: "field_changed", field: "priority", from: entry.priority, to: priority })
      }
      return { issue: { ...entry, status, priority, completedAt }, events }
    })
    if (!result.ok) {
      return result
    }
    config = next
    recordConfig("application", NOW)
    stateChanged()
    return result
  }
  function replaceTags(from: readonly string[], to: string, unsaved: readonly number[]): IpcResult<BulkChangeResult> {
    if (config === null) {
      return closed()
    }
    return rewrite(unsaved, (entry) => {
      if (!entry.tags.some((tag) => from.includes(tag))) {
        return null
      }
      const tags = [...new Set(entry.tags.map((tag) => (from.includes(tag) ? to : tag)))]
      return {
        issue: { ...entry, tags },
        events: [{ type: "field_changed", field: "tags", from: entry.tags, to: tags }],
      }
    })
  }
  function knownTags(): TagInfo[] {
    const tags = new Map<string, TagInfo>()
    const add = (names: readonly string[], place: "active" | "archived"): void => {
      for (const tag of names) {
        const before = tags.get(tag) ?? { tag, active: 0, archived: 0 }
        tags.set(tag, { ...before, [place]: before[place] + 1 })
      }
    }
    for (const entry of issues) {
      add(entry.tags, "active")
    }
    for (const entry of stored.archive.values()) {
      add(entry.tags, "archived")
    }
    return [...tags.values()].sort((a, b) => {
      const [first, second] = [a.tag.toLowerCase(), b.tag.toLowerCase()]
      return first < second ? -1 : first > second ? 1 : a.tag < b.tag ? -1 : 1
    })
  }

  function restoreRevision(request: RestoreRevisionRequest): IpcResult<IssueDetail> {
    const found = find(request.id)
    if (!found.ok) {
      return found.result
    }
    if (found.issue.version !== request.seenVersion) {
      return err("ISSUE_CONFLICT", `The issue of issue ${request.id} was changed in the meantime. Nothing was saved.`, {
        current: detail(found.issue),
      })
    }
    const revision = historyOf(request.id).find((entry) => entry.revision === request.revision)
    if (revision === undefined || revision.damaged || revision.issue === null) {
      return err("VALIDATION_ERROR", `Revision ${request.revision} is damaged or missing. It is not restored.`)
    }
    const then = revision.issue
    const status = request.status ?? then.status
    if (config?.statuses.options.some((option) => option.id === status) !== true) {
      return err(
        "VALIDATION_ERROR",
        `The status "${status}" of that revision is not a status of this workspace. Choose one to restore with.`,
        { field: "status", value: status },
      )
    }
    const priority = request.priority !== undefined ? request.priority : then.priority
    if (priority !== null && config.priorities.options.some((option) => option.id === priority) !== true) {
      return err(
        "VALIDATION_ERROR",
        `The priority "${priority}" of that revision is not a priority of this workspace. Choose one, or none.`,
        { field: "priority", value: priority },
      )
    }
    descriptions.set(request.id, then.description)
    updates.set(request.id, [...then.updates])
    const restored = {
      ...found.issue,
      title: then.title,
      status,
      priority,
      dueDate: then.dueDate,
      tags: [...then.tags],
    }
    return ok(detail(write(restored, [{ type: "revision_restored", revision: request.revision }])))
  }

  return {
    setPreferenceRequests,
    openRequests,
    createRequests,
    moveRequests,
    applyRequests,
    saveDraftRequests,
    discardDraftRequests,
    importRequests,
    deleteAttachmentRequests,
    revealAttachmentRequests,
    restoreRequests,
    lifecycleRequests,
    settingsRequests,
    linkRequests,
    revealRequests,
    problemRequests,
    systemRefusesToOpen(message) {
      openRefusal = message
    },
    copyPathRequests,
    closeAnswers,
    pageFailures,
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
    chooseFilesNext: (names) => {
      chosenFiles = [...names]
    },
    changeAttachments: (id, names) => {
      attachmentNames.set(id, [...names])
    },
    attachments: (id) => [...(attachmentNames.get(id) ?? [])].sort(),
    updates: (id) => [...(updates.get(id) ?? [])],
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
      if (change.updates !== undefined) {
        updates.set(id, [...change.updates])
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
    makeDue: (ids) => {
      due = [...ids]
    },
    stored: (location) => [...stored[location].keys()].sort((a, b) => a - b),
    issues: sorted,
    description: (id) => descriptions.get(id) ?? "",
    drafts: () => [...drafts.values()],
    changeConfigOutside: (change) => {
      if (config !== null) {
        const next = structuredClone(config)
        change(next)
        config = next
        configIssues = []
        recordConfig("external", NOW)
        stateChanged()
      }
    },
    breakConfig: (found) => {
      configIssues = [...found]
      problems = problems.filter((problem) => problem.code !== "config-invalid")
      const [first] = found
      if (first !== undefined) {
        problems = [
          ...problems,
          {
            path: ".napkid/config.yaml",
            code: "config-invalid",
            message: `Another program changed the configuration into something napkid cannot use. ${first.message}`,
          },
        ]
      }
      for (const listener of problemListeners) {
        listener()
      }
      stateChanged()
    },
    config: () => {
      if (config === null) {
        throw new Error("No workspace is open.")
      }
      return config
    },
    emitProgress: tellProgress,
    makeWait: (next, finish = () => undefined) => {
      pending = next
      finishPending = finish
      stateChanged()
    },
    keepBlocked: (reason) => {
      stillBlocked = reason
    },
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
          if (request.key === "theme") {
            emitThemeChanged(request.value)
          } else if (request.key === "panelWidth") {
            preferences = { ...preferences, panelWidth: request.value }
          } else {
            preferences = { ...preferences, updatesOrder: request.value }
          }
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
        reportPageFailure: (request) =>
          answer("reportPageFailure", () => {
            pageFailures.push(request)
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
        retryPending: () =>
          answer("retryPending", () => {
            if (config === null) {
              return closed()
            }
            if (pending !== null && stillBlocked !== null) {
              return err("OPERATION_PENDING", `Still blocked: ${stillBlocked}.`)
            }
            if (pending !== null) {
              pending = null
              finishPending()
              stateChanged()
            }
            return ok(null)
          }),
        getProblems: () => answer("getProblems", () => (config === null ? closed() : ok(problems))),
        openProblem: (request) =>
          answer("openProblem", () => {
            if (!problems.some((problem) => problem.path === request.path)) {
              return err("INVALID_PATH", "That file is not among the problems of this workspace any more.")
            }
            problemRequests.push(`open ${request.path}`)
            return ok(openRefusal === null ? { opened: true, message: "" } : { opened: false, message: openRefusal })
          }),
        revealProblem: (request) =>
          answer("revealProblem", () => {
            if (!problems.some((problem) => problem.path === request.path)) {
              return err("INVALID_PATH", "That file is not among the problems of this workspace any more.")
            }
            problemRequests.push(`reveal ${request.path}`)
            return ok(null)
          }),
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
        getConfigUsage: () => answer("getConfigUsage", () => (config === null ? closed() : ok(configUsage()))),
        updateConfig: (request) => {
          settingsRequests.push({ call: "updateConfig", request })
          return answer("updateConfig", () => applyConfig(request.config, request))
        },
        onBulkProgress: subscribe(progressListeners),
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
      attachments: {
        list: (request) =>
          answer("listAttachments", () => {
            const found = find(request.id)
            return found.ok ? ok(listed(request.id)) : found.result
          }),
        choose: (request) =>
          answer("chooseAttachments", () => {
            const names = chosenFiles
            chosenFiles = []
            return ok(names.length === 0 ? [] : attach(request.id, names))
          }),
        importFiles: (id, files) => {
          importRequests.push({ id, names: files.map((file) => file.name) })
          return answer("importFiles", () =>
            ok(
              attach(
                id,
                files.map((file) => file.name),
              ),
            ),
          )
        },
        delete: (request) => {
          deleteAttachmentRequests.push(request)
          return answer("deleteAttachment", () => {
            const names = attachmentNames.get(request.id) ?? []
            if (!names.includes(request.name)) {
              return err("VALIDATION_ERROR", `Issue ${request.id} has no attachment "${request.name}".`)
            }
            attachmentNames.set(
              request.id,
              names.filter((name) => name !== request.name),
            )
            tellAttachments(request.id)
            return ok(null)
          })
        },
        reveal: (request) => {
          revealAttachmentRequests.push(request)
          return answer("revealAttachment", () => ok(null))
        },
        onChanged: subscribe(attachmentListeners),
      },
      history: {
        listRevisions: (request) =>
          answer("listRevisions", () => {
            const found = find(request.id)
            return found.ok
              ? ok(historyOf(request.id).map(({ markdown: _markdown, issue: _issue, ...info }) => info))
              : found.result
          }),
        getRevision: (request) =>
          answer("getRevision", () => {
            const revision = historyOf(request.id).find((entry) => entry.revision === request.revision)
            return revision === undefined
              ? err("VALIDATION_ERROR", `Issue ${request.id} has no revision ${request.revision}.`)
              : ok(revision)
          }),
        restoreRevision: (request) => {
          restoreRequests.push(request)
          return answer("restoreRevision", () => restoreRevision(request))
        },
      },
      lifecycle: {
        archive: (request) => {
          lifecycleRequests.push({ call: "archive", request })
          return answer("archive", () => sendAway(request.id, "board", "archive"))
        },
        unarchive: (request) => {
          lifecycleRequests.push({ call: "unarchive", request })
          return answer("unarchive", () => bringBack(request, "archive"))
        },
        trash: (request) => {
          lifecycleRequests.push({ call: "trash", request })
          return answer("trash", () => sendAway(request.id, request.from, "trash"))
        },
        restoreFromTrash: (request) => {
          lifecycleRequests.push({ call: "restoreFromTrash", request })
          return answer("restoreFromTrash", () => bringBack(request, "trash"))
        },
        deletePermanently: (request) => {
          lifecycleRequests.push({ call: "deletePermanently", request })
          return answer("deletePermanently", () => {
            const listed = rows("trash").some((row) => row.id === request.id)
            if (!listed) {
              return err("ISSUE_NOT_FOUND", `Issue ${request.id} is not in the trash.`)
            }
            forgetTrashed(request.id)
            unusable = { ...unusable, trash: (unusable.trash ?? []).filter((row) => row.id !== request.id) }
            tellLifecycle("trash")
            return ok(null)
          })
        },
        emptyTrash: () => {
          lifecycleRequests.push({ call: "emptyTrash", request: undefined })
          return answer("emptyTrash", () => {
            const ids = [...stored.trash.keys()]
            for (const id of ids) {
              forgetTrashed(id)
            }
            if (ids.length > 0) {
              tellLifecycle("trash")
            }
            return ok({ deleted: ids.length })
          })
        },
        listArchived: () => answer("listArchived", () => (config === null ? closed() : ok(rows("archive")))),
        listTrashed: () => answer("listTrashed", () => (config === null ? closed() : ok(rows("trash")))),
        get: (request) =>
          answer("getStored", (): IpcResult<StoredIssueDetail> => {
            const found = stored[request.location].get(request.id)
            if (found === undefined) {
              return err("ISSUE_NOT_FOUND", `Issue ${request.id} is not in the ${request.location}.`)
            }
            return ok({
              location: request.location,
              issue: detail(found),
              attachments: [...(attachmentNames.get(request.id) ?? [])].sort(),
              revisions: historyOf(request.id).length,
            })
          }),
        getTrashUsage: () =>
          answer("getTrashUsage", () => {
            const ids = [...stored.trash.keys()]
            const attachmentBytes = ids.reduce((total, id) => total + (attachmentNames.get(id) ?? []).length * 2048, 0)
            const markdownBytes = ids.length * 512
            const historyBytes = ids.length * 4096
            return ok({
              count: ids.length,
              markdownBytes,
              historyBytes,
              attachmentBytes,
              totalBytes: markdownBytes + historyBytes + attachmentBytes,
            })
          }),
        archiveCompleted: (request) => {
          lifecycleRequests.push({ call: "archiveCompleted", request })
          return answer("archiveCompleted", () => {
            if (config === null) {
              return closed()
            }
            const archived = due.filter(
              (id) => !request.unsaved.includes(id) && issues.some((entry) => entry.id === id),
            )
            due = due.filter((id) => !archived.includes(id))
            for (const id of archived) {
              sendAway(id, "board", "archive")
            }
            return ok({ archived })
          })
        },
        onChanged: subscribe(lifecycleListeners),
      },
      configHistory: {
        list: () =>
          answer("listConfigRevisions", () =>
            config === null
              ? closed()
              : ok(configHistory.map(({ text: _text, config: _config, ...revision }) => revision)),
          ),
        get: (request) =>
          answer("getConfigRevision", (): IpcResult<ConfigRevision> => {
            const found = configHistory.find((entry) => entry.revision === request.revision)
            return found === undefined
              ? err("VALIDATION_ERROR", `The configuration has no version ${request.revision}.`)
              : ok(found)
          }),
        restore: (request) => {
          settingsRequests.push({ call: "restoreConfig", request })
          return answer("restoreConfig", (): IpcResult<BulkChangeResult> => {
            const found = configHistory.find((entry) => entry.revision === request.revision)
            if (found === undefined || found.config === null) {
              return err("VALIDATION_ERROR", `The configuration has no version ${request.revision}.`)
            }
            const ids = new Set(found.config.statuses.options.map((option) => option.id))
            const lacking = [...new Set(carried().map((entry) => entry.status))].filter((id) => !ids.has(id))
            if (lacking.length > 0) {
              return err(
                "VALIDATION_ERROR",
                `Version ${request.revision} cannot be restored: issues carry the status "${lacking.join('", "')}", which it does not have. Nothing was changed.`,
                { reason: "incompatible", statuses: lacking, priorities: [] },
              )
            }
            return applyConfig(structuredClone(found.config), {
              ...request,
              statusReplacements: {},
              priorityReplacements: {},
            })
          })
        },
      },
      tags: {
        list: () => answer("listTags", () => (config === null ? closed() : ok(knownTags()))),
        rename: (request) => {
          settingsRequests.push({ call: "renameTag", request })
          return answer("renameTag", (): IpcResult<BulkChangeResult> => {
            if (knownTags().some((tag) => tag.tag === request.to.trim())) {
              return err(
                "VALIDATION_ERROR",
                `The tag "${request.to.trim()}" is in use already. To put the two together, merge them.`,
              )
            }
            return replaceTags([request.from], request.to.trim(), request.unsaved)
          })
        },
        merge: (request) => {
          settingsRequests.push({ call: "mergeTags", request })
          return answer("mergeTags", () => replaceTags(request.from, request.into.trim(), request.unsaved))
        },
      },
      recovery: {
        listDrafts: () =>
          answer("listDrafts", () =>
            config === null ? closed() : ok([...drafts.values()].sort((a, b) => a.issueId - b.issueId)),
          ),
        saveDraft: (request) => {
          saveDraftRequests.push(request)
          return answer("saveDraft", () => {
            drafts.set(draftKey(request), { ...request, savedAt: "2026-11-12T10:00:00Z" })
            return ok(null)
          })
        },
        discardDraft: (request) => {
          discardDraftRequests.push(request)
          return answer("discardDraft", () => {
            drafts.delete(draftKey(request))
            return ok(null)
          })
        },
      },
    },
  }
}
