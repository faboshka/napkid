// First, and before every other import: under a Node.js that is too old, nothing else is loaded.
import "./node-version.ts"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createNodeFileSystem } from "@napkid/core"
import { lineWriter } from "./console.ts"
import { createProcessRunner } from "./github/gh.ts"
import { main } from "./main.ts"
import { pause } from "./pause.ts"

// The program itself: the one place where the migrator touches the process it runs in.

const controller = new AbortController()
// Ctrl+C, a request to end, and a terminal that is closed: the running `gh` is ended, and what was
// written is removed (spec 22.4).
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => controller.abort())
}

process.exitCode = await main(process.argv.slice(2), {
  runner: (ghPath) => createProcessRunner({ file: ghPath, leadingArguments: [] }),
  readTextFile: (path) => readFile(path, "utf8"),
  openFolder: (path) => createNodeFileSystem(path),
  fetch: (input, init) => fetch(input, init),
  // Readable by this user only, as the system makes such a folder.
  temporaryDirectory: () => mkdtemp(join(tmpdir(), "napkid-migrate-")),
  signal: controller.signal,
  now: () => Date.now(),
  sleep: (milliseconds) => pause(milliseconds, controller.signal),
  out: lineWriter(process.stdout),
  err: lineWriter(process.stderr),
})
