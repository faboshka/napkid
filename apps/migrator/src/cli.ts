import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createNodeFileSystem } from "@napkid/core"
import { createProcessRunner } from "./github/gh.ts"
import { main } from "./main.ts"

// The program itself: the one place where the migrator touches the process it runs in.

const controller = new AbortController()
// Ctrl+C and a request to end: the running `gh` is ended, and what was written is removed (spec 22.4).
for (const signal of ["SIGINT", "SIGTERM"] as const) {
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
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
})
