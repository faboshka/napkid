import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

// Without test globals the library cannot register its own cleanup.
afterEach(() => {
  cleanup()
})
