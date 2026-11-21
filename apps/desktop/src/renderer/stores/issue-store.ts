import {
  type Attachment,
  type AttachmentsChangedEvent,
  type DiscardDraftRequest,
  EMPTY_REGION_HASH,
  type EmergencyDraft,
  type IpcError,
  type IpcResult,
  type IssueChange,
  type IssueDetail,
  IssueDetailSchema,
  type IssuesChangedEvent,
  type NapkidApi,
  type Revision,
  type RevisionInfo,
  type UserFile,
} from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"
import { settle } from "@/lib/settle"

/**
 * A text of an issue that can be edited: its description, one of its updates by ID, or the update that
 * is being written (`update: null`).
 */
export type Region = "description" | { readonly update: string | null }

export const NEW_UPDATE: Region = { update: null }

/** Unsaved text of a region (spec 12.4): one per issue and region, shared by every view of that issue. */
export interface DescriptionDraft {
  /** The text the draft started from. A save is judged against its hash (spec 8.1). */
  readonly baseText: string
  readonly baseHash: string
  readonly text: string
  /**
   * The region as it is on disk now, when that is no longer what the draft started from (spec 11.5).
   * Saving is blocked until the user has dealt with it.
   */
  readonly conflict: { readonly text: string; readonly hash: string } | null
}

export interface Unavailable {
  /** The file is gone, has become a Problem, or could not be read. */
  readonly kind: "gone" | "read-only" | "failed"
  readonly message: string
}

/** What the window holds about an issue that a panel or a tab shows. */
export interface IssueEntry {
  /** The issue as last read. It stays on screen, read-only, when the file becomes unavailable. */
  readonly detail: IssueDetail | null
  readonly unavailable: Unavailable | null
  /** Present while the description is in Write mode. */
  readonly draft: DescriptionDraft | null
  /** The drafts of updates, by update ID; the one of the update being written is under the empty key. */
  readonly updateDrafts: Readonly<Record<string, DescriptionDraft>>
  readonly saving: boolean
  /** The most recent failure in this issue's view. It stays until it is dismissed or a change succeeds. */
  readonly error: string | null
  /** Text the user gave up for the current version after a conflict, kept so that it can be copied. */
  readonly setAside: string | null
  readonly updateSetAside: Readonly<Record<string, string>>
  /** The files of the issue; `null` until a view has asked for them. */
  readonly attachments: readonly Attachment[] | null
  /** The history of the issue, oldest first; `null` until a view has asked for it. */
  readonly revisions: readonly RevisionInfo[] | null
}

export type FieldChange = Extract<IssueChange, { seen: unknown }>

export interface IssueStoreState {
  readonly entries: Readonly<Record<number, IssueEntry>>
  /** Drafts found on disk when the workspace opened, waiting for Recover or Discard (spec 10.7). */
  readonly recoverable: readonly EmergencyDraft[]
  /** Makes sure the issue is loaded for a view that is about to show it. */
  readonly open: (id: number) => Promise<void>
  readonly reload: (id: number) => Promise<void>
  /** Forgets an issue no view shows any more. An issue with unsaved text is kept. */
  readonly release: (id: number) => void
  readonly issuesChanged: (event: IssuesChangedEvent) => void
  readonly applyChange: (id: number, change: FieldChange) => Promise<boolean>
  /** Puts a region into Write mode. Without a region, the description. */
  readonly startEditing: (id: number, region?: Region) => void
  readonly setDraftText: (id: number, text: string, region?: Region) => void
  /** Leaves Write mode without saving, and removes the emergency draft. */
  readonly discardDraft: (id: number, region?: Region) => Promise<void>
  readonly discardAllDrafts: (id: number) => Promise<void>
  /** True when the description is saved and nothing of it is left unsaved. */
  readonly saveDescription: (id: number) => Promise<boolean>
  readonly saveRegion: (id: number, region: Region) => Promise<boolean>
  /** Saves every region of the issue that has unsaved text. True when nothing unsaved is left. */
  readonly saveAll: (id: number) => Promise<boolean>
  /** After a conflict: takes the current text into the editor and sets the user's text aside. */
  readonly reloadCurrentText: (id: number, region?: Region) => void
  /** After a conflict: the user has seen the current text and keeps their own. The next save replaces it. */
  readonly keepMyVersion: (id: number, region?: Region) => void
  readonly dismissSetAside: (id: number, region?: Region) => void
  readonly deleteUpdate: (id: number, updateId: string) => Promise<boolean>
  readonly restoreUpdate: (id: number, updateId: string) => Promise<boolean>
  readonly dismissError: (id: number) => void
  /** Shows a failure of something done in this issue's view that is not a change to the issue. */
  readonly fail: (id: number, message: string) => void
  /** Where the cursor is in the editor of a region, so that a reference can be put there. */
  readonly noteCursor: (id: number, region: Region, position: number) => void
  /**
   * Puts text at the cursor of the editor the user was last in (spec 8.6). With no editor open, the
   * description goes into Write mode and the text is added at its end. It is part of the draft and is
   * saved with it.
   */
  readonly insertText: (id: number, text: string) => void
  readonly loadAttachments: (id: number) => Promise<void>
  readonly attachmentsChanged: (event: AttachmentsChangedEvent) => void
  /** Lets the user pick files and attaches them. Returns what was attached. */
  readonly chooseAttachments: (id: number) => Promise<readonly Attachment[]>
  readonly importFiles: (id: number, files: readonly UserFile[]) => Promise<readonly Attachment[]>
  readonly deleteAttachment: (id: number, name: string) => Promise<boolean>
  readonly revealAttachment: (id: number, name: string) => Promise<void>
  readonly loadRevisions: (id: number) => Promise<void>
  readonly getRevision: (id: number, revision: number) => Promise<IpcResult<Revision>>
  /** Sets the issue back to a revision. The answer says what is missing when a value must be replaced. */
  readonly restoreRevision: (
    id: number,
    revision: number,
    replacements?: { readonly status?: string; readonly priority?: string | null },
  ) => Promise<IpcResult<IssueDetail>>
  readonly loadRecoverable: () => Promise<void>
  /** Loads a recovered draft into the editor of its region. False when that cannot be edited now. */
  readonly recover: (draft: EmergencyDraft) => Promise<boolean>
  readonly discardRecoverable: (draft: EmergencyDraft) => Promise<IpcResult<null>>
  readonly reset: () => void
}

export type IssueStore = StoreApi<IssueStoreState>

/** Typing has to stop for this long before the draft is written to disk (spec 10.7). */
export const BACKUP_DELAY_MS = 2000

const EMPTY: IssueEntry = {
  detail: null,
  unavailable: null,
  draft: null,
  updateDrafts: {},
  saving: false,
  error: null,
  setAside: null,
  updateSetAside: {},
  attachments: null,
  revisions: null,
}

/** The key of an update in the maps of an entry; the update being written has the empty one. */
export function updateKey(update: string | null): string {
  return update ?? ""
}

/** A name for a region that is unique within its issue. */
function slotOf(region: Region): string {
  return region === "description" ? "description" : `update:${updateKey(region.update)}`
}

export function draftOf(entry: IssueEntry | undefined, region: Region): DescriptionDraft | null {
  if (entry === undefined) {
    return null
  }
  return region === "description" ? entry.draft : (entry.updateDrafts[updateKey(region.update)] ?? null)
}

function withDraft(entry: IssueEntry, region: Region, draft: DescriptionDraft | null): IssueEntry {
  if (region === "description") {
    return { ...entry, draft }
  }
  const { [updateKey(region.update)]: _removed, ...others } = entry.updateDrafts
  return { ...entry, updateDrafts: draft === null ? others : { ...others, [updateKey(region.update)]: draft } }
}

function isUnsaved(draft: DescriptionDraft | null): boolean {
  return draft !== null && draft.text !== draft.baseText
}

/** The regions of an issue that are in Write mode. */
function editedRegions(entry: IssueEntry): Region[] {
  return [
    ...(entry.draft === null ? [] : (["description"] as const)),
    ...Object.keys(entry.updateDrafts).map((key) => ({ update: key === "" ? null : key })),
  ]
}

/** The regions of an issue whose draft holds something the file does not. */
export function unsavedRegions(entry: IssueEntry | undefined): Region[] {
  return entry === undefined ? [] : editedRegions(entry).filter((region) => isUnsaved(draftOf(entry, region)))
}

/** Whether a draft of the issue holds something the file does not. */
export function isDirty(entry: IssueEntry | undefined): boolean {
  return unsavedRegions(entry).length > 0
}

/**
 * The issues that have a text in Write mode, changed or not. Automatic archiving leaves these on the
 * board (spec 8.9): an editor that is open is about to hold unsaved text.
 */
export function issuesBeingEdited(state: Pick<IssueStoreState, "entries">): number[] {
  return Object.entries(state.entries)
    .filter(([, entry]) => editedRegions(entry).length > 0)
    .map(([id]) => Number(id))
}

export function dirtyIssues(state: Pick<IssueStoreState, "entries">): number[] {
  return Object.entries(state.entries)
    .filter(([, entry]) => isDirty(entry))
    .map(([id]) => Number(id))
}

/** The issue as the main process sent it along with a conflict (spec 8.1). */
function currentOf(error: IpcError): IssueDetail | null {
  if (error.code !== "ISSUE_CONFLICT" || typeof error.details !== "object" || error.details === null) {
    return null
  }
  const parsed = IssueDetailSchema.safeParse("current" in error.details ? error.details.current : undefined)
  return parsed.success ? parsed.data : null
}

/** What the file holds for a region; `null` for an update that is not in the file. */
function savedText(detail: IssueDetail, region: Region): { text: string; hash: string } | null {
  if (region === "description") {
    return detail.description
  }
  if (region.update === null) {
    return { text: "", hash: EMPTY_REGION_HASH }
  }
  const update = detail.updates.find((other) => other.id === region.update)
  return update === undefined ? null : { text: update.text, hash: update.hash }
}

/** What a change of the file means for the draft of a region (spec 11.5). `null` ends Write mode. */
function reconciled(draft: DescriptionDraft, saved: { text: string; hash: string } | null): DescriptionDraft | null {
  if (saved === null) {
    // The update is gone from the file. Unsaved text for it stays, with nothing to compare it to.
    return isUnsaved(draft) ? { ...draft, conflict: { text: "", hash: EMPTY_REGION_HASH } } : null
  }
  if (!isUnsaved(draft) || draft.text === saved.text) {
    // Nothing is unsaved, or what the user typed is what the file now says: the draft follows the file.
    return { baseText: saved.text, baseHash: saved.hash, text: saved.text, conflict: null }
  }
  // Unsaved text stays. If the text under it changed, both versions are kept (INV-1).
  return { ...draft, conflict: saved.hash === draft.baseHash ? null : saved }
}

/** Brings an entry in line with the issue as it is on disk now, deciding what that means for its drafts. */
function withDetail(entry: IssueEntry, detail: IssueDetail): IssueEntry {
  let next: IssueEntry = { ...entry, detail, unavailable: null }
  for (const region of editedRegions(entry)) {
    const draft = draftOf(entry, region)
    if (draft !== null) {
      next = withDraft(next, region, reconciled(draft, savedText(detail, region)))
    }
  }
  return next
}

function draftRequest(id: number, region: Region): DiscardDraftRequest {
  return region === "description"
    ? { issueId: id, type: "description" }
    : { issueId: id, type: "update", updateId: region.update }
}

function regionOfDraft(found: EmergencyDraft): Region {
  return found.type === "description" ? "description" : { update: found.updateId }
}

const sameRegion = (a: EmergencyDraft, b: EmergencyDraft): boolean =>
  a.issueId === b.issueId && slotOf(regionOfDraft(a)) === slotOf(regionOfDraft(b))

export function createIssueStore(api: NapkidApi): IssueStore {
  // Everything below is keyed by issue and region.
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  /** What is on disk as the emergency draft of a region: base hash and text. */
  const backedUp = new Map<string, string>()
  /** Where the cursor was last seen in the editor of a region, and which region the user was last in. */
  const cursors = new Map<string, number>()
  const lastRegion = new Map<number, Region>()
  const requests = new Map<number, number>()
  /** The first load of each issue, while it runs: every view that asks for the issue waits for the same one. */
  const firstLoads = new Map<number, Promise<void>>()
  /** Changes of this window that are on their way, per issue, and the last event that arrived meanwhile. */
  const inFlight = new Map<number, number>()
  const heldBack = new Map<number, string | null>()
  const signature = (draft: DescriptionDraft): string => `${draft.baseHash}\n${draft.text}`
  const keyOf = (id: number, region: Region): string => `${id}|${slotOf(region)}`

  return createStore<IssueStoreState>()((set, get) => {
    function patch(id: number, change: Partial<IssueEntry> | ((entry: IssueEntry) => IssueEntry)): void {
      set((state) => {
        const entry = state.entries[id]
        if (entry === undefined) {
          return {}
        }
        const next = typeof change === "function" ? change(entry) : { ...entry, ...change }
        return { entries: { ...state.entries, [id]: next } }
      })
    }

    function cancelBackup(id: number, region: Region): void {
      clearTimeout(timers.get(keyOf(id, region)))
      timers.delete(keyOf(id, region))
    }

    /** Best effort (spec 10.7): a draft that cannot be written is tried again after the next change. */
    async function writeBackup(id: number, region: Region): Promise<void> {
      cancelBackup(id, region)
      const draft = draftOf(get().entries[id], region)
      if (draft === null || !isUnsaved(draft) || backedUp.get(keyOf(id, region)) === signature(draft)) {
        return
      }
      const result = await settle(
        api.recovery.saveDraft({ ...draftRequest(id, region), baseHash: draft.baseHash, text: draft.text }),
      )
      if (result.ok) {
        backedUp.set(keyOf(id, region), signature(draft))
      }
    }

    function scheduleBackup(id: number, region: Region): void {
      cancelBackup(id, region)
      timers.set(
        keyOf(id, region),
        setTimeout(() => void writeBackup(id, region), BACKUP_DELAY_MS),
      )
    }

    async function dropBackup(id: number, region: Region): Promise<void> {
      cancelBackup(id, region)
      if (backedUp.delete(keyOf(id, region))) {
        await settle(api.recovery.discardDraft(draftRequest(id, region)))
      }
    }

    /** After a region changed: a draft with unsaved text is backed up, one without has no backup. */
    function followDraft(id: number, region: Region): void {
      if (isUnsaved(draftOf(get().entries[id], region))) {
        scheduleBackup(id, region)
      } else {
        void dropBackup(id, region)
      }
    }

    /** As `followDraft`, for every region that was or is in Write mode. */
    function followDrafts(id: number, before: IssueEntry | undefined): void {
      const now = get().entries[id]
      const slots = new Map<string, Region>()
      for (const region of [
        ...(before === undefined ? [] : editedRegions(before)),
        ...(now ? editedRegions(now) : []),
      ]) {
        slots.set(slotOf(region), region)
      }
      for (const region of slots.values()) {
        followDraft(id, region)
      }
    }

    /**
     * Runs a change of this window. The event that the change itself causes arrives before its answer
     * does, so events for the issue are held back meanwhile. Afterwards the issue is read again only if
     * an event was about something else than the version the answer brought.
     */
    async function change<T extends { version: string }>(
      id: number,
      call: () => Promise<IpcResult<T>>,
    ): Promise<IpcResult<T>> {
      inFlight.set(id, (inFlight.get(id) ?? 0) + 1)
      const result = await settle(call())
      const left = (inFlight.get(id) ?? 1) - 1
      if (left > 0) {
        inFlight.set(id, left)
        return result
      }
      inFlight.delete(id)
      if (heldBack.has(id)) {
        const version = heldBack.get(id)
        heldBack.delete(id)
        if (!result.ok || version !== result.data.version) {
          void get().reload(id)
        }
      }
      return result
    }

    function adopt(id: number, detail: IssueDetail, extra: Partial<IssueEntry> = {}): void {
      const before = get().entries[id]
      patch(id, (entry) => ({ ...withDetail(entry, detail), ...extra }))
      followDrafts(id, before)
      // What the other parts of the view show depends on the file: they are asked for again.
      if (before !== undefined && before.detail?.version !== detail.version) {
        if (before.revisions !== null) {
          void get().loadRevisions(id)
        }
        if (before.attachments !== null) {
          void get().loadAttachments(id)
        }
      }
    }

    /** Applies a change and shows its outcome: the new issue, or the failure with the current one. */
    async function apply(id: number, request: IssueChange): Promise<IpcResult<IssueDetail>> {
      const result = await change(id, () => api.issues.applyChange({ id, change: request }))
      if (result.ok) {
        adopt(id, result.data, { error: null })
        return result
      }
      const current = currentOf(result.error)
      if (current === null) {
        patch(id, { error: result.error.message })
      } else {
        adopt(id, current, { error: result.error.message })
      }
      return result
    }

    /** A change to an update that carries the hash of what the user sees of it. */
    async function changeUpdate(id: number, updateId: string, type: "delete-update" | "restore-update") {
      const update = get().entries[id]?.detail?.updates.find((other) => other.id === updateId)
      if (update === undefined) {
        return false
      }
      return (await apply(id, { type, updateId, seenHash: update.hash })).ok
    }

    const nameOf = (region: Region): string => (region === "description" ? "The description" : "The update")

    async function saveRegion(id: number, region: Region): Promise<boolean> {
      const entry = get().entries[id]
      const draft = draftOf(entry, region)
      if (entry === undefined || draft === null || entry.saving) {
        return false
      }
      if (entry.unavailable !== null) {
        patch(id, { error: `${nameOf(region)} cannot be saved. ${entry.unavailable.message}` })
        return false
      }
      if (draft.conflict !== null) {
        patch(id, {
          error: `${nameOf(region)} was changed outside napkid. Decide what to do with the two versions first.`,
        })
        return false
      }
      cancelBackup(id, region)
      patch(id, { saving: true, error: null })
      const saved = draft.text
      const request: IssueChange =
        region === "description"
          ? { type: "set-description", text: saved, baseHash: draft.baseHash }
          : region.update === null
            ? { type: "add-update", text: saved }
            : { type: "edit-update", updateId: region.update, text: saved, seenHash: draft.baseHash }
      const before = get().entries[id]
      const result = await change(id, () => api.issues.applyChange({ id, change: request }))
      const latest = draftOf(get().entries[id], region)
      if (result.ok) {
        // The main process removed the emergency draft together with the save.
        backedUp.delete(keyOf(id, region))
        // A new update has an ID now: it is the last one of the issue.
        const target: Region =
          region !== "description" && region.update === null
            ? { update: result.data.updates.at(-1)?.id ?? null }
            : region
        const now = savedText(result.data, target)
        // What was typed while the save was on its way is a new draft on top of the saved text.
        const typedSince = latest !== null && latest.text !== saved && now !== null
        patch(id, (current) => {
          const cleared = withDraft({ ...withDetail(current, result.data), saving: false }, region, null)
          return typedSince
            ? withDraft(cleared, target, { baseText: now.text, baseHash: now.hash, text: latest.text, conflict: null })
            : cleared
        })
        followDrafts(id, before)
        if (before?.detail?.version !== result.data.version) {
          if (before?.revisions != null) {
            void get().loadRevisions(id)
          }
          if (before?.attachments != null) {
            void get().loadAttachments(id)
          }
        }
        return !typedSince
      }
      const current = currentOf(result.error)
      if (current === null) {
        patch(id, { saving: false, error: result.error.message })
      } else {
        adopt(id, current, { saving: false, error: result.error.message })
      }
      followDraft(id, region)
      return false
    }

    /** Runs an attachment call that answers with what was attached, and shows a failure in the view. */
    async function attached(id: number, call: Promise<IpcResult<Attachment[]>>): Promise<readonly Attachment[]> {
      const result = await settle(call)
      if (!result.ok) {
        patch(id, { error: result.error.message })
        return []
      }
      return result.data
    }

    return {
      entries: {},
      recoverable: [],

      async open(id) {
        if (get().entries[id] === undefined) {
          set((state) => ({ entries: { ...state.entries, [id]: EMPTY } }))
          firstLoads.set(
            id,
            get()
              .reload(id)
              .finally(() => firstLoads.delete(id)),
          )
        }
        await firstLoads.get(id)
      },

      async reload(id) {
        const request = (requests.get(id) ?? 0) + 1
        requests.set(id, request)
        const result = await settle(api.issues.get({ id }))
        // An answer that a newer question has overtaken, or for an issue no view shows any more, is dropped.
        const entry = get().entries[id]
        if (requests.get(id) !== request || entry === undefined) {
          return
        }
        if (result.ok) {
          adopt(id, result.data)
          return
        }
        const { code, message } = result.error
        const kind = code === "ISSUE_NOT_FOUND" ? "gone" : code === "ISSUE_READ_ONLY" ? "read-only" : "failed"
        patch(id, { unavailable: { kind, message } })
        // The file is out of reach, so unsaved text goes to disk now instead of waiting (spec 11.5).
        await Promise.all(editedRegions(entry).map((region) => writeBackup(id, region)))
      },

      release(id) {
        const entry = get().entries[id]
        if (entry === undefined || isDirty(entry)) {
          return
        }
        for (const region of editedRegions(entry)) {
          cancelBackup(id, region)
        }
        requests.delete(id)
        lastRegion.delete(id)
        set((state) => {
          const { [id]: _released, ...entries } = state.entries
          return { entries }
        })
      },

      issuesChanged(event) {
        const entry = get().entries[event.id]
        if (entry === undefined) {
          return
        }
        const version = event.type === "removed" ? null : (event.version ?? null)
        if (inFlight.has(event.id)) {
          heldBack.set(event.id, version)
          return
        }
        // Nothing to read when the entry already shows that version of the file.
        if (version !== null && entry.detail?.version === version && entry.unavailable === null) {
          return
        }
        void get().reload(event.id)
      },

      applyChange: async (id, request) => (await apply(id, request)).ok,

      startEditing(id, region = "description") {
        patch(id, (entry) => {
          if (entry.detail === null || entry.unavailable !== null || draftOf(entry, region) !== null) {
            return entry
          }
          const saved = savedText(entry.detail, region)
          return saved === null
            ? entry
            : withDraft(entry, region, { baseText: saved.text, baseHash: saved.hash, text: saved.text, conflict: null })
        })
        lastRegion.set(id, region)
      },

      setDraftText(id, text, region = "description") {
        const entry = get().entries[id]
        const draft = draftOf(entry, region)
        if (entry === undefined || draft === null || draft.text === text) {
          return
        }
        patch(id, (current) => withDraft(current, region, { ...draft, text }))
        followDraft(id, region)
      },

      async discardDraft(id, region = "description") {
        patch(id, (entry) => ({ ...withDraft(entry, region, null), error: null }))
        cursors.delete(keyOf(id, region))
        await dropBackup(id, region)
      },

      async discardAllDrafts(id) {
        const entry = get().entries[id]
        for (const region of entry === undefined ? [] : editedRegions(entry)) {
          await get().discardDraft(id, region)
        }
      },

      saveDescription: (id) => saveRegion(id, "description"),
      saveRegion,

      async saveAll(id) {
        for (const region of unsavedRegions(get().entries[id])) {
          if (!(await saveRegion(id, region))) {
            return false
          }
        }
        return true
      },

      reloadCurrentText(id, region = "description") {
        patch(id, (entry) => {
          const draft = draftOf(entry, region)
          if (draft?.conflict == null) {
            return entry
          }
          const { conflict } = draft
          const kept =
            region === "description"
              ? { setAside: draft.text }
              : { updateSetAside: { ...entry.updateSetAside, [updateKey(region.update)]: draft.text } }
          return {
            ...withDraft(entry, region, {
              baseText: conflict.text,
              baseHash: conflict.hash,
              text: conflict.text,
              conflict: null,
            }),
            ...kept,
            error: null,
          }
        })
        followDraft(id, region)
      },

      keepMyVersion(id, region = "description") {
        patch(id, (entry) => {
          const draft = draftOf(entry, region)
          if (draft?.conflict == null) {
            return entry
          }
          const { conflict } = draft
          return {
            ...withDraft(entry, region, {
              baseText: conflict.text,
              baseHash: conflict.hash,
              text: draft.text,
              conflict: null,
            }),
            error: null,
          }
        })
        followDraft(id, region)
      },

      dismissSetAside(id, region = "description") {
        patch(id, (entry) => {
          if (region === "description") {
            return { ...entry, setAside: null }
          }
          const { [updateKey(region.update)]: _dismissed, ...others } = entry.updateSetAside
          return { ...entry, updateSetAside: others }
        })
      },

      deleteUpdate: (id, updateId) => changeUpdate(id, updateId, "delete-update"),
      restoreUpdate: (id, updateId) => changeUpdate(id, updateId, "restore-update"),

      dismissError: (id) => patch(id, { error: null }),
      fail: (id, message) => patch(id, { error: message }),

      noteCursor(id, region, position) {
        cursors.set(keyOf(id, region), position)
        lastRegion.set(id, region)
      },

      insertText(id, text) {
        const entry = get().entries[id]
        if (entry === undefined || entry.detail === null || entry.unavailable !== null) {
          return
        }
        // The editor the user was last in, if it is still open; else any that is; else the description.
        const last = lastRegion.get(id)
        const region =
          last !== undefined && draftOf(entry, last) !== null ? last : (editedRegions(entry)[0] ?? "description")
        if (draftOf(entry, region) === null) {
          get().startEditing(id, region)
          cursors.delete(keyOf(id, region))
        }
        const draft = draftOf(get().entries[id], region)
        if (draft === null) {
          return
        }
        const known = cursors.get(keyOf(id, region))
        if (known === undefined || known > draft.text.length) {
          // No cursor to go by: a paragraph of its own at the end.
          const gap = draft.text === "" || draft.text.endsWith("\n\n") ? "" : draft.text.endsWith("\n") ? "\n" : "\n\n"
          get().setDraftText(id, `${draft.text}${gap}${text}`, region)
          return
        }
        get().setDraftText(id, draft.text.slice(0, known) + text + draft.text.slice(known), region)
        cursors.set(keyOf(id, region), known + text.length)
      },

      async loadAttachments(id) {
        const result = await settle(api.attachments.list({ id }))
        // A list that cannot be read is an empty one for the view; the issue itself says what is wrong.
        patch(id, { attachments: result.ok ? result.data : [] })
      },

      attachmentsChanged(event) {
        const entry = get().entries[event.id]
        if (entry === undefined) {
          return
        }
        // A file that came or went can raise or settle a Warning of the issue.
        void get().reload(event.id)
        if (entry.attachments !== null) {
          void get().loadAttachments(event.id)
        }
      },

      chooseAttachments: (id) => attached(id, api.attachments.choose({ id })),
      importFiles: (id, files) => attached(id, api.attachments.importFiles(id, files)),

      async deleteAttachment(id, name) {
        const result = await settle(api.attachments.delete({ id, name }))
        if (!result.ok) {
          patch(id, { error: result.error.message })
        }
        return result.ok
      },

      async revealAttachment(id, name) {
        const result = await settle(api.attachments.reveal({ id, name }))
        if (!result.ok) {
          patch(id, { error: result.error.message })
        }
      },

      async loadRevisions(id) {
        const result = await settle(api.history.listRevisions({ id }))
        patch(id, { revisions: result.ok ? result.data : [] })
      },

      getRevision: (id, revision) => settle(api.history.getRevision({ id, revision })),

      async restoreRevision(id, revision, replacements = {}) {
        const seenVersion = get().entries[id]?.detail?.version
        if (seenVersion === undefined) {
          return { ok: false, error: { code: "ISSUE_NOT_FOUND", message: `Issue ${id} is not loaded.` } }
        }
        const result = await change(id, () =>
          api.history.restoreRevision({ id, revision, seenVersion, ...replacements }),
        )
        if (result.ok) {
          adopt(id, result.data, { error: null })
        } else {
          const current = currentOf(result.error)
          if (current !== null) {
            adopt(id, current)
          }
        }
        return result
      },

      async loadRecoverable() {
        const result = await settle(api.recovery.listDrafts())
        // A draft that is already back in an editor is not offered a second time.
        const live = get().entries
        set({
          recoverable: result.ok
            ? result.data.filter((draft) => draftOf(live[draft.issueId], regionOfDraft(draft)) === null)
            : [],
        })
      },

      async recover(found) {
        const id = found.issueId
        const region = regionOfDraft(found)
        await get().open(id)
        const entry = get().entries[id]
        // Text that is being typed right now is never replaced by an older draft.
        if (entry === undefined || entry.detail === null || entry.unavailable !== null) {
          return false
        }
        const saved = savedText(entry.detail, region)
        if (saved === null || isUnsaved(draftOf(entry, region))) {
          return false
        }
        // If the text changed since the draft started, the two are shown together (spec 10.7).
        const conflict = saved.hash === found.baseHash ? null : saved
        patch(id, (current) =>
          withDraft(current, region, { baseText: saved.text, baseHash: found.baseHash, text: found.text, conflict }),
        )
        backedUp.set(keyOf(id, region), `${found.baseHash}\n${found.text}`)
        lastRegion.set(id, region)
        set((state) => ({ recoverable: state.recoverable.filter((other) => !sameRegion(other, found)) }))
        return true
      },

      async discardRecoverable(found) {
        const result = await settle(api.recovery.discardDraft(draftRequest(found.issueId, regionOfDraft(found))))
        if (result.ok) {
          set((state) => ({ recoverable: state.recoverable.filter((other) => !sameRegion(other, found)) }))
        }
        return result
      },

      reset() {
        for (const timer of timers.values()) {
          clearTimeout(timer)
        }
        timers.clear()
        backedUp.clear()
        cursors.clear()
        lastRegion.clear()
        requests.clear()
        firstLoads.clear()
        inFlight.clear()
        heldBack.clear()
        set({ entries: {}, recoverable: [] })
      },
    }
  })
}
