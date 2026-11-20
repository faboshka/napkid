import { describe, expect, it } from "vitest"
import { type ExternalLinkDependencies, openExternalLink, refusalFor } from "./external-links"

function harness(answer: string | null) {
  const asked: Array<{ message: string; detail: string; buttons: readonly string[]; cancel: number }> = []
  const opened: string[] = []
  const copied: string[] = []
  const dependencies: ExternalLinkDependencies = {
    ask: async (question) => {
      asked.push(question)
      return answer === null ? question.cancel : question.buttons.indexOf(answer)
    },
    open: async (url) => {
      opened.push(url)
    },
    copy: (text) => {
      copied.push(text)
    },
  }
  return { dependencies, asked, opened, copied }
}

describe("external links (spec 14.6, 18.6)", () => {
  it("opens an https link only after the user has seen the whole address and agreed", async () => {
    const { dependencies, asked, opened } = harness("Open Link")
    const result = await openExternalLink("https://example.com/a path?q=1#part", dependencies)

    expect(result).toEqual({ ok: true, data: { outcome: "opened" } })
    expect(asked).toHaveLength(1)
    expect(asked[0]?.detail).toBe("https://example.com/a%20path?q=1#part")
    expect(opened).toEqual(["https://example.com/a%20path?q=1#part"])
  })

  it("opens nothing when the user cancels, closes the question, or copies the address instead", async () => {
    for (const answer of ["Cancel", null]) {
      const { dependencies, opened, copied } = harness(answer)
      expect(await openExternalLink("https://example.com/", dependencies)).toEqual({
        ok: true,
        data: { outcome: "cancelled" },
      })
      expect(opened).toEqual([])
      expect(copied).toEqual([])
    }
    const { dependencies, opened, copied } = harness("Copy Link")
    expect(await openExternalLink("https://example.com/", dependencies)).toEqual({
      ok: true,
      data: { outcome: "copied" },
    })
    expect(opened).toEqual([])
    expect(copied).toEqual(["https://example.com/"])
  })

  it("makes cancelling the answer that Escape gives", async () => {
    const { dependencies, asked } = harness(null)
    await openExternalLink("https://example.com/", dependencies)
    expect(asked[0]?.buttons[asked[0]?.cancel ?? -1]).toBe("Cancel")
  })

  it("never opens another scheme, whatever the user answers; the address can be copied", async () => {
    const addresses = [
      "http://example.com/",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "mailto:someone@example.com",
      "napkid://app/index.html",
      "smb://server/share",
      "HTTP://EXAMPLE.COM/",
    ]
    for (const address of addresses) {
      for (const answer of ["Open Link", "Close", null]) {
        const { dependencies, asked, opened } = harness(answer)
        expect(await openExternalLink(address, dependencies), address).toEqual({
          ok: true,
          data: { outcome: "refused" },
        })
        expect(opened, address).toEqual([])
        expect(asked[0]?.buttons, address).toEqual(["Copy Link", "Close"])
      }
      const { dependencies, opened, copied } = harness("Copy Link")
      expect(await openExternalLink(address, dependencies), address).toEqual({ ok: true, data: { outcome: "copied" } })
      expect(opened, address).toEqual([])
      expect(copied, address).toHaveLength(1)
    }
  })

  it("refuses text that is not a complete address, and shows it as it came", async () => {
    for (const text of ["example.com", "/relative/path", "#heading", "https://", "not a link"]) {
      const { dependencies, asked, opened } = harness("Open Link")
      expect(await openExternalLink(text, dependencies), text).toEqual({ ok: true, data: { outcome: "refused" } })
      expect(opened, text).toEqual([])
      expect(asked[0]?.detail, text).toContain(text)
    }
  })

  it("refuses an https address that carries a user name, the usual disguise for another site", async () => {
    const { dependencies, asked, opened } = harness("Open Link")
    const result = await openExternalLink("https://example.com@evil.example/login", dependencies)
    expect(result).toEqual({ ok: true, data: { outcome: "refused" } })
    expect(opened).toEqual([])
    expect(asked[0]?.detail).toContain("https://example.com@evil.example/login")
  })

  it("shows an international host name the way the browser will resolve it", async () => {
    const { dependencies, asked, opened } = harness("Open Link")
    // A Cyrillic letter that looks like the Latin "a".
    await openExternalLink(`https://ex${String.fromCodePoint(0x430)}mple.com/`, dependencies)
    expect(asked[0]?.detail).toMatch(/^https:\/\/xn--/)
    expect(opened[0]).toBe(asked[0]?.detail)
  })

  it("reports a link that the system could not open", async () => {
    const { dependencies } = harness("Open Link")
    const result = await openExternalLink("https://example.com/", {
      ...dependencies,
      open: async () => {
        throw new Error("no browser")
      },
    })
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } })
  })

  it("names the reason for a refusal", () => {
    expect(refusalFor(URL.parse("https://example.com/"))).toBeNull()
    expect(refusalFor(URL.parse("http://example.com/"))).toContain("https")
    expect(refusalFor(null)).toContain("not a complete web address")
    expect(refusalFor(URL.parse("https://name:word@example.com/"))).toContain("user name")
  })
})
