import { spawnSync } from "node:child_process"
import { describe, expect, it } from "vitest"
import { createNodeEnvironment } from "./environment"

describe("node environment", () => {
  it("reports the real time, host, process, and version, and makes random IDs", () => {
    const environment = createNodeEnvironment({ appVersion: "1.2.3" })
    expect(Math.abs(environment.now() - Date.now())).toBeLessThan(5000)
    expect(environment.hostName.length).toBeGreaterThan(0)
    expect(environment.processId).toBe(process.pid)
    expect(environment.appVersion).toBe("1.2.3")
    expect(environment.randomId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(environment.randomId()).not.toBe(environment.randomId())
    expect(() => environment.log("info", "goes nowhere by default")).not.toThrow()
  })

  it("tells a running process from one that has ended", () => {
    const environment = createNodeEnvironment({ appVersion: "1" })
    expect(environment.isProcessAlive(process.pid)).toBe(true)
    expect(environment.isProcessAlive(process.ppid)).toBe(true)
    const ended = spawnSync(process.execPath, ["-e", ""]).pid
    expect(environment.isProcessAlive(ended)).toBe(false)
  })

  it("repeats a callback until it is stopped, and passes log lines on", async () => {
    const lines: string[] = []
    const environment = createNodeEnvironment({
      appVersion: "1",
      log: (level, message) => lines.push(`${level} ${message}`),
    })
    environment.log("warn", "careful")
    expect(lines).toEqual(["warn careful"])
    let calls = 0
    const stop = environment.repeat(5, () => {
      calls += 1
    })
    await new Promise((resolve) => setTimeout(resolve, 60))
    stop()
    const seen = calls
    expect(seen).toBeGreaterThanOrEqual(2)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(calls).toBe(seen)
  })
})
