import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

// Without test globals the library cannot register its own cleanup.
afterEach(() => {
  cleanup()
})

// The app runs on Chromium only. The test DOM names the vendor of another browser, for which the editor
// has a workaround that needs functions the test DOM does not have.
Object.defineProperty(window.navigator, "vendor", { value: "Google Inc.", configurable: true })

// The test DOM knows the dialog element but not its methods. What the components need of them is the
// open state; keeping the focus inside is the browser's part and is covered by the end-to-end tests.
const dialog = (globalThis.HTMLDialogElement ?? globalThis.HTMLElement).prototype as HTMLDialogElement
if (typeof dialog.showModal !== "function") {
  Object.defineProperties(dialog, {
    open: {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute("open")
      },
    },
    showModal: {
      configurable: true,
      value(this: HTMLElement) {
        this.setAttribute("open", "")
      },
    },
    close: {
      configurable: true,
      value(this: HTMLElement) {
        this.removeAttribute("open")
      },
    },
  })
}
