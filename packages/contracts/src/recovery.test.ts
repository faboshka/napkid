import { describe, expect, it } from "vitest"
import { InterruptedChangeSchema, SET_ASIDE_PATH } from "./recovery"

describe("an interrupted change (spec 10.5)", () => {
  const change = {
    id: "0f6b7c1e",
    operation: "Change issue 1",
    reason: "unexpected-state",
    path: "000001.md",
    message: "It was changed by something else.",
    paths: ["000001.md", ".napkid/history/000001/000002.md"],
    preservedIn: ".napkid/recovery/transactions/0f6b7c1e",
  }

  it("says what the change was, what stopped it, which files it touches, and where its content is kept", () => {
    expect(InterruptedChangeSchema.parse(change)).toEqual(change)
    for (const reason of ["blocked", "unexpected-state", "unreadable-journal"]) {
      expect(InterruptedChangeSchema.safeParse({ ...change, reason }).success).toBe(true)
    }
    // A record that cannot be read names no files.
    expect(InterruptedChangeSchema.safeParse({ ...change, operation: "unknown", paths: [] }).success).toBe(true)
  })

  it("is refused when a part is missing, of another kind, or more than was agreed", () => {
    for (const key of Object.keys(change)) {
      const without = Object.fromEntries(Object.entries(change).filter(([name]) => name !== key))
      expect(InterruptedChangeSchema.safeParse(without).success, key).toBe(false)
    }
    expect(InterruptedChangeSchema.safeParse({ ...change, reason: "something-else" }).success).toBe(false)
    expect(InterruptedChangeSchema.safeParse({ ...change, id: "" }).success).toBe(false)
    expect(InterruptedChangeSchema.safeParse({ ...change, paths: "000001.md" }).success).toBe(false)
    expect(InterruptedChangeSchema.safeParse({ ...change, root: "/home/someone/alpha" }).success).toBe(false)
    expect(InterruptedChangeSchema.safeParse({ id: "0f6b7c1e" }).success).toBe(false)
  })

  it("is set aside below the recovery folder of the workspace", () => {
    expect(SET_ASIDE_PATH).toBe(".napkid/recovery/set-aside")
  })
})
