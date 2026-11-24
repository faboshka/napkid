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

/** The narrowest the side panel can be, in pixels (spec 12.4). */
export const PANEL_WIDTH_MIN = 320
/** Wider than any window; a stored width beyond it is not one the app wrote. */
export const PANEL_WIDTH_MAX = 4000
export const PanelWidthSchema = z.number().int().min(PANEL_WIDTH_MIN).max(PANEL_WIDTH_MAX)

/** The application preferences the renderer may read (spec 12.13). They are not workspace data. */
export const PreferencesSchema = z.strictObject({
  theme: ThemePreferenceSchema,
  /** The width the user gave the side panel. `null` until they gave it one. */
  panelWidth: PanelWidthSchema.nullable(),
})
export type Preferences = z.infer<typeof PreferencesSchema>

export const SetPreferenceRequestSchema = z.discriminatedUnion("key", [
  z.strictObject({ key: z.literal("theme"), value: ThemePreferenceSchema }),
  z.strictObject({ key: z.literal("panelWidth"), value: PanelWidthSchema }),
])
export type SetPreferenceRequest = z.infer<typeof SetPreferenceRequestSchema>

export const ThemeChangedEventSchema = z.strictObject({
  theme: ThemePreferenceSchema,
})
export type ThemeChangedEvent = z.infer<typeof ThemeChangedEventSchema>

/** Longer than any address a person would follow; the confirmation has to show all of it (spec 14.6). */
export const EXTERNAL_LINK_MAX_LENGTH = 2000

export const ExternalLinkRequestSchema = z.strictObject({
  url: z.string().min(1).max(EXTERNAL_LINK_MAX_LENGTH),
})
export type ExternalLinkRequest = z.infer<typeof ExternalLinkRequestSchema>

/**
 * What became of a link the user clicked (spec 14.6): handed to the browser after a confirmation,
 * copied instead, cancelled, or refused because napkid does not open links of that kind.
 */
export const ExternalLinkResultSchema = z.strictObject({
  outcome: z.enum(["opened", "copied", "cancelled", "refused"]),
})
export type ExternalLinkResult = z.infer<typeof ExternalLinkResultSchema>

/** Whether the window has to ask before it closes, because something is unsaved (spec 12.9). */
export const CloseGuardRequestSchema = z.strictObject({ armed: z.boolean() })
export type CloseGuardRequest = z.infer<typeof CloseGuardRequestSchema>

/** The answer to a close request: go on closing, or stay open. */
export const CloseAnswerSchema = z.strictObject({ proceed: z.boolean() })
export type CloseAnswer = z.infer<typeof CloseAnswerSchema>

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
  openExternalLink: {
    channel: IPC_CHANNELS.appOpenExternalLink,
    request: ExternalLinkRequestSchema,
    response: ExternalLinkResultSchema,
  },
  setCloseGuard: {
    channel: IPC_CHANNELS.appSetCloseGuard,
    request: CloseGuardRequestSchema,
    response: z.null(),
  },
  answerCloseRequest: {
    channel: IPC_CHANNELS.appAnswerCloseRequest,
    request: CloseAnswerSchema,
    response: z.null(),
  },
} as const satisfies Record<string, IpcCall<unknown, unknown>>
