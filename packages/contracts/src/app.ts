import { z } from "zod"
import type { IpcCall } from "./ipc/call"
import { IPC_CHANNELS } from "./ipc/channels"

export const ThemePreferenceSchema = z.enum(["light", "dark", "system"])
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>

export const AppInfoSchema = z.strictObject({
  name: z.string(),
  version: z.string(),
  platform: z.enum(["win32", "darwin", "linux"]),
})
export type AppInfo = z.infer<typeof AppInfoSchema>

/** The application preferences the renderer may read (spec 12.13). They are not workspace data. */
export const PreferencesSchema = z.strictObject({
  theme: ThemePreferenceSchema,
})
export type Preferences = z.infer<typeof PreferencesSchema>

export const SetPreferenceRequestSchema = z.strictObject({
  key: z.literal("theme"),
  value: ThemePreferenceSchema,
})
export type SetPreferenceRequest = z.infer<typeof SetPreferenceRequestSchema>

export const ThemeChangedEventSchema = z.strictObject({
  theme: ThemePreferenceSchema,
})
export type ThemeChangedEvent = z.infer<typeof ThemeChangedEventSchema>

export const appCalls = {
  getInfo: {
    channel: IPC_CHANNELS.appGetInfo,
    request: z.undefined(),
    response: AppInfoSchema,
  },
  getPreferences: {
    channel: IPC_CHANNELS.appGetPreferences,
    request: z.undefined(),
    response: PreferencesSchema,
  },
  setPreference: {
    channel: IPC_CHANNELS.appSetPreference,
    request: SetPreferenceRequestSchema,
    response: PreferencesSchema,
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>
