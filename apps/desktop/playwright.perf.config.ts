import { defineConfig } from "@playwright/test"

// The performance smoke test (spec section 15). It measures and reports; it is not part of any gate.
export default defineConfig({
  testDir: "perf",
  testMatch: "*.perf.ts",
  retries: 0,
  workers: 1,
  // Nothing here is about how long the measuring itself may take.
  timeout: 20 * 60_000,
  expect: { timeout: 180_000 },
  reporter: "list",
  captureGitInfo: { commit: false, diff: false },
})
