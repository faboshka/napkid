import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { createFakeApi, type FakeApiOptions } from "@/test/fake-api"

function renderApp(options: FakeApiOptions = {}) {
  const fake = createFakeApi(options)
  render(<App api={fake.api} />)
  return fake
}

const option = (name: string) => screen.getByRole("radio", { name })
const checkedOption = async (name: string) => screen.findByRole("radio", { name, checked: true })

describe("theme switcher", () => {
  it("offers Light, Dark, and System in a radio group named Theme", async () => {
    renderApp()
    await checkedOption("System")

    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeVisible()
    expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Light", "Dark", "System"])
  })

  it("selects System when nothing else was chosen", async () => {
    renderApp()

    expect(await checkedOption("System")).toBeVisible()
    expect(option("Light")).not.toBeChecked()
    expect(option("Dark")).not.toBeChecked()
  })

  it("scenario S: shows the stored choice after a restart", async () => {
    renderApp({ theme: "dark" })

    expect(await checkedOption("Dark")).toBeVisible()
    expect(option("System")).not.toBeChecked()
  })

  it("stores the chosen theme through the API and then shows it as selected", async () => {
    const user = userEvent.setup()
    const fake = renderApp()
    await checkedOption("System")

    await user.click(option("Dark"))

    expect(await checkedOption("Dark")).toBeVisible()
    expect(option("System")).not.toBeChecked()
    expect(fake.setPreferenceRequests).toEqual([{ key: "theme", value: "dark" }])
  })

  it("follows a change made outside the page, such as from the View menu", async () => {
    const fake = renderApp()
    await checkedOption("System")

    act(() => fake.emitThemeChanged("light"))

    expect(await checkedOption("Light")).toBeVisible()
    expect(fake.setPreferenceRequests).toEqual([])
  })

  it("keeps a theme selected when the selected option is pressed again", async () => {
    const user = userEvent.setup()
    const fake = renderApp({ theme: "dark" })

    await user.click(await checkedOption("Dark"))

    expect(option("Dark")).toBeChecked()
    expect(fake.setPreferenceRequests).toEqual([])
  })

  it("INV-4: keeps the previous selection and shows the error when the choice cannot be stored", async () => {
    const user = userEvent.setup()
    const fake = renderApp({ theme: "light" })
    await checkedOption("Light")
    fake.failNextSetPreference()

    await user.click(option("Dark"))

    expect(await screen.findByRole("alert")).toHaveTextContent("The preference could not be saved.")
    expect(option("Light")).toBeChecked()
    expect(option("Dark")).not.toBeChecked()
  })

  it("clears the error once a later choice is stored", async () => {
    const user = userEvent.setup()
    const fake = renderApp({ theme: "light" })
    await checkedOption("Light")
    fake.failNextSetPreference()
    await user.click(option("Dark"))
    await screen.findByRole("alert")

    await user.click(option("Dark"))

    expect(await checkedOption("Dark")).toBeVisible()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("can be operated with the keyboard", async () => {
    const user = userEvent.setup()
    const fake = renderApp({ theme: "light" })
    await checkedOption("Light")

    await user.tab()
    expect(option("Light")).toHaveFocus()
    await user.keyboard("{ArrowRight}")
    expect(option("Dark")).toHaveFocus()
    await user.keyboard("{Enter}")

    expect(await checkedOption("Dark")).toBeVisible()
    expect(fake.setPreferenceRequests).toEqual([{ key: "theme", value: "dark" }])
  })

  it("is disabled until the stored choice is known", () => {
    const { api } = createFakeApi()
    const pending = { ...api, app: { ...api.app, getPreferences: () => new Promise<never>(() => undefined) } }
    render(<App api={pending} />)

    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toBeDisabled()
      expect(radio).not.toBeChecked()
    }
  })
})
