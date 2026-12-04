import type { AppInfo, IpcError, NapkidApi, ThemePreference, UpdatesOrder } from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"
import { settle } from "@/lib/settle"

export interface AppState {
  /** null until the main process has answered. */
  readonly info: AppInfo | null
  /** A projection of the application preference; the main process owns the stored value. */
  readonly theme: ThemePreference | null
  /**
   * The order an issue view starts with (spec 12.5). Until the main process has answered it is the
   * order the file has, which is also the one that is preferred when nothing was chosen.
   */
  readonly updatesOrder: UpdatesOrder
  /** The most recent failure. It stays until an operation succeeds, so it cannot go unnoticed (INV-13). */
  readonly error: IpcError | null
  readonly load: () => Promise<void>
  readonly setTheme: (theme: ThemePreference) => Promise<void>
  readonly setUpdatesOrder: (order: UpdatesOrder) => Promise<void>
  readonly themeChanged: (theme: ThemePreference) => void
}

export type AppStore = StoreApi<AppState>

export function createAppStore(api: NapkidApi): AppStore {
  return createStore<AppState>()((set) => ({
    info: null,
    theme: null,
    updatesOrder: "oldest-first",
    error: null,

    async load() {
      const [info, preferences] = await Promise.all([settle(api.app.getInfo()), settle(api.app.getPreferences())])
      if (info.ok) {
        set({ info: info.data })
      }
      if (preferences.ok) {
        set({ theme: preferences.data.theme, updatesOrder: preferences.data.updatesOrder })
      }
      const failure = [info, preferences].find((result) => !result.ok)
      set({ error: failure !== undefined && !failure.ok ? failure.error : null })
    },

    async setTheme(theme) {
      const result = await settle(api.app.setPreference({ key: "theme", value: theme }))
      // The selection moves only once the main process has stored the choice.
      set(result.ok ? { theme: result.data.theme, error: null } : { error: result.error })
    },

    async setUpdatesOrder(order) {
      const result = await settle(api.app.setPreference({ key: "updatesOrder", value: order }))
      set(result.ok ? { updatesOrder: result.data.updatesOrder, error: null } : { error: result.error })
    },

    themeChanged(theme) {
      set({ theme })
    },
  }))
}
