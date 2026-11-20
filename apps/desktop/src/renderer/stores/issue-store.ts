import {
  type EmergencyDraft,
  type IpcError,
  type IpcResult,
  type IssueChange,
  type IssueDetail,
  IssueDetailSchema,
  type IssuesChangedEvent,
  type NapkidApi,
} from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"
import { settle } from "@/lib/settle"

/** Unsaved text of a description (spec 12.4): one per issue, shared by every view of that issue. */
export interface DescriptionDraft {
  /** The description the draft started from. A save is judged against its hash (spec 8.1). */
  readonly baseText: string
  readonly baseHash: string
  readonly text: string
  /**
   * The description as it is on disk now, when that is no longer the one the draft started from
   * (spec 11.5). Saving is blocked until the user has dealt with it.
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
  readonly saving: boolean
  /** The most recent failure in this issue's view. It stays until it is dismissed or a change succeeds. */
  readonly error: string | null
  /** Text the user gave up for the current version after a conflict, kept so that it can be copied. */
  readonly setAside: string | null
}

export type FieldChange = Exclude<IssueChange, { type: "set-description" }>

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
  readonly startEditing: (id: number) => void
  readonly setDraftText: (id: number, text: string) => void
  /** Leaves Write mode without saving, and removes the emergency draft. */
  readonly discardDraft: (id: number) => Promise<void>
  /** True when the description is saved and nothing unsaved is left. */
  readonly saveDescription: (id: number) => Promise<boolean>
  /** After a conflict: takes the current text into the editor and sets the user's text aside. */
  readonly reloadCurrentText: (id: number) => void
  /** After a conflict: the user has seen the current text and keeps their own. The next save replaces it. */
  readonly keepMyVersion: (id: number) => void
  readonly dismissSetAside: (id: number) => void
  readonly dismissError: (id: number) => void
  /** Shows a failure of something done in this issue's view that is not a change to the issue. */
  readonly fail: (id: number, message: string) => void
  readonly loadRecoverable: () => Promise<void>
  /** Loads a recovered draft into the editor of its issue. False when the issue cannot be edited now. */
  readonly recover: (draft: EmergencyDraft) => Promise<boolean>
  readonly discardRecoverable: (draft: EmergencyDraft) => Promise<IpcResult<null>>
  readonly reset: () => void
}

export type IssueStore = StoreApi<IssueStoreState>

/** Typing has to stop for this long before the draft is written to disk (spec 10.7). */
export const BACKUP_DELAY_MS = 2000

const EMPTY: IssueEntry = { detail: null, unavailable: null, draft: null, saving: false, error: null, setAside: null }

/** Whether a draft holds something the file does not. */
export function isDirty(entry: IssueEntry | undefined): boolean {
  return entry?.draft != null && entry.draft.text !== entry.draft.baseText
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

/** Brings an entry in line with the issue as it is on disk now, deciding what that means for a draft (spec 11.5). */
function withDetail(entry: IssueEntry, detail: IssueDetail): IssueEntry {
  const base = { ...entry, detail, unavailable: null }
  const { draft } = entry
  if (draft === null) {
    return base
  }
  const { text, hash } = detail.description
  if (draft.text === draft.baseText || draft.text === text) {
    // Nothing is unsaved, or what the user typed is what the file now says: the draft follows the file.
    return { ...base, draft: { baseText: text, baseHash: hash, text, conflict: null } }
  }
  // Unsaved text stays. If the description under it changed, both versions are kept (INV-1).
  return { ...base, draft: { ...draft, conflict: hash === draft.baseHash ? null : { text, hash } } }
}

export function createIssueStore(api: NapkidApi): IssueStore {
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  /** What is on disk as the emergency draft of an issue: base hash and text. */
  const backedUp = new Map<number, string>()
  const requests = new Map<number, number>()
  /** The first load of each issue, while it runs: every view that asks for the issue waits for the same one. */
  const firstLoads = new Map<number, Promise<void>>()
  /** Changes of this window that are on their way, per issue, and the last event that arrived meanwhile. */
  const inFlight = new Map<number, number>()
  const heldBack = new Map<number, string | null>()
  const signature = (draft: DescriptionDraft): string => `${draft.baseHash}\n${draft.text}`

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

    function cancelBackup(id: number): void {
      clearTimeout(timers.get(id))
      timers.delete(id)
    }

    /** Best effort (spec 10.7): a draft that cannot be written is tried again after the next change. */
    async function writeBackup(id: number): Promise<void> {
      cancelBackup(id)
      const entry = get().entries[id]
      const draft = entry?.draft
      if (draft == null || !isDirty(entry) || backedUp.get(id) === signature(draft)) {
        return
      }
      const result = await settle(
        api.recovery.saveDraft({ issueId: id, type: "description", baseHash: draft.baseHash, text: draft.text }),
      )
      if (result.ok) {
        backedUp.set(id, signature(draft))
      }
    }

    function scheduleBackup(id: number): void {
      cancelBackup(id)
      timers.set(
        id,
        setTimeout(() => void writeBackup(id), BACKUP_DELAY_MS),
      )
    }

    async function dropBackup(id: number): Promise<void> {
      cancelBackup(id)
      if (backedUp.delete(id)) {
        await settle(api.recovery.discardDraft({ issueId: id, type: "description" }))
      }
    }

    /** After the entry changed: a draft with unsaved text is backed up, one without has no backup. */
    function followDraft(id: number): void {
      if (isDirty(get().entries[id])) {
        scheduleBackup(id)
      } else {
        void dropBackup(id)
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
      patch(id, (entry) => ({ ...withDetail(entry, detail), ...extra }))
      followDraft(id)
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
        if (requests.get(id) !== request || get().entries[id] === undefined) {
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
        await writeBackup(id)
      },

      release(id) {
        if (isDirty(get().entries[id])) {
          return
        }
        cancelBackup(id)
        requests.delete(id)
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

      async applyChange(id, request) {
        const result = await change(id, () => api.issues.applyChange({ id, change: request }))
        if (result.ok) {
          adopt(id, result.data, { error: null })
          return true
        }
        const current = currentOf(result.error)
        if (current === null) {
          patch(id, { error: result.error.message })
        } else {
          adopt(id, current, { error: result.error.message })
        }
        return false
      },

      startEditing(id) {
        patch(id, (entry) => {
          if (entry.detail === null || entry.unavailable !== null || entry.draft !== null) {
            return entry
          }
          const { text, hash } = entry.detail.description
          return { ...entry, draft: { baseText: text, baseHash: hash, text, conflict: null } }
        })
      },

      setDraftText(id, text) {
        const draft = get().entries[id]?.draft
        if (draft == null || draft.text === text) {
          return
        }
        patch(id, { draft: { ...draft, text } })
        followDraft(id)
      },

      async discardDraft(id) {
        patch(id, { draft: null, error: null })
        await dropBackup(id)
      },

      async saveDescription(id) {
        const entry = get().entries[id]
        const draft = entry?.draft
        if (entry === undefined || draft == null || entry.saving) {
          return false
        }
        if (entry.unavailable !== null) {
          patch(id, { error: `The description cannot be saved. ${entry.unavailable.message}` })
          return false
        }
        if (draft.conflict !== null) {
          patch(id, {
            error: "The description was changed outside napkid. Decide what to do with the two versions first.",
          })
          return false
        }
        cancelBackup(id)
        patch(id, { saving: true, error: null })
        const saved = draft.text
        const result = await change(id, () =>
          api.issues.applyChange({ id, change: { type: "set-description", text: saved, baseHash: draft.baseHash } }),
        )
        const latest = get().entries[id]?.draft
        if (result.ok) {
          // The main process removed the emergency draft together with the save.
          backedUp.delete(id)
          const { text, hash } = result.data.description
          // What was typed while the save was on its way is a new draft on top of the saved text.
          const typedSince = latest != null && latest.text !== saved
          patch(id, (current) => ({
            ...current,
            detail: result.data,
            unavailable: null,
            saving: false,
            draft: typedSince ? { baseText: text, baseHash: hash, text: latest.text, conflict: null } : null,
          }))
          followDraft(id)
          return !typedSince
        }
        const current = currentOf(result.error)
        if (current === null) {
          patch(id, { saving: false, error: result.error.message })
        } else {
          adopt(id, current, { saving: false, error: result.error.message })
        }
        followDraft(id)
        return false
      },

      reloadCurrentText(id) {
        patch(id, (entry) => {
          const conflict = entry.draft?.conflict
          if (entry.draft == null || conflict == null) {
            return entry
          }
          return {
            ...entry,
            error: null,
            setAside: entry.draft.text,
            draft: { baseText: conflict.text, baseHash: conflict.hash, text: conflict.text, conflict: null },
          }
        })
        followDraft(id)
      },

      keepMyVersion(id) {
        patch(id, (entry) => {
          const conflict = entry.draft?.conflict
          if (entry.draft == null || conflict == null) {
            return entry
          }
          return {
            ...entry,
            error: null,
            draft: { baseText: conflict.text, baseHash: conflict.hash, text: entry.draft.text, conflict: null },
          }
        })
        followDraft(id)
      },

      dismissSetAside: (id) => patch(id, { setAside: null }),
      dismissError: (id) => patch(id, { error: null }),
      fail: (id, message) => patch(id, { error: message }),

      async loadRecoverable() {
        const result = await settle(api.recovery.listDrafts())
        // A draft that is already back in an editor is not offered a second time.
        const live = get().entries
        set({ recoverable: result.ok ? result.data.filter((draft) => live[draft.issueId]?.draft == null) : [] })
      },

      async recover(found) {
        const id = found.issueId
        await get().open(id)
        const entry = get().entries[id]
        // Text that is being typed right now is never replaced by an older draft.
        if (entry === undefined || entry.detail === null || entry.unavailable !== null || isDirty(entry)) {
          return false
        }
        const { text, hash } = entry.detail.description
        // If the description changed since the draft started, the two are shown together (spec 10.7).
        const conflict = hash === found.baseHash ? null : { text, hash }
        patch(id, { draft: { baseText: text, baseHash: found.baseHash, text: found.text, conflict } })
        backedUp.set(id, `${found.baseHash}\n${found.text}`)
        set((state) => ({ recoverable: state.recoverable.filter((other) => other.issueId !== id) }))
        return true
      },

      async discardRecoverable(found) {
        const result = await settle(api.recovery.discardDraft({ issueId: found.issueId, type: found.type }))
        if (result.ok) {
          set((state) => ({ recoverable: state.recoverable.filter((other) => other.issueId !== found.issueId) }))
        }
        return result
      },

      reset() {
        for (const id of timers.keys()) {
          cancelBackup(id)
        }
        backedUp.clear()
        requests.clear()
        firstLoads.clear()
        inFlight.clear()
        heldBack.clear()
        set({ entries: {}, recoverable: [] })
      },
    }
  })
}
