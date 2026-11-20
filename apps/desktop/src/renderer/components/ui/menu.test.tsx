import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { Menu } from "./menu"

function Harness(props: { onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Menu
          label="Actions"
          position={{ x: 10, y: 20 }}
          onClose={() => setOpen(false)}
          items={[
            { id: "first", label: "First", onSelect: () => props.onSelect("first") },
            { id: "second", label: "Second", onSelect: () => props.onSelect("second") },
            { id: "third", label: "Third", onSelect: () => props.onSelect("third") },
          ]}
        />
      )}
    </div>
  )
}

async function openMenu() {
  const onSelect = vi.fn<(id: string) => void>()
  const user = userEvent.setup()
  render(<Harness onSelect={onSelect} />)
  await user.click(screen.getByRole("button", { name: "Open" }))
  return { onSelect, user }
}

describe("menu (spec 12.12)", () => {
  it("opens with the focus on its first item and moves it with the arrow keys, Home, and End", async () => {
    const { user } = await openMenu()
    expect(screen.getByRole("menu", { name: "Actions" })).toBeVisible()
    expect(screen.getByRole("menuitem", { name: "First" })).toHaveFocus()
    await user.keyboard("{ArrowDown}")
    expect(screen.getByRole("menuitem", { name: "Second" })).toHaveFocus()
    await user.keyboard("{ArrowUp}{ArrowUp}")
    expect(screen.getByRole("menuitem", { name: "Third" })).toHaveFocus()
    await user.keyboard("{Home}")
    expect(screen.getByRole("menuitem", { name: "First" })).toHaveFocus()
    await user.keyboard("{End}{ArrowDown}")
    expect(screen.getByRole("menuitem", { name: "First" })).toHaveFocus()
  })

  it("runs the chosen item, closes, and gives the focus back", async () => {
    const { user, onSelect } = await openMenu()
    await user.keyboard("{ArrowDown}{Enter}")
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("second")
    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus()
  })

  it("closes on Escape, on Tab, and on a press outside, and runs nothing", async () => {
    for (const close of ["{Escape}", "{Tab}"]) {
      const { user, onSelect } = await openMenu()
      await user.keyboard(close)
      expect(screen.queryByRole("menu")).not.toBeInTheDocument()
      expect(onSelect).not.toHaveBeenCalled()
      document.body.innerHTML = ""
    }
    const { user, onSelect } = await openMenu()
    const backdrop = document.querySelector('[aria-hidden="true"].fixed')
    await user.pointer({ keys: "[MouseLeft>]", target: backdrop as Element })
    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
  })
})
