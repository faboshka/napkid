import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { pause } from "./pause.ts"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/** Whether a promise is settled by now, without waiting for it. */
async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false
  void promise.then(() => {
    done = true
  })
  await vi.advanceTimersByTimeAsync(0)
  return done
}

describe("a pause (spec 8.5, 22.4)", () => {
  it("lasts as long as it is asked to", async () => {
    const waiting = pause(60_000, new AbortController().signal)
    await vi.advanceTimersByTimeAsync(59_999)
    expect(await settled(waiting)).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await settled(waiting)).toBe(true)
  })

  it("ends at once when the run is ended, and leaves no timer and no listener behind", async () => {
    const controller = new AbortController()
    const listeners = vi.spyOn(controller.signal, "removeEventListener")
    const waiting = pause(240_000, controller.signal)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await settled(waiting)).toBe(false)
    controller.abort()
    expect(await settled(waiting)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    expect(listeners).toHaveBeenCalledWith("abort", expect.any(Function))
  })

  it("does not begin for a run that is ended already", async () => {
    const controller = new AbortController()
    controller.abort()
    expect(await settled(pause(60_000, controller.signal))).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("lets go of the signal when it ends by itself", async () => {
    const controller = new AbortController()
    const listeners = vi.spyOn(controller.signal, "removeEventListener")
    const waiting = pause(10, controller.signal)
    await vi.advanceTimersByTimeAsync(10)
    expect(await settled(waiting)).toBe(true)
    expect(listeners).toHaveBeenCalledTimes(1)
  })
})
