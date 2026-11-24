import { describe, expect, it } from "vitest"
import {
  AppInfoSchema,
  appCalls,
  EXTERNAL_LINK_MAX_LENGTH,
  PANEL_WIDTH_MAX,
  PANEL_WIDTH_MIN,
  PreferencesSchema,
  SetPreferenceRequestSchema,
  ThemePreferenceSchema,
} from "./app"
import {
  attachmentCalls,
  configHistoryCalls,
  historyCalls,
  issueCalls,
  lifecycleCalls,
  recoveryCalls,
  tagCalls,
  workspaceCalls,
} from "./calls"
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

  it("accepts a width for the side panel that a panel can have, and no other (spec 12.13)", () => {
    const width = (value: unknown) => SetPreferenceRequestSchema.safeParse({ key: "panelWidth", value }).success
    expect(width(PANEL_WIDTH_MIN)).toBe(true)
    expect(width(640)).toBe(true)
    expect(width(PANEL_WIDTH_MAX)).toBe(true)
    expect(width(PANEL_WIDTH_MIN - 1)).toBe(false)
    expect(width(PANEL_WIDTH_MAX + 1)).toBe(false)
    expect(width(640.5)).toBe(false)
    expect(width("640")).toBe(false)
    expect(width(null)).toBe(false)
    // The value of one preference is not taken for another.
    expect(SetPreferenceRequestSchema.safeParse({ key: "panelWidth", value: "dark" }).success).toBe(false)
    expect(SetPreferenceRequestSchema.safeParse({ key: "theme", value: 640 }).success).toBe(false)
    expect(SetPreferenceRequestSchema.safeParse({ key: "panelWidth", value: 640, extra: true }).success).toBe(false)
  })
})

describe("the preferences the window reads", () => {
  it("hold the theme and the width of the side panel, which is null until the user gave it one", () => {
    expect(PreferencesSchema.parse({ theme: "dark", panelWidth: null })).toEqual({ theme: "dark", panelWidth: null })
    expect(PreferencesSchema.safeParse({ theme: "dark", panelWidth: 640 }).success).toBe(true)
    expect(PreferencesSchema.safeParse({ theme: "dark" }).success).toBe(false)
    expect(PreferencesSchema.safeParse({ theme: "dark", panelWidth: 10 }).success).toBe(false)
    // Where the window is on the screen is the main process's to know.
    expect(PreferencesSchema.safeParse({ theme: "dark", panelWidth: null, window: {} }).success).toBe(false)
  })
})

describe("app.openExternalLink", () => {
  it("takes one address of limited length and answers with what became of it (spec 14.6)", () => {
    const { request, response } = appCalls.openExternalLink
    expect(request.safeParse({ url: "https://example.com/" }).success).toBe(true)
    expect(request.safeParse({ url: "" }).success).toBe(false)
    expect(request.safeParse({ url: `https://example.com/${"a".repeat(EXTERNAL_LINK_MAX_LENGTH)}` }).success).toBe(
      false,
    )
    expect(request.safeParse({ url: "https://example.com/", confirmed: true }).success).toBe(false)
    for (const outcome of ["opened", "copied", "cancelled", "refused"]) {
      expect(response.safeParse({ outcome }).success).toBe(true)
    }
    expect(response.safeParse({ outcome: "navigated" }).success).toBe(false)
  })
})

describe("the close guard", () => {
  it("is switched with a boolean and answered with a boolean (spec 12.9)", () => {
    expect(appCalls.setCloseGuard.request.safeParse({ armed: true }).success).toBe(true)
    expect(appCalls.setCloseGuard.request.safeParse({ armed: "yes" }).success).toBe(false)
    expect(appCalls.answerCloseRequest.request.safeParse({ proceed: false }).success).toBe(true)
    expect(appCalls.answerCloseRequest.request.safeParse({}).success).toBe(false)
  })
})

describe("channels", () => {
  it("are unique across calls and events", () => {
    const names = [...Object.values(IPC_CHANNELS), ...Object.values(IPC_EVENTS)]
    expect(new Set(names).size).toBe(names.length)
  })

  it("gives every call its own channel, and every channel a call with schemas", () => {
    const calls = [
      ...Object.values(appCalls),
      ...Object.values(workspaceCalls),
      ...Object.values(issueCalls),
      ...Object.values(attachmentCalls),
      ...Object.values(historyCalls),
      ...Object.values(lifecycleCalls),
      ...Object.values(configHistoryCalls),
      ...Object.values(tagCalls),
      ...Object.values(recoveryCalls),
    ]
    const channels = calls.map((call) => call.channel)
    expect(channels.sort()).toEqual(Object.values(IPC_CHANNELS).sort())
  })

  it("lets calls without input accept nothing but an absent request", () => {
    expect(appCalls.getInfo.request.safeParse(undefined).success).toBe(true)
    expect(appCalls.getInfo.request.safeParse({ anything: true }).success).toBe(false)
    expect(appCalls.getPreferences.request.safeParse(null).success).toBe(false)
  })
})
