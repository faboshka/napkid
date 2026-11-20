import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: "e2e",
  // A test that fails once has a cause, and the cause gets fixed: no retries.
  retries: 0,
  forbidOnly: process.env.CI !== undefined,
  // Each test starts its own instance of the app; one at a time keeps windows and focus predictable.
  workers: 1,
  // A change is acknowledged only when it is on disk (INV-4), and the disk of a CI machine can take
  // seconds over the first writes of a run. How fast a change is saved is not what these tests check
  // (spec 15 measures that), so an assertion waits this long for a result before it fails, and a test
  // has room for several such waits.
  expect: { timeout: 20_000 },
  timeout: 120_000,
  reporter: "list",
  // On CI Playwright would run git, including a fetch from the network, to describe the commit in a
  // report. The list reporter shows none of it, and the fetch delays the start of the tests.
  captureGitInfo: { commit: false, diff: false },
})
