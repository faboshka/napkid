export type { NapkidApi, Unsubscribe } from "./api"
export {
  type AppInfo,
  AppInfoSchema,
  appCalls,
  type Preferences,
  PreferencesSchema,
  type SetPreferenceRequest,
  SetPreferenceRequestSchema,
  type ThemeChangedEvent,
  ThemeChangedEventSchema,
  type ThemePreference,
  ThemePreferenceSchema,
} from "./app"
export { ERROR_CODES, type ErrorCode, ErrorCodeSchema } from "./errors"
export type { IpcCall } from "./ipc/call"
export { IPC_CHANNELS, IPC_EVENTS } from "./ipc/channels"
export { err, type IpcError, IpcErrorSchema, type IpcResult, ok } from "./ipc/result"
