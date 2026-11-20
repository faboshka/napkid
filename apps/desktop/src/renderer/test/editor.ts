import { EditorView } from "@codemirror/view"
import { act } from "@testing-library/react"

// The editor lives in a shadow tree, where queries by role do not look. These helpers reach it the way
// CodeMirror offers: from its own element. Typing with real keys is covered by the end-to-end tests.

/** The editor inside an element, or the only one on the page. */
export function editorView(container: ParentNode = document): EditorView {
  const hosts = [...container.querySelectorAll('[data-slot="markdown-editor"]')].filter(
    (host) => host.closest("[hidden]") === null,
  )
  if (hosts.length !== 1) {
    throw new Error(`Expected one editor on screen, found ${hosts.length}.`)
  }
  const content = hosts[0]?.shadowRoot?.querySelector(".cm-content")
  const view = content instanceof HTMLElement ? EditorView.findFromDOM(content) : null
  if (view === null) {
    throw new Error("The editor has not been created.")
  }
  return view
}

export function editorText(container?: ParentNode): string {
  return editorView(container).state.doc.toString()
}

/** Adds text at the end, as typing there would. */
export function typeInEditor(text: string, container?: ParentNode): void {
  const view = editorView(container)
  act(() => {
    view.dispatch({ changes: { from: view.state.doc.length, insert: text }, userEvent: "input.type" })
  })
}

/** Replaces everything in the editor. */
export function replaceEditorText(text: string, container?: ParentNode): void {
  const view = editorView(container)
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: "input.type" })
  })
}

/** Presses a key in the editor, with Ctrl held if asked. */
export function pressInEditor(key: string, options: { ctrl?: boolean } = {}, container?: ParentNode): void {
  const view = editorView(container)
  act(() => {
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        ctrlKey: options.ctrl === true,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    )
  })
}
