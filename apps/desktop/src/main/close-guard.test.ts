import { describe, expect, it } from "vitest"
import { createCloseGuard } from "./close-guard"

function harness() {
  const calls: string[] = []
  const guard = createCloseGuard({
    requestClose: () => calls.push("ask"),
    closeWindow: () => calls.push("close"),
  })
  return { guard, calls }
}

describe("close guard (spec 12.9)", () => {
  it("lets the window close when nothing is unsaved", () => {
    const { guard, calls } = harness()
    expect(guard.intercept()).toBe(false)
    guard.arm(true)
    guard.arm(false)
    expect(guard.intercept()).toBe(false)
    expect(calls).toEqual([])
  })

  it("holds the close back and asks the window, once, while something is unsaved", () => {
    const { guard, calls } = harness()
    guard.arm(true)
    expect(guard.intercept()).toBe(true)
    // The user presses the close button again while the question is open.
    expect(guard.intercept()).toBe(true)
    expect(calls).toEqual(["ask"])
  })

  it("closes the window when the answer is to go on, and lets that close through", () => {
    const { guard, calls } = harness()
    guard.arm(true)
    guard.intercept()
    guard.answer(true)
    expect(calls).toEqual(["ask", "close"])
    expect(guard.intercept()).toBe(false)
  })

  it("stays open when the answer is to cancel, and asks again at the next attempt", () => {
    const { guard, calls } = harness()
    guard.arm(true)
    guard.intercept()
    guard.answer(false)
    expect(calls).toEqual(["ask"])
    expect(guard.intercept()).toBe(true)
    expect(calls).toEqual(["ask", "ask"])
  })

  it("ignores an answer nobody asked for", () => {
    const { guard, calls } = harness()
    guard.arm(true)
    guard.answer(true)
    expect(calls).toEqual([])
    expect(guard.intercept()).toBe(true)
  })

  it("never traps the user: a page that reloads or dies while it is asked switches the guard off", () => {
    const { guard, calls } = harness()
    guard.arm(true)
    guard.intercept()
    guard.reset()
    expect(guard.intercept()).toBe(false)
    // A late answer from the page that is gone does nothing.
    guard.answer(true)
    expect(calls).toEqual(["ask"])
  })

  it("starts over after a reset", () => {
    const { guard, calls } = harness()
    guard.arm(true)
    guard.intercept()
    guard.answer(true)
    guard.reset()
    guard.arm(true)
    expect(guard.intercept()).toBe(true)
    expect(calls).toEqual(["ask", "close", "ask"])
  })
})
