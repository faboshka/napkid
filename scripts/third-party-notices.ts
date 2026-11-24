import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { type Inventory, licenseFileAmong, licenseProblems, noticesOf, renderNotices } from "./notices.ts"

// Writes the third-party notices that every build ships (spec 16.3, 17), from the inventory of the
// production dependencies, and refuses a license that the dependency policy has no note for.

const output = join(import.meta.dirname, "..", "apps", "desktop", "build", "THIRD-PARTY-NOTICES.txt")
const packageManager = process.env.npm_execpath

if (packageManager === undefined) {
  console.error("Run this through the package manager: pnpm notices")
  process.exit(1)
}

// The package manager is either a script, which needs Node.js to start it, or a standalone executable.
const listing = ["--recursive", "licenses", "list", "--prod", "--json"]
const run = /\.[cm]?js$/.test(packageManager)
  ? spawnSync(process.execPath, [packageManager, ...listing], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  : spawnSync(packageManager, listing, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
if (run.status !== 0) {
  console.error(`The inventory of the dependencies could not be made:\n${run.stderr}`)
  process.exit(run.status ?? 1)
}

const inventory = JSON.parse(run.stdout) as Inventory
const problems = licenseProblems(inventory)
if (problems.length > 0) {
  console.error(`The notices were not written:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`)
  process.exit(1)
}

function licenseTextIn(directory: string): string | null {
  try {
    const name = licenseFileAmong(readdirSync(directory))
    return name === null ? null : readFileSync(join(directory, name), "utf8")
  } catch {
    return null
  }
}

const notices = noticesOf(inventory, licenseTextIn)
mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, renderNotices(notices))
const without = notices.filter((notice) => notice.text === null).map((notice) => notice.name)
console.log(
  `Third-party notices: ${notices.length} packages${
    without.length === 0
      ? ""
      : `, ${without.length} of them without a license text of their own (${without.join(", ")})`
  }.`,
)
