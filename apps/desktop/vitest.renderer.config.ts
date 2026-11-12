import { resolve } from "node:path"
import react from "@vitejs/plugin-react"
import { defineProject } from "vitest/config"

export default defineProject({
  plugins: [react()],
  resolve: {
    alias: { "@": resolve(import.meta.dirname, "src/renderer") },
  },
  test: {
    name: "desktop-renderer",
    environment: "jsdom",
    include: ["src/renderer/**/*.test.{ts,tsx}"],
    setupFiles: ["src/renderer/test/setup.ts"],
  },
})
