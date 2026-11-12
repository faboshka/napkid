import { spawnSync } from "node:child_process"
import { globSync } from "node:fs"
import { join } from "node:path"

// Type-checks every project of the workspace. Each package and each Electron target has its own
// configuration, because each must see only the environment it runs in (spec 4.6). Projects are found
// by name, so a new one cannot be forgotten.

const root = join(import.meta.dirname, "..")
const compiler = join(root, "node_modules", "typescript", "bin", "tsc")
const projects = globSync(["apps/*/tsconfig*.json", "packages/*/tsconfig*.json", "scripts/tsconfig.json"], {
  cwd: root,
}).sort()

if (projects.length === 0) {
  console.error("No TypeScript project found.")
  process.exit(1)
}

let failures = 0
for (const project of projects) {
  // The compiler's launcher is a script, so it is started through Node.js; Windows cannot spawn it directly.
  const result = spawnSync(process.execPath, [compiler, "--noEmit", "--project", project], {
    cwd: root,
    stdio: "inherit",
  })
  console.log(`${result.status === 0 ? "ok  " : "FAIL"}  ${project.replaceAll("\\", "/")}`)
  if (result.status !== 0) {
    failures += 1
  }
}

process.exit(failures === 0 ? 0 : 1)
