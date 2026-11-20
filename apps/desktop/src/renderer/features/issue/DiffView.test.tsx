import { EditorView } from "@codemirror/view"
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { DiffView } from "./DiffView"

const BEFORE = "# Title\n\nThe old line.\n\nKept.\n"
const AFTER = "# Title\n\nThe new line.\n\nKept.\n"

function renderDiff(before = BEFORE, after = AFTER) {
  const view = render(<DiffView before={before} after={after} label="Difference from revision 1 to revision 2" />)
  const host = view.container.querySelector('[data-slot="diff-view"]')
  const content = () => host?.shadowRoot?.querySelector(".cm-content") ?? null
  return { ...view, host, content }
}

describe("difference view (spec 9.5)", () => {
  it("lives in a shadow tree and adds nothing to the page's own styles (ADR 0015)", () => {
    const { host } = renderDiff()
    expect(host?.shadowRoot?.querySelector(".cm-editor")).not.toBeNull()
    expect(host?.querySelector(".cm-editor")).toBeNull()
    expect(document.head.querySelectorAll("style")).toHaveLength(0)
  })

  it("shows the newer text, with what the older one had instead above the change", () => {
    const { content } = renderDiff()
    const deleted = content()?.querySelector(".cm-deletedChunk")
    expect(deleted).toHaveTextContent("The old line.")
    const changed = content()?.querySelector(".cm-changedLine")
    expect(changed).toHaveTextContent("The new line.")
    expect(content()).toHaveTextContent("Kept.")
    // The older line comes first.
    const order = deleted?.compareDocumentPosition(changed as Node) ?? 0
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("is named, can be reached with the keyboard, and cannot be edited", () => {
    const { content } = renderDiff()
    expect(content()).toHaveAttribute("aria-label", "Difference from revision 1 to revision 2")
    expect(content()).toHaveAttribute("tabindex", "0")
    expect(content()).toHaveAttribute("contenteditable", "false")
    const view = EditorView.findFromDOM(content() as HTMLElement)
    expect(view?.state.readOnly).toBe(true)
    // No button that would take a change back: the view only shows.
    expect(content()?.querySelector("button")).toBeNull()
  })

  it("folds long stretches that did not change", () => {
    const same = Array.from({ length: 30 }, (_, line) => `Line ${line}.`).join("\n")
    const { content } = renderDiff(`${same}\nThe old end.\n`, `${same}\nThe new end.\n`)
    expect(content()?.querySelector(".cm-collapsedLines")).toHaveTextContent(/unchanged lines/)
    expect(content()).not.toHaveTextContent("Line 3.")
    expect(content()).toHaveTextContent("The new end.")
  })

  it("follows the texts it is given, and removes the view when it is unmounted", () => {
    const { rerender, unmount, host, content } = renderDiff()
    rerender(
      <DiffView before={AFTER} after={`${AFTER}\nOne more.\n`} label="Difference from revision 2 to revision 3" />,
    )
    expect(content()).toHaveTextContent("One more.")
    expect(content()).not.toHaveTextContent("The old line.")
    expect(host?.shadowRoot?.querySelectorAll(".cm-editor")).toHaveLength(1)

    unmount()
    expect(host?.shadowRoot?.querySelector(".cm-editor")).toBeNull()
  })
})
