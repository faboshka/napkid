import { describe, expect, it } from "vitest"
import { buildContentSecurityPolicy } from "./content-security-policy"

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split("; ").map((directive) => {
      const [name = "", ...values] = directive.split(" ")
      return [name, values]
    }),
  )
}

describe("release policy", () => {
  const policy = directives(buildContentSecurityPolicy(null))

  it("denies by default and allows scripts, styles, and fonts only from the app itself", () => {
    expect(policy.get("default-src")).toEqual(["'none'"])
    for (const name of ["script-src", "style-src", "font-src"]) {
      expect(policy.get(name)).toEqual(["'self'"])
    }
  })

  it("allows images from the app itself and from the attachment protocol, and from nowhere else (spec 14.4)", () => {
    expect(policy.get("img-src")).toEqual(["'self'", "napkid://attachments"])
    // Nothing but images may come from there: no script, style, font, frame, or connection.
    for (const [name, sources] of policy) {
      if (name !== "img-src") {
        expect(sources, name).not.toContain("napkid://attachments")
      }
    }
  })

  it("INV-11: allows no connection at all", () => {
    expect(policy.get("connect-src")).toEqual(["'none'"])
  })

  it("contains no relaxation and no remote source", () => {
    const text = buildContentSecurityPolicy(null)
    for (const forbidden of ["unsafe-inline", "unsafe-eval", "http:", "https:", "ws:", "data:", "blob:", "*"]) {
      expect(text).not.toContain(forbidden)
    }
  })

  it("forbids base elements, form targets, and being framed", () => {
    expect(policy.get("base-uri")).toEqual(["'none'"])
    expect(policy.get("form-action")).toEqual(["'none'"])
    expect(policy.get("frame-ancestors")).toEqual(["'none'"])
  })
})

describe("development policy", () => {
  const policy = directives(buildContentSecurityPolicy("http://localhost:5173"))

  it("relaxes only what the development server needs", () => {
    expect(policy.get("default-src")).toEqual(["'none'"])
    expect(policy.get("script-src")).toEqual(["'self'", "'unsafe-inline'"])
    expect(policy.get("style-src")).toEqual(["'self'", "'unsafe-inline'"])
    expect(policy.get("connect-src")).toEqual(["'self'", "ws://localhost:5173"])
  })

  it("never allows evaluated code or remote hosts", () => {
    const text = buildContentSecurityPolicy("http://localhost:5173")
    expect(text).not.toContain("unsafe-eval")
    expect(text).not.toContain("https:")
  })
})
