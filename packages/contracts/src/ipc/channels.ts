// This module imports nothing, so the preload bundle can use the channel names without pulling in the schemas.

export const IPC_CHANNELS = {
  appGetInfo: "app:getInfo",
  appGetPreferences: "app:getPreferences",
  appSetPreference: "app:setPreference",
} as const

export const IPC_EVENTS = {
  appThemeChanged: "app:themeChanged",
} as const
