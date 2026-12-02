import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { licenseTextIn, readInventory } from "./inventory.ts"
import { bundleProblems, noticesProblems, releaseFileName } from "./migrator-bundle.ts"
import { type Inventory, licenseProblems, noticesOf, renderBundleNotices } from "./notices.ts"

// Makes the file of the migrator that a release holds (migrator spec 30.3, 30.5): the built program,
// under the version of the app, with its license and the notices of what is built into it at its
// end. It refuses a build that would not run by itself, and a license the dependency policy has no
// note for.

const root = join(import.meta.dirname, "..")
const built = join(root, "apps", "migrator", "dist", "cli.js")
const release = join(root, "apps", "migrator", "release")

function fail(message: string): never {
  console.error(`The migrator was not made ready for a release:\n${message}`)
  process.exit(1)
}

const versionOf = (manifest: string): string =>
  (JSON.parse(readFileSync(join(root, manifest), "utf8")) as { version: string }).version
const version = versionOf("apps/desktop/package.json")
if (versionOf("apps/migrator/package.json") !== version) {
  fail(`  - apps/migrator/package.json does not carry the version of the app, which is ${version}.`)
}
if (!existsSync(built)) {
  fail("  - apps/migrator/dist/cli.js is not there. Run: pnpm migrator:build")
}

const program = readFileSync(built, "utf8")
let inventory: Inventory
try {
  inventory = readInventory("@napkid/migrator")
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
const notices = noticesOf(inventory, licenseTextIn)
const text = `${program.trimEnd()}\n\n${renderBundleNotices(readFileSync(join(root, "LICENSE"), "utf8"), notices)}`
const problems = [
  ...bundleProblems(program),
  ...licenseProblems(inventory),
  ...noticesProblems(
    text,
    notices.map((notice) => notice.name),
  ),
]
if (problems.length > 0) {
  fail(problems.map((problem) => `  - ${problem}`).join("\n"))
}

// Only the file of this version is there afterwards: nothing of an earlier one is taken for it.
rmSync(release, { recursive: true, force: true })
mkdirSync(release, { recursive: true })
const output = join(release, releaseFileName(version))
writeFileSync(output, text)
console.log(
  `The migrator for a release: apps/migrator/release/${releaseFileName(version)}, ${Buffer.byteLength(text)} bytes, with the notices of ${notices.map((notice) => notice.name).join(" and ")}.`,
)
