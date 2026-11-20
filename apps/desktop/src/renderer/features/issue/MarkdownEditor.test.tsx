import { act, render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { editorText, editorView, pressInEditor, typeInEditor } from "@/test/editor"
import { MarkdownEditor, minimalChange } from "./MarkdownEditor"

function renderEditor(value = "# Title") {
  const onChange = vi.fn<(text: string) => void>()
  const onSave = vi.fn<() => void>()
  const view = render(<MarkdownEditor label="Description" value={value} onChange={onChange} onSave={onSave} />)
  const rerender = (next: string) =>
    view.rerender(<MarkdownEditor label="Description" value={next} onChange={onChange} onSave={onSave} />)
  return { onChange, onSave, rerender, unmount: view.unmount, container: view.container }
}

describe("Markdown editor (spec 12.6)", () => {
  it("lives in a shadow tree and adds nothing to the page's own styles (ADR 0015)", () => {
    const { container } = renderEditor()
    const host = container.querySelector('[data-slot="markdown-editor"]')
    expect(host?.shadowRoot?.querySelector(".cm-editor")).not.toBeNull()
    expect(host?.querySelector(".cm-editor")).toBeNull()
    expect(document.head.querySelectorAll("style")).toHaveLength(0)
  })

  it("is a named text box with the spellchecker off (spec 12.12, 14.5)", () => {
    renderEditor()
    const content = editorView().contentDOM
    expect(content).toHaveAttribute("role", "textbox")
    expect(content).toHaveAttribute("aria-label", "Description")
    expect(content).toHaveAttribute("spellcheck", "false")
  })

  it("gives every line its own text direction (spec 12.12)", () => {
    renderEditor("left to right\nsecond line")
    const lines = [...editorView().contentDOM.querySelectorAll(".cm-line")]
    expect(lines).toHaveLength(2)
    expect(lines.every((line) => line.getAttribute("dir") === "auto")).toBe(true)
  })

  it("reports what is typed", () => {
    const { onChange } = renderEditor("One")
    typeInEditor(" two")
    expect(onChange).toHaveBeenLastCalledWith("One two")
  })

  it("follows text that changes outside, and does not report it back as typing", () => {
    const { onChange, rerender } = renderEditor("One")
    rerender("Replaced from another view")
    expect(editorText()).toBe("Replaced from another view")
    expect(onChange).not.toHaveBeenCalled()

    // Text the editor reported itself comes back unchanged and leaves the editor alone.
    typeInEditor("!")
    const before = editorView().state
    rerender("Replaced from another view!")
    expect(editorView().state).toBe(before)
  })

  it("saves on Ctrl+S and Ctrl+Enter, without inserting a line (spec 12.10)", () => {
    const { onSave } = renderEditor("Text")
    pressInEditor("s", { ctrl: true })
    pressInEditor("Enter", { ctrl: true })
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(editorText()).toBe("Text")
  })

  it("says where the cursor is, and leaves it behind text that is put in at its place from outside", () => {
    const onCursor = vi.fn<(position: number) => void>()
    const editor = (value: string) => (
      <MarkdownEditor
        label="Description"
        value={value}
        onChange={() => undefined}
        onSave={() => undefined}
        onCursor={onCursor}
      />
    )
    const view = render(editor("One two"))
    act(() => editorView().dispatch({ selection: { anchor: 3 } }))
    expect(onCursor).toHaveBeenLastCalledWith(3)

    view.rerender(editor("One[a] two"))
    expect(editorView().state.selection.main.head).toBe(6)

    // Text that changes elsewhere leaves the cursor with the text around it.
    view.rerender(editor("One[a] two, and more"))
    expect(editorView().state.selection.main.head).toBe(6)
    view.rerender(editor("Zero. One[a] two, and more"))
    expect(editorView().state.selection.main.head).toBe(12)
  })

  it("calls the handlers of the latest render", () => {
    const first = vi.fn<() => void>()
    const second = vi.fn<() => void>()
    const view = render(<MarkdownEditor label="Description" value="" onChange={() => undefined} onSave={first} />)
    view.rerender(<MarkdownEditor label="Description" value="" onChange={() => undefined} onSave={second} />)
    pressInEditor("s", { ctrl: true })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it("finds the smallest replacement between two texts", () => {
    expect(minimalChange("One two", "One[a] two")).toEqual({ from: 3, to: 3, insert: "[a]" })
    expect(minimalChange("One two", "One")).toEqual({ from: 3, to: 7, insert: "" })
    expect(minimalChange("One two", "Zero two")).toEqual({ from: 0, to: 3, insert: "Zero" })
    expect(minimalChange("", "All new")).toEqual({ from: 0, to: 0, insert: "All new" })
    expect(minimalChange("Same", "Same")).toEqual({ from: 4, to: 4, insert: "" })
    // A repeated character belongs to the start: the end is never counted twice.
    expect(minimalChange("aa", "aaa")).toEqual({ from: 2, to: 2, insert: "a" })
    expect(minimalChange("aaa", "aa")).toEqual({ from: 2, to: 3, insert: "" })
    expect(minimalChange("abcabc", "abc")).toEqual({ from: 3, to: 6, insert: "" })
  })

  it("removes the editor when it is unmounted", () => {
    const { unmount, container } = renderEditor()
    const host = container.querySelector('[data-slot="markdown-editor"]')
    unmount()
    expect(host?.shadowRoot?.querySelector(".cm-editor")).toBeNull()
  })
})
