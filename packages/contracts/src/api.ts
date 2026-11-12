import type { AppInfo, Preferences, SetPreferenceRequest, ThemeChangedEvent } from "./app"
import type { IpcResult } from "./ipc/result"

export type Unsubscribe = () => void

/** Everything the preload script exposes to the renderer as `window.napkid` (spec 4.2). */
export interface NapkidApi {
  readonly app: {
    getInfo(): Promise<IpcResult<AppInfo>>
    getPreferences(): Promise<IpcResult<Preferences>>
    setPreference(request: SetPreferenceRequest): Promise<IpcResult<Preferences>>
    onThemeChanged(listener: (event: ThemeChangedEvent) => void): Unsubscribe
  }
}
