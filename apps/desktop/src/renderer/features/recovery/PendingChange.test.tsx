import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { createFakeApi, issue } from "@/test/fake-api"

const WAITING = {
  operation: "Change issue 1",
  path: "000001.md",
  message: "In use by another program: 000001.md",
}

function renderApp() {
  const fake = createFakeApi({
    workspace: { name: "Board", issues: [issue(1, { title: "First" }), issue(2, { title: "Second" })] },
  })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

const banner = () => screen.findByRole("alert", { name: "A change is waiting" })

describe("a change that waits for a file (spec 10.4)", () => {
  it("says what waits, for which file and why, and that nothing is lost (INV-13)", async () => {
    const { fake } = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    expect(screen.queryByRole("alert", { name: "A change is waiting" })).not.toBeInTheDocument()

    act(() => fake.makeWait(WAITING))

    const shown = await banner()
    expect(shown).toHaveTextContent("Change issue 1 is recorded and not finished yet.")
    expect(shown).toHaveTextContent("In use by another program: 000001.md.")
    expect(shown).toHaveTextContent("Nothing is lost, and nothing else can be changed until it is through.")
    expect(within(shown).getByRole("button", { name: "Try again" })).toBeEnabled()
  })

  it("shows on every tab, because nothing can be changed anywhere until the change is through", async () => {
    const { fake, user } = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    act(() => fake.makeWait(WAITING))
    await banner()

    await user.click(screen.getByRole("button", { name: "Settings" }))
    expect(await banner()).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Archive" }))
    expect(await banner()).toBeVisible()
    // The tab of an issue has no toolbar. The banner is there all the same.
    await user.click(screen.getByRole("tab", { name: "Board" }))
    await user.keyboard("{Control>}")
    await user.click(await screen.findByRole("button", { name: /^Issue 1:/ }))
    await user.keyboard("{/Control}")
    expect(await screen.findByRole("tab", { name: /^#1 / })).toHaveAttribute("aria-selected", "true")
    expect(screen.queryByRole("button", { name: "New issue" })).not.toBeInTheDocument()
    expect(await banner()).toBeVisible()
  })

  it("tries again on request: says why it is still blocked, and goes away when the change is through", async () => {
    const { fake, user } = renderApp()
    await screen.findByRole("tab", { name: "Board" })
    act(() => fake.makeWait(WAITING, () => fake.changeIssue(1, { fields: { title: "Saved in the end" } })))
    const shown = await banner()

    fake.keepBlocked("In use by another program: 000001.md")
    await user.click(within(shown).getByRole("button", { name: "Try again" }))
    expect(await within(shown).findByText("Still blocked: In use by another program: 000001.md.")).toBeVisible()
    expect(fake.calls.filter((call) => call === "retryPending")).toHaveLength(1)
    expect(within(shown).getByRole("button", { name: "Try again" })).toBeEnabled()

    // While a try is on its way, a second one cannot be started.
    fake.keepBlocked(null)
    const release = fake.holdNext("retryPending")
    await user.click(within(shown).getByRole("button", { name: "Try again" }))
    expect(within(shown).getByRole("button", { name: "Try again" })).toBeDisabled()
    expect(within(shown).queryByText(/Still blocked/)).not.toBeInTheDocument()
    await act(async () => release())

    await waitFor(() => expect(screen.queryByRole("alert", { name: "A change is waiting" })).not.toBeInTheDocument())
    // What the change wrote shows without a refresh.
    expect(await screen.findByRole("button", { name: "Issue 1: Saved in the end" })).toBeVisible()
  })

  it("takes the refusals off the screen once the change is through: none of them holds any more", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: /^Issue 1:/ }))
    const panel = within(screen.getByRole("complementary", { name: "Issue panel" }))
    await panel.findByLabelText("Title")

    // The change that comes to wait, and one that is refused because of it.
    fake.failNext("applyChange", {
      code: "OPERATION_PENDING",
      message: "The change is recorded but could not be completed: In use by another program: 000001.md.",
    })
    await user.selectOptions(panel.getByRole("combobox", { name: "Status" }), "todo")
    expect(await panel.findByRole("alert")).toHaveTextContent("The change is recorded but could not be completed")
    act(() => fake.makeWait(WAITING, () => fake.changeIssue(1, { fields: { status: "todo" } })))
    fake.failNext("createIssue", {
      code: "OPERATION_PENDING",
      message: 'An earlier change is still waiting for "000001.md". Try that one again first.',
    })
    await user.click(screen.getByRole("button", { name: "Add issue to Backlog" }))
    const dialog = within(await screen.findByRole("dialog", { name: "New issue" }))
    await user.type(dialog.getByLabelText("Title"), "Must wait")
    await user.click(dialog.getByRole("button", { name: "Create issue" }))
    expect(await dialog.findByRole("alert")).toHaveTextContent("An earlier change is still waiting")
    await user.click(dialog.getByRole("button", { name: "Cancel" }))

    await user.click(within(await banner()).getByRole("button", { name: "Try again" }))

    await waitFor(() => expect(screen.queryByRole("alert", { name: "A change is waiting" })).not.toBeInTheDocument())
    expect(panel.queryByRole("alert")).not.toBeInTheDocument()
    await waitFor(() => expect(panel.getByRole("combobox", { name: "Status" })).toHaveValue("todo"))
  })

  it("lets go of changed settings that the waiting change wrote in the end", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: "Settings" }))
    const view = within(await screen.findByRole("region", { name: "Settings" }))
    await view.findByRole("button", { name: "Look at version 1" })
    const name = view.getByRole("textbox", { name: "Workspace name" })
    await user.clear(name)
    await user.type(name, "Renamed")

    // The save is recorded and waits: the form keeps its changes, and both say so.
    fake.failNext("updateConfig", {
      code: "OPERATION_PENDING",
      message: "The change is recorded but could not be completed: In use by another program: .napkid/config.yaml.",
    })
    await user.click(screen.getByRole("button", { name: "Save settings" }))
    expect(await view.findByText(/The change is recorded but could not be completed/)).toBeVisible()
    act(() =>
      fake.makeWait(
        {
          operation: "Change the configuration",
          path: ".napkid/config.yaml",
          message: "In use by another program: .napkid/config.yaml",
        },
        () =>
          fake.changeConfigOutside((config) => {
            config.workspace.name = "Renamed"
          }),
      ),
    )
    expect(screen.getByRole("region", { name: "Unsaved settings" })).toBeVisible()

    await user.click(within(await banner()).getByRole("button", { name: "Try again" }))

    // Through: the form holds what is in effect now, so it has nothing to save and is not out of date.
    await waitFor(() => expect(screen.queryByRole("region", { name: "Unsaved settings" })).not.toBeInTheDocument())
    expect(view.getByRole("textbox", { name: "Workspace name" })).toHaveValue("Renamed")
    expect(within(screen.getByRole("banner")).getByText("Renamed")).toBeVisible()
    expect(screen.queryByRole("alert", { name: "A change is waiting" })).not.toBeInTheDocument()
  })
})
