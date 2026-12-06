import {
  type IpcResult,
  PAGE_FAILURE_MAX_LINE_LENGTH,
  PAGE_FAILURE_MAX_LINES,
  type PageFailureReport,
  PageFailureReportSchema,
} from "@napkid/contracts"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useLayoutEffect } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PageFailureBoundary, pageFailureReport } from "./PageFailure"

/** A part of the page that fails while it is drawn, the way a defect does. */
function Failing({ thrown }: { thrown: unknown }): never {
  throw thrown
}

type Report = (failure: PageFailureReport) => Promise<IpcResult<null>>
const LOGGED: IpcResult<null> = { ok: true, data: null }
const LOG_SENTENCE = "Where in the app it failed is written to the log."

/** A part that fails when what was drawn is put on the page: several of them fail in the one draw. */
function FailingOnceDrawn({ thrown }: { thrown: unknown }): null {
  useLayoutEffect(() => {
    throw thrown
  }, [thrown])
  return null
}

function shown(
  children: React.ReactNode,
  closeWorkspace: () => Promise<unknown> = async () => undefined,
  onReport: Report = async () => LOGGED,
) {
  const reload = vi.fn()
  const close = vi.fn(closeWorkspace)
  const report = vi.fn(onReport)
  render(
    <PageFailureBoundary reload={reload} closeWorkspace={close} report={report}>
      {children}
    </PageFailureBoundary>,
  )
  return { reload, close, report }
}

describe("a page that fails while it is drawn (spec 12.15)", () => {
  // React reports what a boundary caught on the console as well. That is what it does, not a fault of the test.
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("shows what it holds, and nothing of its own, while nothing fails", () => {
    const { reload, close, report } = shown(<p>The board</p>)
    expect(screen.getByText("The board")).toBeVisible()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(report).not.toHaveBeenCalled()
  })

  it("INV-13: says that the window could not be shown, what failed, and that no file is affected", () => {
    shown(
      <section>
        <p>The board</p>
        <Failing thrown={new RangeError("Maximum update depth exceeded")} />
      </section>,
    )
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("napkid could not show this window")
    expect(alert).toHaveTextContent("The files of your workspace are not affected")
    expect(alert).toHaveTextContent("RangeError: Maximum update depth exceeded")
    // Nothing of what was on the page is left: it is this screen, not a blank window.
    expect(screen.queryByText("The board")).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("napkid could not show this window")
  })

  it("loads the window again when that is asked for, and does not close the workspace for it", async () => {
    const { reload, close } = shown(<Failing thrown={new Error("broken")} />)
    expect(screen.getByRole("button", { name: "Load the window again" })).toHaveFocus()
    await userEvent.click(screen.getByRole("button", { name: "Load the window again" }))
    expect(reload).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()
  })

  it("closes the workspace first and then loads the window again, for a window that fails every time", async () => {
    const order: string[] = []
    const { reload, close } = shown(<Failing thrown={new Error("broken")} />, async () => {
      order.push("closed")
    })
    reload.mockImplementation(() => order.push("loaded"))
    await userEvent.click(screen.getByRole("button", { name: "Close the workspace" }))
    expect(close).toHaveBeenCalledTimes(1)
    expect(order).toEqual(["closed", "loaded"])
  })

  it("loads the window again also when the workspace could not be closed: the window then says so itself", async () => {
    const { reload } = shown(<Failing thrown={new Error("broken")} />, () => Promise.reject(new Error("no answer")))
    await userEvent.click(screen.getByRole("button", { name: "Close the workspace" }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it("shows what was thrown as text when it is no error", () => {
    shown(<Failing thrown="a plain word" />)
    expect(screen.getByRole("alert")).toHaveTextContent("a plain word")
  })
})

describe("what a page that failed has written to the log (spec 12.13, 12.15)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const SECRET = "The title of an issue that nobody else should read"

  it("reports once where it failed and of what kind, and says so when the log has it", async () => {
    const { report } = shown(
      <section>
        <Failing thrown={new RangeError(SECRET)} />
      </section>,
    )
    expect(screen.getByRole("alert")).not.toHaveTextContent(LOG_SENTENCE)

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(LOG_SENTENCE))
    expect(report).toHaveBeenCalledTimes(1)
    const sent = report.mock.calls[0]?.[0]
    // What is sent is what the main process takes: it would refuse anything else.
    expect(PageFailureReportSchema.safeParse(sent).success).toBe(true)
    expect(sent?.name).toBe("RangeError")
    // The stack is where the error was made, which is this file.
    expect(sent?.stack.some((line) => line.includes("PageFailure.test.tsx"))).toBe(true)
    expect(sent?.components.some((line) => line.startsWith("at Failing"))).toBe(true)
    expect(sent?.components.some((line) => line.startsWith("at section"))).toBe(true)
    expect(JSON.stringify(sent)).not.toContain(SECRET)
  })

  it("reports a draw that failed in several places once, with the first of them", async () => {
    const { report } = shown(
      <>
        <FailingOnceDrawn thrown={new RangeError("first")} />
        <FailingOnceDrawn thrown={new TypeError("second")} />
      </>,
    )
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(LOG_SENTENCE))
    // Long enough for a second report to have been made, if there were one.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0]?.[0].name).toBe("RangeError")
  })

  it("INV-13: stays as it is when the log could not be written, and does not say that it was", async () => {
    const refused: IpcResult<null> = { ok: false, error: { code: "INTERNAL_ERROR", message: "No log." } }
    const troubles: Report[] = [
      async () => refused,
      () => Promise.reject(new Error("no answer")),
      () => {
        throw new Error("no such call")
      },
    ]
    for (const trouble of troubles) {
      const { report, reload } = shown(<Failing thrown={new Error("broken")} />, undefined, trouble)
      await waitFor(() => expect(report).toHaveBeenCalledTimes(1))
      // Long enough for an answer to have been dealt with.
      await new Promise((resolve) => setTimeout(resolve, 0))
      const alert = screen.getByRole("alert")
      expect(alert).toHaveTextContent("napkid could not show this window")
      expect(alert).toHaveTextContent("Error: broken")
      expect(alert).not.toHaveTextContent(LOG_SENTENCE)
      await userEvent.click(screen.getByRole("button", { name: "Load the window again" }))
      expect(reload).toHaveBeenCalledTimes(1)
      document.body.replaceChildren()
    }
  })

  it("leaves the message out, also one of several lines that look like lines of a stack", () => {
    const error = new TypeError(`${SECRET}\n    at home (${SECRET})\nat the end`)
    const report = pageFailureReport(error, "\n    at Card (app://napkid/assets/index.js:1:2)\n    at Board")

    expect(report.name).toBe("TypeError")
    expect(report.stack.length).toBeGreaterThan(0)
    expect(report.stack.every((line) => /^at \S/.test(line))).toBe(true)
    expect(report.components).toEqual(["at Card (app://napkid/assets/index.js:1:2)", "at Board"])
    expect(JSON.stringify(report)).not.toContain(SECRET)
    expect(JSON.stringify(report)).not.toContain("at the end")
    expect(PageFailureReportSchema.safeParse(report).success).toBe(true)
  })

  it("leaves the message out when the name of the error was changed after it was made", () => {
    const error = new Error(SECRET)
    error.name = "StorageError"
    const report = pageFailureReport(error, null)

    expect(report.name).toBe("StorageError")
    expect(report.stack.length).toBeGreaterThan(0)
    expect(JSON.stringify(report)).not.toContain(SECRET)
    expect(report.components).toEqual([])
  })

  it("names what is no error, or has no name that code would write, an Error with no place", () => {
    expect(pageFailureReport(SECRET, "\n    at Card")).toEqual({ name: "Error", stack: [], components: ["at Card"] })
    expect(pageFailureReport(undefined, undefined)).toEqual({ name: "Error", stack: [], components: [] })
    const named = new Error("broken")
    named.name = SECRET
    expect(pageFailureReport(named, null).name).toBe("Error")
    named.name = ""
    expect(pageFailureReport(named, null).name).toBe("Error")
  })

  it("keeps to the number and the length of lines that the main process takes", () => {
    const long = `at ${"x".repeat(2 * PAGE_FAILURE_MAX_LINE_LENGTH)}`
    const many = Array.from({ length: 3 * PAGE_FAILURE_MAX_LINES }, (_, index) => `    at Part${index}`).join("\n")
    const error = new Error("broken")
    error.stack = `Error: broken\n    ${long}\n${many}`
    const report = pageFailureReport(error, many)

    expect(report.stack).toHaveLength(PAGE_FAILURE_MAX_LINES)
    expect(report.stack[0]).toHaveLength(PAGE_FAILURE_MAX_LINE_LENGTH)
    expect(report.stack[1]).toBe("at Part0")
    expect(report.components).toHaveLength(PAGE_FAILURE_MAX_LINES)
    expect(PageFailureReportSchema.safeParse(report).success).toBe(true)
  })
})
