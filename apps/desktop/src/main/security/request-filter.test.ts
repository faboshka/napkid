import { describe, expect, it } from "vitest"
import { isAllowedRequestUrl, type RequestPolicy } from "./request-filter"

const RELEASE: RequestPolicy = { devServerUrl: null, allowDevTools: false }
const DEVELOPMENT: RequestPolicy = { devServerUrl: "http://localhost:5173", allowDevTools: true }

const OUTBOUND = [
  "https://example.com/",
  "http://example.com/image.png",
  "wss://example.com/socket",
  "ws://example.com/socket",
  "ftp://example.com/file",
  "https://update.electronjs.org/",
  "https://redirector.gvt1.com/edgedl/chrome/dict/en-us.bdic",
  "http://127.0.0.1:8080/",
  "http://localhost:5173/",
  "file:///etc/passwd",
]

describe("request filter", () => {
  it("INV-11: a release build allows the app's own content and nothing else", () => {
    expect(isAllowedRequestUrl("napkid://app/index.html", RELEASE)).toBe(true)
    // Attachment images are the app's own content too: files of the open workspace, served by the app.
    expect(isAllowedRequestUrl("napkid://attachments/ws/1/a.png", RELEASE)).toBe(true)
    expect(isAllowedRequestUrl("napkid://elsewhere/ws/1/a.png", RELEASE)).toBe(false)
    for (const url of [...OUTBOUND, "devtools://devtools/bundled/inspector.html"]) {
      expect(isAllowedRequestUrl(url, RELEASE)).toBe(false)
    }
  })

  it("INV-11: a development build adds only its development server and the developer tools", () => {
    expect(isAllowedRequestUrl("napkid://app/index.html", DEVELOPMENT)).toBe(true)
    expect(isAllowedRequestUrl("http://localhost:5173/src/main.tsx", DEVELOPMENT)).toBe(true)
    expect(isAllowedRequestUrl("ws://localhost:5173/", DEVELOPMENT)).toBe(true)
    expect(isAllowedRequestUrl("devtools://devtools/bundled/inspector.html", DEVELOPMENT)).toBe(true)
    for (const url of OUTBOUND.filter((candidate) => candidate !== "http://localhost:5173/")) {
      expect(isAllowedRequestUrl(url, DEVELOPMENT)).toBe(false)
    }
  })

  it("cancels what cannot be parsed", () => {
    expect(isAllowedRequestUrl("", RELEASE)).toBe(false)
    expect(isAllowedRequestUrl("not a url", DEVELOPMENT)).toBe(false)
  })
})
