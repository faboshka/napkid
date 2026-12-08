import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { type ComponentProps, createElement, useEffect, useRef } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { App } from "@/app/App"
import { createFakeApi, issue } from "@/test/fake-api"

// What is drawn again, and how often (docs/_internal/notes/2026-12-03-smoother-dragging-on-a-large-board.md).
// A column asks the drag library for its drop area once in every drawing, a card for its place in the
// list, and the card as the page holds it draws the icon of its button. The three are counted here.
const drawn = vi.hoisted(() => ({
  /** The drop areas of the columns, by their ID, once for every drawing of a column. */
  columns: [] as string[],
  /** The cards that asked the drag library for their place, once for every such drawing. */
  sortables: [] as number[],
  /** The labels of the cards that the page drew again. */
  items: [] as string[],
  /** Every list of IDs the drag library was handed, by what is in it. */
  lists: new Map<string, Set<unknown>>(),
}))

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const original = await importOriginal<typeof import("@dnd-kit/core")>()
  const useDroppable: typeof original.useDroppable = (options) => {
    if (typeof options.id === "string") {
      drawn.columns.push(options.id)
    }
    return original.useDroppable(options)
  }
  return { ...original, useDroppable }
})

vi.mock("@dnd-kit/sortable", async (importOriginal) => {
  const original = await importOriginal<typeof import("@dnd-kit/sortable")>()
  const useSortable: typeof original.useSortable = (options) => {
    if (typeof options.id === "number") {
      drawn.sortables.push(options.id)
    }
    return original.useSortable(options)
  }
  const SortableContext: typeof original.SortableContext = (props) => {
    const key = props.items.join(",")
    drawn.lists.set(key, (drawn.lists.get(key) ?? new Set()).add(props.items))
    return createElement(original.SortableContext, props)
  }
  return { ...original, useSortable, SortableContext }
})

vi.mock("lucide-react", async (importOriginal) => {
  const original = await importOriginal<typeof import("lucide-react")>()
  const Maximize2 = (props: ComponentProps<typeof original.Maximize2>) => {
    const icon = useRef<SVGSVGElement>(null)
    // Without dependencies: after every drawing of the card around it.
    useEffect(() => {
      drawn.items.push(icon.current?.closest("li")?.getAttribute("aria-label") ?? "")
    })
    return createElement(original.Maximize2, { ...props, ref: icon })
  }
  return { ...original, Maximize2 }
})

const workspace = {
  name: "Counted",
  issues: [
    issue(1, { title: "One" }),
    issue(2, { title: "Two" }),
    issue(3, { title: "Three", status: "todo" }),
    issue(4, { title: "Four", status: "todo" }),
    issue(5, { title: "Five", status: "done" }),
  ],
}
const EVERY_COLUMN = ["column:backlog", "column:done", "column:in-progress", "column:in-review", "column:todo"]
const EVERY_CARD = ["Issue 1: One", "Issue 2: Two", "Issue 3: Three", "Issue 4: Four", "Issue 5: Five"]
const LISTS = ["1,2", "3,4", "5"]

const card = (label: string) => screen.getByRole("button", { name: label })
const sorted = (values: readonly (string | number)[]) => [...new Set(values)].sort()

function forget(): void {
  drawn.columns.length = 0
  drawn.sortables.length = 0
  drawn.items.length = 0
}

/** How many different lists the drag library was handed for the cards of a column, since the start. */
const listsHandedOut = () => LISTS.map((key) => drawn.lists.get(key)?.size ?? 0)

async function shown() {
  const fake = createFakeApi({ workspace })
  render(<App api={fake.api} />)
  await waitFor(() => expect(screen.getAllByRole("button", { name: /^Issue \d+:/ })).toHaveLength(5))
  // The counting is sound: every column, every card, and every list were seen when the board came up.
  expect(sorted(drawn.columns)).toEqual(EVERY_COLUMN)
  expect(sorted(drawn.sortables)).toEqual([1, 2, 3, 4, 5])
  expect(sorted(drawn.items)).toEqual(EVERY_CARD)
  expect(listsHandedOut()).toEqual([1, 1, 1])
  forget()
  return { fake, user: userEvent.setup() }
}

/**
 * The test DOM has no layout, and the drag library moves a card by what it measures. This gives it
 * something to measure: the columns side by side, the cards of a column one under the other, and the
 * copy that follows the dragged card where the library put it.
 */
function layOut(): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const columns = [...document.querySelectorAll("section[aria-labelledby^='column-title-']")]
    const column = this.closest("section[aria-labelledby^='column-title-']")
    if (column !== null) {
      const left = columns.indexOf(column) * 200
      const position = this.matches("li") ? [...(this.parentElement?.children ?? [])].indexOf(this) : -1
      return position === -1 ? new DOMRect(left, 0, 190, 700) : new DOMRect(left + 10, 60 + position * 80, 170, 70)
    }
    // The copy is measured by what is in it, and placed by the element around that.
    let placed: HTMLElement | null = this instanceof HTMLElement ? this : null
    while (placed !== null && placed.style.width === "") {
      placed = placed.parentElement
    }
    if (placed === null) {
      return new DOMRect(0, 0, 1024, 768)
    }
    const { left, top, width, height } = placed.style
    return new DOMRect(parseFloat(left), parseFloat(top), parseFloat(width), parseFloat(height))
  })
}

/** One turn of the timers: the drag library listens for the keys of a drag from a timer it sets at the pick-up. */
const turn = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  forget()
  drawn.lists.clear()
  vi.restoreAllMocks()
})

describe("what the board draws again", () => {
  it("draws only the column that is collapsed or expanded, and no card of another column", async () => {
    const { user } = await shown()

    await user.click(screen.getByRole("button", { name: "Collapse Todo" }))
    expect(screen.queryByRole("button", { name: "Issue 3: Three" })).not.toBeInTheDocument()
    expect(sorted(drawn.columns)).toEqual(["column:todo"])
    expect(drawn.sortables).toEqual([])
    expect(drawn.items).toEqual([])

    forget()
    await user.click(screen.getByRole("button", { name: "Expand Todo" }))
    expect(card("Issue 3: Three")).toBeVisible()
    expect(sorted(drawn.columns)).toEqual(["column:todo"])
    expect(sorted(drawn.sortables)).toEqual([3, 4])
    expect(sorted(drawn.items)).toEqual(["Issue 3: Three", "Issue 4: Four"])
    expect(listsHandedOut()).toEqual([1, 1, 1])
  })

  it("hands the drag library the same list for every column while a card is picked up and put back, and draws no card of another column again", async () => {
    await shown()

    // Space picks a card up (spec 12.3). The drag library then tells every card and every column.
    card("Issue 1: One").focus()
    fireEvent.keyDown(card("Issue 1: One"), { code: "Space", key: " " })
    await waitFor(() => expect(card("Issue 1: One")).toHaveAttribute("aria-pressed", "true"))
    expect(sorted(drawn.columns)).toEqual(EVERY_COLUMN)
    expect(sorted(drawn.sortables)).toEqual([1, 2, 3, 4, 5])
    // The card that was picked up looks different, and the library gives the cards of its column a
    // position. The cards of the other columns are not drawn again.
    expect(sorted(drawn.items)).toEqual(["Issue 1: One", "Issue 2: Two"])
    // The library asks a card for its place several times over. The card beside the dragged one got
    // a position once, and is drawn again once.
    expect(drawn.sortables.filter((id) => id === 2).length).toBeGreaterThan(1)
    expect(drawn.items.filter((label) => label === "Issue 2: Two")).toHaveLength(1)
    // A new list would tell the library that the column changed.
    expect(listsHandedOut()).toEqual([1, 1, 1])

    forget()
    await turn()
    fireEvent.keyDown(document, { code: "Escape", key: "Escape" })
    await waitFor(() => expect(card("Issue 1: One")).not.toHaveAttribute("aria-pressed"))
    expect(sorted(drawn.columns)).toEqual(EVERY_COLUMN)
    expect(sorted(drawn.sortables)).toEqual([1, 2, 3, 4, 5])
    expect(sorted(drawn.items)).toEqual(["Issue 1: One", "Issue 2: Two"])
    expect(listsHandedOut()).toEqual([1, 1, 1])
    expect(
      within(screen.getByRole("region", { name: "Backlog" })).getAllByRole("button", { name: /^Issue/ }),
    ).toHaveLength(2)
  })

  it("draws the two columns of a move again when a card enters another column, and leaves the other columns and their cards alone", async () => {
    await shown()
    layOut()
    card("Issue 1: One").focus()
    fireEvent.keyDown(card("Issue 1: One"), { code: "Space", key: " " })
    await waitFor(() => expect(card("Issue 1: One")).toHaveAttribute("aria-pressed", "true"))
    await turn()
    forget()

    fireEvent.keyDown(document, { code: "ArrowRight", key: "ArrowRight" })
    const todo = screen.getByRole("region", { name: "Todo" })
    await waitFor(() => expect(within(todo).getAllByRole("button", { name: /^Issue \d+:/ })).toHaveLength(3))
    expect(
      within(screen.getByRole("region", { name: "Backlog" })).getAllByRole("button", { name: /^Issue \d+:/ }),
    ).toHaveLength(1)

    // Backlog and Todo have other cards now, and so other lists. Done keeps the list it had from the start.
    expect(drawn.lists.get("2")?.size).toBe(1)
    expect(drawn.lists.get("5")?.size).toBe(1)
    expect(listsHandedOut()).toEqual([1, 1, 1])
    // The library tells every card. The page draws those of the two columns again, and not the one in Done.
    expect(sorted(drawn.sortables)).toEqual([1, 2, 3, 4, 5])
    expect(drawn.items).not.toContain("Issue 5: Five")
    expect(drawn.items).toContain("Issue 1: One")
    // The last card of Todo moved down by one place. The library asks it for its place several times
    // over, and the page draws it once: the same position, said again, is no reason to draw it.
    expect(drawn.sortables.filter((id) => id === 4).length).toBeGreaterThan(1)
    expect(drawn.items.filter((label) => label === "Issue 4: Four")).toHaveLength(1)

    fireEvent.keyDown(document, { code: "Escape", key: "Escape" })
    await waitFor(() => expect(within(todo).getAllByRole("button", { name: /^Issue \d+:/ })).toHaveLength(2))
    expect(drawn.lists.get("5")?.size).toBe(1)
    expect(drawn.items).not.toContain("Issue 5: Five")
  })
})
