import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { type Inventory, licenseFileAmong } from "./notices.ts"

// The production dependencies as the package manager knows them, for the scripts that write notices.

/**
 * The inventory of the whole workspace, or of one package of it with everything it depends on.
 * Throws with the reason when it cannot be made.
 */
export function readInventory(only: string | null): Inventory {
  const packageManager = process.env.npm_execpath
  if (packageManager === undefined) {
    throw new Error("Run this through the package manager, as a script of package.json.")
  }
  const listing = [...(only === null ? ["--recursive"] : ["--filter", only]), "licenses", "list", "--prod", "--json"]
  // The package manager is either a script, which needs Node.js to start it, or a standalone executable.
  const run = /\.[cm]?js$/.test(packageManager)
    ? spawnSync(process.execPath, [packageManager, ...listing], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    : spawnSync(packageManager, listing, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  if (run.status !== 0) {
    throw new Error(`The inventory of the dependencies could not be made:\n${run.stderr}`)
  }
  return JSON.parse(run.stdout) as Inventory
}

/** The license text that a package ships in its directory, or null when it ships none. */
export function licenseTextIn(directory: string): string | null {
  try {
    const name = licenseFileAmong(readdirSync(directory))
    return name === null ? null : readFileSync(join(directory, name), "utf8")
  } catch {
    return null
  }
}
