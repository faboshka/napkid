import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { licenseTextIn, readInventory } from "./inventory.ts"
import { type Inventory, licenseProblems, noticesOf, renderNotices } from "./notices.ts"

// Writes the third-party notices that every build ships (spec 16.3, 17), from the inventory of the
// production dependencies, and refuses a license that the dependency policy has no note for.

const output = join(import.meta.dirname, "..", "apps", "desktop", "build", "THIRD-PARTY-NOTICES.txt")

let inventory: Inventory
try {
  inventory = readInventory(null)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
const problems = licenseProblems(inventory)
if (problems.length > 0) {
  console.error(`The notices were not written:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`)
  process.exit(1)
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
