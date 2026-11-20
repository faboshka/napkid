import { describe, expect, it } from "vitest"
import { AppInfoSchema, appCalls, SetPreferenceRequestSchema, ThemePreferenceSchema } from "./app"
import { issueCalls, workspaceCalls } from "./calls"
import { IPC_CHANNELS, IPC_EVENTS } from "./ipc/channels"

describe("app.getInfo response", () => {
  it("accepts name, version, and a supported platform", () => {
    expect(AppInfoSchema.safeParse({ name: "napkid", version: "1.2.3", platform: "win32" }).success).toBe(true)
  })

  it("rejects an unsupported platform", () => {
    expect(AppInfoSchema.safeParse({ name: "napkid", version: "1.2.3", platform: "freebsd" }).success).toBe(false)
  })

  it("rejects keys the contract does not name, so nothing extra can leak to the renderer", () => {
    const withPath = { name: "napkid", version: "1.2.3", platform: "linux", userDataPath: "/home/someone" }
    expect(AppInfoSchema.safeParse(withPath).success).toBe(false)
  })
})

describe("theme preference", () => {
  it("allows exactly light, dark, and system", () => {
    expect(ThemePreferenceSchema.options).toEqual(["light", "dark", "system"])
  })
})

describe("app.setPreference request", () => {
  it("accepts a theme change", () => {
    expect(SetPreferenceRequestSchema.safeParse({ key: "theme", value: "dark" }).success).toBe(true)
  })

  it("rejects an unknown preference, an unknown theme, and extra keys", () => {
    expect(SetPreferenceRequestSchema.safeParse({ key: "fontSize", value: 12 }).success).toBe(false)
    expect(SetPreferenceRequestSchema.safeParse({ key: "theme", value: "purple" }).success).toBe(false)
    expect(SetPreferenceRequestSchema.safeParse({ key: "theme", value: "dark", extra: true }).success).toBe(false)
  })
})

describe("channels", () => {
  it("are unique across calls and events", () => {
    const names = [...Object.values(IPC_CHANNELS), ...Object.values(IPC_EVENTS)]
    expect(new Set(names).size).toBe(names.length)
  })

  it("gives every call its own channel, and every channel a call with schemas", () => {
    const calls = [...Object.values(appCalls), ...Object.values(workspaceCalls), ...Object.values(issueCalls)]
    const channels = calls.map((call) => call.channel)
    expect(channels.sort()).toEqual(Object.values(IPC_CHANNELS).sort())
  })

  it("lets calls without input accept nothing but an absent request", () => {
    expect(appCalls.getInfo.request.safeParse(undefined).success).toBe(true)
    expect(appCalls.getInfo.request.safeParse({ anything: true }).success).toBe(false)
    expect(appCalls.getPreferences.request.safeParse(null).success).toBe(false)
  })
})
