import { describe, expect, it } from "vitest"
import { NODE_MAJOR, nodeProblem } from "./node-version.ts"

describe("the Node.js the program runs under (spec 5.1)", () => {
  it("is the line the repository pins, and anything newer", () => {
    expect(NODE_MAJOR).toBe(24)
    expect(nodeProblem("24.0.0")).toBeNull()
    expect(nodeProblem("24.15.0")).toBeNull()
    expect(nodeProblem("25.1.0")).toBeNull()
    expect(nodeProblem("100.0.0")).toBeNull()
    // The one this test runs under: importing the file has not ended the process.
    expect(nodeProblem(process.versions.node)).toBeNull()
  })

  it("says what is needed and what is there, for an older one and for one it cannot read", () => {
    expect(nodeProblem("23.11.1")).toBe("napkid-migrate needs Node.js 24 or newer. This is Node.js 23.11.1.")
    expect(nodeProblem("18.20.4")).toBe("napkid-migrate needs Node.js 24 or newer. This is Node.js 18.20.4.")
    expect(nodeProblem("2.4.0")).toBe("napkid-migrate needs Node.js 24 or newer. This is Node.js 2.4.0.")
    expect(nodeProblem("unknown")).toBe("napkid-migrate needs Node.js 24 or newer. This is Node.js unknown.")
  })
})
