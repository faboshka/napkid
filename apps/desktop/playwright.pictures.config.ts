import { defineConfig } from "@playwright/test"

// The pictures of the README (spec 20.1). It writes two files and is not part of any gate.
export default defineConfig({
  testDir: "pictures",
  testMatch: "*.pictures.ts",
  retries: 0,
  workers: 1,
  expect: { timeout: 20_000 },
  timeout: 120_000,
  reporter: "list",
  captureGitInfo: { commit: false, diff: false },
})
