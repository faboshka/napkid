import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "e2e",
  // A test that fails once has a cause, and the cause gets fixed: no retries.
  retries: 0,
  forbidOnly: process.env.CI !== undefined,
  // Each test starts its own instance of the app; one at a time keeps windows and focus predictable.
  workers: 1,
  timeout: 60_000,
  reporter: "list",
})
