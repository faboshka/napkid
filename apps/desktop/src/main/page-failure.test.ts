import { describe, expect, it } from "vitest"
import { pageFailureEntry } from "./page-failure"

describe("the log entry of a page that failed while it was drawn (spec 12.15)", () => {
  it("says the kind of error, where it was thrown, and the components around it", () => {
    expect(
      pageFailureEntry({
        name: "TypeError",
        stack: ["at Card (app://napkid/assets/index.js:10:20)", "at renderWithHooks"],
        components: ["at Card", "at Column", "at Board"],
      }),
    ).toBe(
      [
        "The page failed while it was drawn: TypeError",
        "thrown:",
        "  at Card (app://napkid/assets/index.js:10:20)",
        "  at renderWithHooks",
        "components:",
        "  at Card",
        "  at Column",
        "  at Board",
      ].join("\n"),
    )
  })

  it("says so where a part is not known", () => {
    expect(pageFailureEntry({ name: "Error", stack: [], components: [] })).toBe(
      "The page failed while it was drawn: Error\nthrown: not known\ncomponents: not known",
    )
  })
})
