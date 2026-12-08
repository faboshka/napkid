// Loaded into the main process before the app, by `launch` in app.ts.
//
// Playwright reads `performance` in the main process the first time a test calls into it, and the
// runtime loads the module behind that name only when it is first read. Should Playwright's read
// come while the runtime is loading that module for another reason, which it does for the first
// page the app serves, the name stays undefined in that process: the page fails to load and the
// window shows nothing (docs/_internal/notes/2026-12-05-an-app-that-showed-nothing-and-did-not-answer.md).
// Read here, before the app and before any test, the name has its value once and keeps it.
if (typeof globalThis.performance !== "object") {
  throw new Error("`performance` is not there before the app starts, so a test cannot rely on it being there later.")
}
