import { err, type IpcCall, ok } from "@napkid/contracts"
import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { createIpcHandler, type IpcHandlerOptions, isTrustedSender } from "./ipc-handler"

interface Echo {
  text: string
}

const echoCall: IpcCall<Echo, Echo> = {
  channel: "test:echo",
  request: z.strictObject({ text: z.string() }),
  response: z.strictObject({ text: z.string() }),
}

function echoHandler(handle: IpcHandlerOptions<Echo, Echo>["handle"] = (request) => ok({ text: request.text })) {
  const reportInternalError = vi.fn<(channel: string, error: unknown) => void>()
  return { handler: createIpcHandler({ call: echoCall, handle, reportInternalError }), reportInternalError }
}

describe("createIpcHandler", () => {
  it("returns the handler's data in a success envelope", async () => {
    const { handler } = echoHandler()
    await expect(handler(true, [{ text: "hello" }])).resolves.toEqual({ ok: true, data: { text: "hello" } })
  })

  it("rejects a request that does not come from a trusted sender, before looking at it", async () => {
    const handle = vi.fn(() => ok({ text: "never" }))
    const { handler } = echoHandler(handle)
    const result = await handler(false, [{ text: "hello" }])
    expect(result).toMatchObject({ ok: false, error: { code: "PERMISSION_DENIED" } })
    expect(handle).not.toHaveBeenCalled()
  })

  it("rejects invalid input with VALIDATION_ERROR and never calls the handler", async () => {
    const handle = vi.fn(() => ok({ text: "never" }))
    const { handler } = echoHandler(handle)
    for (const args of [[], [undefined], [null], ["hello"], [{ text: 42 }], [{ text: "a", extra: true }], [{}]]) {
      const result = await handler(true, args)
      expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } })
    }
    expect(handle).not.toHaveBeenCalled()
  })

  it("says which field is wrong", async () => {
    const { handler } = echoHandler()
    const result = await handler(true, [{ text: 42 }])
    expect(result).toMatchObject({ ok: false, error: { details: [{ path: "text" }] } })
  })

  it("rejects more than one argument", async () => {
    const { handler } = echoHandler()
    const result = await handler(true, [{ text: "a" }, { text: "b" }])
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } })
  })

  it("passes a failure envelope from the handler through unchanged", async () => {
    const { handler } = echoHandler(() => err("ISSUE_NOT_FOUND", "Issue 7 does not exist."))
    await expect(handler(true, [{ text: "x" }])).resolves.toEqual({
      ok: false,
      error: { code: "ISSUE_NOT_FOUND", message: "Issue 7 does not exist." },
    })
  })

  it("turns a thrown error into INTERNAL_ERROR without leaking it, and reports it", async () => {
    const failure = new Error("ENOENT: /home/someone/secret/path")
    const { handler, reportInternalError } = echoHandler(() => {
      throw failure
    })
    const result = await handler(true, [{ text: "x" }])
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } })
    expect(JSON.stringify(result)).not.toContain("secret")
    expect(reportInternalError).toHaveBeenCalledWith("test:echo", failure)
  })

  it("turns a rejected promise into INTERNAL_ERROR as well", async () => {
    const { handler, reportInternalError } = echoHandler(() => Promise.reject(new Error("boom")))
    await expect(handler(true, [{ text: "x" }])).resolves.toMatchObject({
      ok: false,
      error: { code: "INTERNAL_ERROR" },
    })
    expect(reportInternalError).toHaveBeenCalledOnce()
  })

  it("refuses to send a response that breaks the contract", async () => {
    // The assertion hides the extra key from the compiler, the way a careless handler could.
    const leaky = () => ok({ text: "x", absolutePath: "/home/someone/workspace" } as Echo)
    const { handler, reportInternalError } = echoHandler(leaky)
    const result = await handler(true, [{ text: "x" }])
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_ERROR" } })
    expect(JSON.stringify(result)).not.toContain("workspace")
    expect(reportInternalError).toHaveBeenCalledOnce()
  })
})

describe("isTrustedSender", () => {
  const isAppContent = (url: string) => url.startsWith("napkid://app/")
  const trusted = { isMainWindow: true, isTopFrame: true, frameUrl: "napkid://app/index.html" }

  it("trusts the top frame of the main window showing the app", () => {
    expect(isTrustedSender(trusted, isAppContent)).toBe(true)
  })

  it("distrusts a missing frame, another window, a child frame, and foreign content", () => {
    expect(isTrustedSender(null, isAppContent)).toBe(false)
    expect(isTrustedSender({ ...trusted, isMainWindow: false }, isAppContent)).toBe(false)
    expect(isTrustedSender({ ...trusted, isTopFrame: false }, isAppContent)).toBe(false)
    expect(isTrustedSender({ ...trusted, frameUrl: "https://example.com/" }, isAppContent)).toBe(false)
  })
})
