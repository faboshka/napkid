import {
  type AppInfo,
  err,
  type IpcResult,
  type NapkidApi,
  ok,
  type Preferences,
  type SetPreferenceRequest,
  type ThemeChangedEvent,
  type ThemePreference,
} from "@napkid/contracts"

export interface FakeApiOptions {
  readonly info?: IpcResult<AppInfo>
  readonly theme?: ThemePreference
}

export interface FakeApi {
  readonly api: NapkidApi
  /** Every request passed to `setPreference`, in order. */
  readonly setPreferenceRequests: SetPreferenceRequest[]
  /** Makes the next `setPreference` fail the way a failed write in the main process does. */
  failNextSetPreference(): void
  /** Delivers the event the main process sends when the theme changes outside the page, for example from the menu. */
  emitThemeChanged(theme: ThemePreference): void
  listenerCount(): number
}

/** An in-memory stand-in for the preload API, behaving like the main process behind it. */
export function createFakeApi(options: FakeApiOptions = {}): FakeApi {
  const info = options.info ?? ok({ name: "napkid", version: "9.8.7", platform: "linux" as const })
  let preferences: Preferences = { theme: options.theme ?? "system" }
  let failNext = false
  const listeners = new Set<(event: ThemeChangedEvent) => void>()
  const setPreferenceRequests: SetPreferenceRequest[] = []

  const emitThemeChanged = (theme: ThemePreference): void => {
    preferences = { ...preferences, theme }
    for (const listener of listeners) {
      listener({ theme })
    }
  }

  return {
    setPreferenceRequests,
    failNextSetPreference: () => {
      failNext = true
    },
    emitThemeChanged,
    listenerCount: () => listeners.size,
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
        onThemeChanged: (listener) => {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
      },
    },
  }
}
