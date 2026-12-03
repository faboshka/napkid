import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PageFailureBoundary } from "./PageFailure"

/** A part of the page that fails while it is drawn, the way a defect does. */
function Failing({ thrown }: { thrown: unknown }): never {
  throw thrown
}

function shown(children: React.ReactNode, closeWorkspace: () => Promise<unknown> = async () => undefined) {
  const reload = vi.fn()
  const close = vi.fn(closeWorkspace)
  render(
    <PageFailureBoundary reload={reload} closeWorkspace={close}>
      {children}
    </PageFailureBoundary>,
  )
  return { reload, close }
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
    const { reload, close } = shown(<p>The board</p>)
    expect(screen.getByText("The board")).toBeVisible()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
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
