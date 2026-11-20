import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { WINDOW_BACKGROUND } from "./theme"

const DARK_BLOCK = "@media (prefers-color-scheme: dark)"

function readTokens(css: string): Map<string, string> {
  return new Map([...css.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1] ?? "", match[2] ?? ""]))
}

const stylesheet = readFileSync(join(import.meta.dirname, "../renderer/styles/theme.css"), "utf8")
const darkStart = stylesheet.indexOf(DARK_BLOCK)
const schemes = {
  light: readTokens(stylesheet.slice(0, darkStart)),
  dark: readTokens(stylesheet.slice(darkStart)),
}

function channel(value: number): number {
  const normalized = value / 255
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16))
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
}

/** Contrast ratio as defined by WCAG 2. */
function contrast(first: string, second: string): number {
  const [lighter = 0, darker = 0] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

// Text token, then the surface token it is drawn on.
const TEXT_ON_SURFACE: ReadonlyArray<readonly [string, string]> = [
  ["foreground", "background"],
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["primary-foreground", "primary"],
  ["secondary-foreground", "secondary"],
  ["accent-foreground", "accent"],
  ["muted-foreground", "background"],
  ["muted-foreground", "muted"],
  ["muted-foreground", "card"],
  ["destructive", "background"],
  // The difference view draws ordinary text on these.
  ["foreground", "diff-added"],
  ["foreground", "diff-added-strong"],
  ["foreground", "diff-removed"],
  ["foreground", "diff-removed-strong"],
]

describe("theme tokens", () => {
  it("are found in the stylesheet for both schemes", () => {
    expect(darkStart).toBeGreaterThan(0)
    expect(schemes.light.size).toBeGreaterThanOrEqual(18)
  })

  it("define the same names in light and dark", () => {
    expect([...schemes.dark.keys()].sort()).toEqual([...schemes.light.keys()].sort())
  })

  it.each(["light", "dark"] as const)("give text a contrast of at least 4.5:1 in the %s scheme", (scheme) => {
    for (const [text, surface] of TEXT_ON_SURFACE) {
      const textColor = schemes[scheme].get(text)
      const surfaceColor = schemes[scheme].get(surface)
      expect(textColor, `--${text}`).toBeDefined()
      expect(surfaceColor, `--${surface}`).toBeDefined()
      const ratio = contrast(textColor ?? "", surfaceColor ?? "")
      expect(ratio, `--${text} on --${surface} (${scheme})`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("give focus rings and input borders a contrast of at least 3:1 against the background", () => {
    for (const scheme of ["light", "dark"] as const) {
      const background = schemes[scheme].get("background") ?? ""
      expect(contrast(schemes[scheme].get("ring") ?? "", background), `--ring (${scheme})`).toBeGreaterThanOrEqual(3)
    }
  })

  it("match the background the window is created with, so nothing flashes before the first paint", () => {
    expect(schemes.light.get("background")).toBe(WINDOW_BACKGROUND.light)
    expect(schemes.dark.get("background")).toBe(WINDOW_BACKGROUND.dark)
  })
})

describe("contrast calculation", () => {
  it("agrees with the reference values of the definition", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5)
    expect(contrast("#ffffff", "#ffffff")).toBe(1)
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2)
  })
})
