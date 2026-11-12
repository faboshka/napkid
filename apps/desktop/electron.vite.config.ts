import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "electron-vite"

// Main and preload bundle every dependency, so the packaged app needs no node_modules (spec 4.7).
export default defineConfig({
  main: {
    build: {
      externalizeDeps: false,
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      isolatedEntries: true,
      // A sandboxed preload script has to be one CommonJS file.
      rolldownOptions: {
        output: { format: "cjs" },
      },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": resolve(import.meta.dirname, "src/renderer") },
    },
  },
})
