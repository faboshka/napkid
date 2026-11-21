import type {
  BulkChangeResult,
  BulkProgressEvent,
  ConfigRevision,
  ConfigRevisionInfo,
  ConfigUsage,
  IpcResult,
  NapkidApi,
  TagInfo,
  WorkspaceConfig,
  WorkspaceInfo,
} from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"
import { isChanged, savedText } from "@/features/settings/model"
import { settle } from "@/lib/settle"

/**
 * The Settings view as the window holds it (spec 12.8, 12.14): the configuration while it is being
 * changed and not yet saved, and what the view has asked the main process for. The configuration in
 * effect is not here; it comes with the workspace.
 */
export interface SettingsStoreState {
  /** The configuration as the form has it, or `null` while the form shows the one in effect. */
  readonly draft: WorkspaceConfig | null
  /** The version of the configuration that the draft was started from (INV-1). */
  readonly base: string | null
  /** What the issues of a deleted status or priority get instead, by the ID that is deleted (spec 7.7). */
  readonly statusReplacements: Readonly<Record<string, string>>
  readonly priorityReplacements: Readonly<Record<string, string | null>>
  readonly usage: ConfigUsage | null
  readonly tags: readonly TagInfo[] | null
  readonly revisions: readonly ConfigRevisionInfo[] | null
  /** The version that is shown in full. */
  readonly preview: ConfigRevision | null
  /** A change is being written; nothing else is started meanwhile. */
  readonly busy: boolean
  /** How far a change that rewrites issue files has come. */
  readonly progress: BulkProgressEvent | null
  /** The most recent failure. It stays until it is dismissed or a change succeeds (INV-13). */
  readonly error: string | null
  /** What the last change did, until it is dismissed. */
  readonly notice: string | null
  /** Asks for the counts, the tags, and the versions: when the view opens, and after every change. */
  readonly load: () => Promise<void>
  /** Takes what the form holds now. A form that is back at the configuration in effect has no draft. */
  readonly change: (workspace: WorkspaceInfo, next: WorkspaceConfig) => void
  readonly replaceStatus: (id: string, by: string) => void
  readonly replacePriority: (id: string, by: string | null) => void
  readonly discard: () => void
  /** Saves the draft. `unsaved` are the issues with unsaved text, which a rewrite must not touch. */
  readonly save: (unsaved: readonly number[]) => Promise<boolean>
  readonly showRevision: (revision: number) => Promise<void>
  readonly closePreview: () => void
  readonly restore: (revision: number, seen: string, unsaved: readonly number[]) => Promise<boolean>
  readonly renameTag: (from: string, to: string, unsaved: readonly number[]) => Promise<boolean>
  readonly mergeTags: (from: readonly string[], into: string, unsaved: readonly number[]) => Promise<boolean>
  readonly progressed: (event: BulkProgressEvent) => void
  /**
   * Another configuration came into effect. A form that holds exactly that one has nothing left to
   * save: it is what a save that had to wait wrote in the end, or what another program wrote too.
   */
  readonly configChanged: (workspace: WorkspaceInfo) => void
  readonly dismissError: () => void
  readonly dismissNotice: () => void
  readonly reset: () => void
}

export type SettingsStore = StoreApi<SettingsStoreState>

type Loaded = Pick<
  SettingsStoreState,
  | "draft"
  | "base"
  | "statusReplacements"
  | "priorityReplacements"
  | "usage"
  | "tags"
  | "revisions"
  | "preview"
  | "busy"
  | "progress"
  | "error"
  | "notice"
>

const INITIAL: Loaded = {
  draft: null,
  base: null,
  statusReplacements: {},
  priorityReplacements: {},
  usage: null,
  tags: null,
  revisions: null,
  preview: null,
  busy: false,
  progress: null,
  error: null,
  notice: null,
}

const NO_DRAFT = { draft: null, base: null, statusReplacements: {}, priorityReplacements: {} } as const

/** Whether the form has changes that are not saved. */
export function hasUnsavedSettings(state: Pick<SettingsStoreState, "draft">): boolean {
  return state.draft !== null
}

/** The replacements that still answer a question: for an ID that is gone, by an ID that is there. */
function kept<T extends string | null>(
  replacements: Readonly<Record<string, T>>,
  before: readonly string[],
  after: readonly string[],
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(replacements).filter(
      ([id, by]) => before.includes(id) && !after.includes(id) && (by === null || after.includes(by)),
    ),
  )
}

export function createSettingsStore(api: NapkidApi): SettingsStore {
  let loads = 0
  return createStore<SettingsStoreState>()((set, get) => {
    /** Runs a change that the main process writes: one at a time, with its outcome kept for the user. */
    async function write(call: () => Promise<IpcResult<BulkChangeResult>>): Promise<boolean> {
      if (get().busy) {
        return false
      }
      set({ busy: true, error: null, notice: null })
      const result = await settle(call())
      set({ busy: false, progress: null })
      if (!result.ok) {
        set({ error: result.error.message })
        // A refusal can mean that the counts on screen are old: an issue came to carry something meanwhile.
        void get().load()
        return false
      }
      set({ notice: savedText(result.data.rewritten) })
      void get().load()
      return true
    }

    return {
      ...INITIAL,

      async load() {
        loads += 1
        const mine = loads
        const [usage, tags, revisions] = await Promise.all([
          settle(api.workspace.getConfigUsage()),
          settle(api.tags.list()),
          settle(api.configHistory.list()),
        ])
        // An answer that a newer question has overtaken is dropped.
        if (mine !== loads) {
          return
        }
        const failed = [usage, tags, revisions].find((result) => !result.ok)
        set({
          ...(usage.ok ? { usage: usage.data } : {}),
          ...(tags.ok ? { tags: tags.data } : {}),
          ...(revisions.ok ? { revisions: revisions.data } : {}),
          ...(failed !== undefined && !failed.ok ? { error: failed.error.message } : {}),
        })
      },

      change(workspace, next) {
        if (!isChanged(workspace.config, next)) {
          set(NO_DRAFT)
          return
        }
        const ids = (config: WorkspaceConfig, kind: "statuses" | "priorities"): string[] =>
          config[kind].options.map((option) => option.id)
        set((state) => ({
          draft: next,
          base: state.base ?? workspace.configVersion,
          statusReplacements: kept(state.statusReplacements, ids(workspace.config, "statuses"), ids(next, "statuses")),
          priorityReplacements: kept(
            state.priorityReplacements,
            ids(workspace.config, "priorities"),
            ids(next, "priorities"),
          ),
        }))
      },

      replaceStatus: (id, by) => set((state) => ({ statusReplacements: { ...state.statusReplacements, [id]: by } })),
      replacePriority: (id, by) =>
        set((state) => ({ priorityReplacements: { ...state.priorityReplacements, [id]: by } })),

      discard: () => set({ ...NO_DRAFT, error: null }),

      async save(unsaved) {
        const { draft, base, statusReplacements, priorityReplacements } = get()
        if (draft === null || base === null) {
          return true
        }
        const saved = await write(() =>
          api.workspace.updateConfig({
            config: draft,
            seen: base,
            statusReplacements: { ...statusReplacements },
            priorityReplacements: { ...priorityReplacements },
            unsaved: [...unsaved],
          }),
        )
        if (saved) {
          set(NO_DRAFT)
        }
        return saved
      },

      async showRevision(revision) {
        const result = await settle(api.configHistory.get({ revision }))
        set(result.ok ? { preview: result.data } : { error: result.error.message })
      },

      closePreview: () => set({ preview: null }),

      async restore(revision, seen, unsaved) {
        const restored = await write(() => api.configHistory.restore({ revision, seen, unsaved: [...unsaved] }))
        if (restored) {
          set({ preview: null })
        }
        return restored
      },

      renameTag: (from, to, unsaved) => write(() => api.tags.rename({ from, to, unsaved: [...unsaved] })),
      mergeTags: (from, into, unsaved) => write(() => api.tags.merge({ from: [...from], into, unsaved: [...unsaved] })),

      progressed(event) {
        // Progress of a change that this view did not start is not its to show.
        if (get().busy) {
          set({ progress: event })
        }
      },

      configChanged(workspace) {
        const { draft } = get()
        if (draft !== null && !isChanged(workspace.config, draft)) {
          set({ ...NO_DRAFT, error: null })
        }
      },

      dismissError: () => set({ error: null }),
      dismissNotice: () => set({ notice: null }),
      reset() {
        loads += 1
        set(INITIAL)
      },
    }
  })
}
