import { err } from "@napkid/contracts"
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { createFakeApi } from "@/test/fake-api"
import { App } from "./App"

describe("application shell", () => {
  it("shows the welcome screen with the version the main process reports", async () => {
    render(<App api={createFakeApi().api} />)

    expect(await screen.findByRole("heading", { level: 1, name: "napkid" })).toBeVisible()
    expect(screen.getByText("Offline Markdown Kanban. Your issues. Your files. Your board.")).toBeVisible()
    expect(await screen.findByText("Version 9.8.7")).toBeVisible()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("INV-13: shows the failure when the main process answers with an error", async () => {
    const { api } = createFakeApi({ info: err("INTERNAL_ERROR", "Something went wrong inside the application.") })
    render(<App api={api} />)

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong inside the application.")
    expect(screen.queryByText(/^Version/)).not.toBeInTheDocument()
  })

  it("INV-13: shows a failure when the main process does not answer at all", async () => {
    const { api } = createFakeApi()
    const silent = { ...api, app: { ...api.app, getInfo: () => Promise.reject(new Error("No handler registered")) } }
    render(<App api={silent} />)

    expect(await screen.findByRole("alert")).toHaveTextContent("The application did not answer.")
  })

  it("stops listening for theme changes when it is removed", async () => {
    const fake = createFakeApi()
    const { unmount } = render(<App api={fake.api} />)
    await screen.findByText("Version 9.8.7")
    expect(fake.listenerCount()).toBe(1)

    unmount()
    expect(fake.listenerCount()).toBe(0)
  })
})
