import {
  type AppInfo,
  err,
  type IpcError,
  type IpcResult,
  type NapkidApi,
  type ThemePreference,
} from "@napkid/contracts"
import { createStore, type StoreApi } from "zustand/vanilla"

export interface AppState {
  /** null until the main process has answered. */
  readonly info: AppInfo | null
  /** A projection of the application preference; the main process owns the stored value. */
  readonly theme: ThemePreference | null
  /** The most recent failure. It stays until an operation succeeds, so it cannot go unnoticed (INV-13). */
  readonly error: IpcError | null
  readonly load: () => Promise<void>
  readonly setTheme: (theme: ThemePreference) => Promise<void>
  readonly themeChanged: (theme: ThemePreference) => void
}

export type AppStore = StoreApi<AppState>

// A call that fails to reach the main process at all rejects instead of returning an envelope.
async function settle<T>(call: Promise<IpcResult<T>>): Promise<IpcResult<T>> {
  try {
    return await call
  } catch {
    return err("INTERNAL_ERROR", "The application did not answer.")
  }
}

export function createAppStore(api: NapkidApi): AppStore {
  return createStore<AppState>()((set) => ({
    info: null,
    theme: null,
    error: null,

    async load() {
      const [info, preferences] = await Promise.all([settle(api.app.getInfo()), settle(api.app.getPreferences())])
      if (info.ok) {
        set({ info: info.data })
      }
      if (preferences.ok) {
        set({ theme: preferences.data.theme })
      }
      const failure = [info, preferences].find((result) => !result.ok)
      set({ error: failure !== undefined && !failure.ok ? failure.error : null })
    },

    async setTheme(theme) {
      const result = await settle(api.app.setPreference({ key: "theme", value: theme }))
      // The selection moves only once the main process has stored the choice.
      set(result.ok ? { theme: result.data.theme, error: null } : { error: result.error })
    },

    themeChanged(theme) {
      set({ theme })
    },
  }))
}
