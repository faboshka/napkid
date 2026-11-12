import { describe, expect, it } from "vitest"
import { APP_ENTRY_URL, isAppContentUrl } from "./app-origin"

const DEV_SERVER = "http://localhost:5173"

describe("isAppContentUrl", () => {
  it("accepts the app protocol", () => {
    expect(isAppContentUrl(APP_ENTRY_URL, null)).toBe(true)
    expect(isAppContentUrl("napkid://app/assets/index.js", null)).toBe(true)
  })

  it("rejects other hosts on the app scheme, other schemes, and text that is not a URL", () => {
    for (const url of [
      "napkid://evil/index.html",
      "napkid://app.evil/index.html",
      "napkid://app@evil/index.html",
      "https://app/index.html",
      "file:///index.html",
      "https://example.com/",
      "about:blank",
      "",
      "not a url",
    ]) {
      expect(isAppContentUrl(url, null)).toBe(false)
    }
  })

  it("rejects the development server unless one is given", () => {
    expect(isAppContentUrl("http://localhost:5173/src/main.tsx", null)).toBe(false)
  })

  it("accepts the given development server and its WebSocket, and nothing else on that machine", () => {
    expect(isAppContentUrl("http://localhost:5173/src/main.tsx", DEV_SERVER)).toBe(true)
    expect(isAppContentUrl("ws://localhost:5173/", DEV_SERVER)).toBe(true)
    expect(isAppContentUrl("http://localhost:9999/", DEV_SERVER)).toBe(false)
    expect(isAppContentUrl("https://localhost:5173/", DEV_SERVER)).toBe(false)
    expect(isAppContentUrl("http://localhost.example.com:5173/", DEV_SERVER)).toBe(false)
  })
})
