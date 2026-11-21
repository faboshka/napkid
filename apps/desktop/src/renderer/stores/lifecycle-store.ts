import type {
  IpcError,
  IpcResult,
  IssueDetail,
  LifecycleChangedEvent,
  NapkidApi,
  StoredIssue,
  StoredIssueDetail,
  StoredLocation,
  TrashUsage,
} from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"
import { settle } from "@/lib/settle"

/** What the user chose in place of a status or a priority that the workspace no longer has (spec 8.10). */
export interface Replacements {
  readonly status?: string
  readonly priority?: string | null
}

/** A value an issue cannot come back with. */
export interface MissingValue {
  readonly field: "status" | "priority"
  readonly value: string
}

/** What the answer to a return says is missing, when that is why it was refused. */
export function missingValueOf(error: IpcError): MissingValue | null {
  const { details } = error
  if (error.code !== "VALIDATION_ERROR" || typeof details !== "object" || details === null) {
    return null
  }
  const field = "field" in details ? details.field : undefined
  const value = "value" in details ? details.value : undefined
  return (field === "status" || field === "priority") && typeof value === "string" ? { field, value } : null
}

/**
 * Archive and trash as the window knows them (spec 12.8, 12.14). Nothing here is loaded before a view
 * asks for it: the lists are read from disk when their tab opens, and an issue in full when it is
 * looked at. The main process says when a list has changed, and what is on screen is asked for again.
 */
export interface LifecycleStoreState {
  /** The rows of each list; `null` until its view has asked. */
  readonly lists: Readonly<Record<StoredLocation, readonly StoredIssue[] | null>>
  readonly usage: TrashUsage | null
  /**
   * The archived and trashed issues that a view shows in full, by ID. `null` for an issue that was
   * looked for and is in neither place, or cannot be read.
   */
  readonly details: Readonly<Record<number, StoredIssueDetail | null>>
  /** The row whose issue is shown beside each list. */
  readonly selected: Readonly<Record<StoredLocation, number | null>>
  /** The most recent failure. It stays until it is dismissed or an action succeeds (INV-13). */
  readonly error: string | null
  /** The issues that were archived automatically and not yet acknowledged (spec 8.9). */
  readonly autoArchived: readonly number[]
  readonly loadList: (location: StoredLocation) => Promise<void>
  readonly loadUsage: () => Promise<void>
  /** Finds out whether an issue is in the archive or in the trash, reads it, and answers with what it found. */
  readonly locate: (id: number) => Promise<StoredIssueDetail | null>
  /** Lets go of a list whose view is no longer on screen, so that nothing reads it again unasked. */
  readonly release: (location: StoredLocation) => void
  /** Lets go of an issue that no view shows in full any more. */
  readonly forget: (id: number) => void
  readonly select: (location: StoredLocation, id: number | null) => void
  readonly archive: (id: number) => Promise<IpcResult<null>>
  readonly trash: (id: number, from: "board" | "archive") => Promise<IpcResult<null>>
  /** Brings an issue back to the board. The answer says what is missing when a value must be replaced. */
  readonly bringBack: (id: number, from: StoredLocation, replacements?: Replacements) => Promise<IpcResult<IssueDetail>>
  readonly deletePermanently: (id: number) => Promise<boolean>
  readonly emptyTrash: () => Promise<boolean>
  readonly changed: (event: LifecycleChangedEvent) => void
  /** Reads again whatever a view has asked for: after Refresh, which looks at the folder anew. */
  readonly reload: () => void
  /** Asks for the completed issues that are due to be archived; `unsaved` are the ones to leave alone. */
  readonly archiveCompleted: (unsaved: readonly number[]) => Promise<void>
  readonly dismissAutoArchived: () => void
  readonly fail: (message: string) => void
  readonly dismissError: () => void
  readonly reset: () => void
}

export type LifecycleStore = StoreApi<LifecycleStoreState>

const INITIAL: Pick<LifecycleStoreState, "lists" | "usage" | "details" | "selected" | "error" | "autoArchived"> = {
  lists: { archive: null, trash: null },
  usage: null,
  details: {},
  selected: { archive: null, trash: null },
  error: null,
  autoArchived: [],
}

export function createLifecycleStore(api: NapkidApi): LifecycleStore {
  /** Counts the questions for each thing, so an answer that a newer question has overtaken is dropped. */
  const asked = new Map<string, number>()
  const ask = (what: string): (() => boolean) => {
    const number = (asked.get(what) ?? 0) + 1
    asked.set(what, number)
    return () => asked.get(what) === number
  }

  return createStore<LifecycleStoreState>()((set, get) => {
    /** Shows the outcome of an action: a failure stays on screen, a success clears the last one. */
    function seen<T>(result: IpcResult<T>): IpcResult<T> {
      set({ error: result.ok ? null : result.error.message })
      return result
    }

    return {
      ...INITIAL,

      async loadList(location) {
        const current = ask(`list:${location}`)
        const result = await settle(location === "archive" ? api.lifecycle.listArchived() : api.lifecycle.listTrashed())
        if (!current()) {
          return
        }
        if (result.ok) {
          set((state) => ({ lists: { ...state.lists, [location]: result.data } }))
        } else {
          set({ error: result.error.message })
        }
      },

      async loadUsage() {
        const current = ask("usage")
        const result = await settle(api.lifecycle.getTrashUsage())
        if (!current()) {
          return
        }
        if (result.ok) {
          set({ usage: result.data })
        } else {
          set({ error: result.error.message })
        }
      },

      async locate(id) {
        const current = ask(`detail:${id}`)
        let found: StoredIssueDetail | null = null
        for (const location of ["archive", "trash"] as const) {
          const result = await settle(api.lifecycle.get({ id, location }))
          if (result.ok) {
            found = result.data
            break
          }
        }
        if (current()) {
          set((state) => ({ details: { ...state.details, [id]: found } }))
        }
        return found
      },

      release(location) {
        ask(`list:${location}`)
        set((state) => ({
          lists: { ...state.lists, [location]: null },
          ...(location === "trash" ? { usage: null } : {}),
        }))
        if (location === "trash") {
          ask("usage")
        }
      },

      forget(id) {
        ask(`detail:${id}`)
        set((state) => {
          const { [id]: _forgotten, ...details } = state.details
          return { details }
        })
      },

      select(location, id) {
        set((state) => ({ selected: { ...state.selected, [location]: id } }))
        if (id !== null) {
          void get().locate(id)
        }
      },

      archive: async (id) => seen(await settle(api.lifecycle.archive({ id }))),
      trash: async (id, from) => seen(await settle(api.lifecycle.trash({ id, from }))),

      async bringBack(id, from, replacements = {}) {
        const request = { id, ...replacements }
        const result = await settle(
          from === "archive" ? api.lifecycle.unarchive(request) : api.lifecycle.restoreFromTrash(request),
        )
        // A value that has to be replaced is a question for the user, not a failure to show.
        if (result.ok || missingValueOf(result.error) === null) {
          seen(result)
        }
        return result
      },

      deletePermanently: async (id) => seen(await settle(api.lifecycle.deletePermanently({ id }))).ok,
      emptyTrash: async () => seen(await settle(api.lifecycle.emptyTrash())).ok,

      changed(event) {
        const state = get()
        if (state.lists[event.location] !== null) {
          void state.loadList(event.location)
        }
        if (event.location === "trash" && state.usage !== null) {
          void state.loadUsage()
        }
        // An issue that is on screen may have moved to the other place, come back, or be gone.
        for (const id of Object.keys(state.details)) {
          void state.locate(Number(id))
        }
      },

      reload() {
        get().changed({ location: "archive" })
        get().changed({ location: "trash" })
      },

      async archiveCompleted(unsaved) {
        const result = await settle(api.lifecycle.archiveCompleted({ unsaved: [...unsaved] }))
        if (!result.ok) {
          set({ error: result.error.message })
        } else if (result.data.archived.length > 0) {
          set((state) => ({ autoArchived: [...state.autoArchived, ...result.data.archived] }))
        }
      },

      dismissAutoArchived: () => set({ autoArchived: [] }),
      fail: (message) => set({ error: message }),
      dismissError: () => set({ error: null }),

      reset() {
        asked.clear()
        set(INITIAL)
      },
    }
  })
}
