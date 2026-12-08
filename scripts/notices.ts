// The third-party notices that ship with every build (spec 16.3, 17): the license of each package
// that is bundled into the app, made from the inventory the package manager keeps.

/** A package as `pnpm licenses list --json` describes it. */
export interface InventoryPackage {
  readonly name: string
  readonly versions: readonly string[]
  readonly paths: readonly string[]
  readonly license: string
  readonly author?: string
  readonly homepage?: string
}

/** The inventory: the packages by their license. */
export type Inventory = Readonly<Record<string, readonly InventoryPackage[]>>

/** The licenses that spec section 17 accepts without a note. */
export const ACCEPTED_LICENSES: readonly string[] = ["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause"]

/**
 * Packages under another license, each with the license that `docs/dev/dependencies.md` has a note for.
 * A package that is not here, or that changed its license, stops the build until it has a note.
 */
export const NOTED_LICENSES: Readonly<Record<string, string>> = { tslib: "0BSD" }

export interface Notice {
  readonly name: string
  readonly version: string
  readonly license: string
  readonly author: string | null
  readonly homepage: string | null
  /** The license text that the package ships, or `null` when it ships none. */
  readonly text: string | null
}

/** What stands against shipping the inventory as it is. Empty when nothing does. */
export function licenseProblems(inventory: Inventory): string[] {
  const problems: string[] = []
  for (const [license, packages] of Object.entries(inventory)) {
    if (ACCEPTED_LICENSES.includes(license)) {
      continue
    }
    for (const entry of packages) {
      if (NOTED_LICENSES[entry.name] !== license) {
        problems.push(
          `${entry.name} is under "${license}", which spec section 17 does not accept without a note in docs/dev/dependencies.md.`,
        )
      }
    }
  }
  return problems.sort()
}

/**
 * The file names under which a package ships its license: the word alone, or with what kind of
 * license or text file it is. A file of code that has the word in its name is not one.
 */
const LICENSE_FILE = /^(?:licen[sc]e|copying|notice)(?:[.-][a-z0-9-]+)?(?:\.(?:md|txt|markdown))?$/i
const CODE_FILE = /\.(?:[cm]?[jt]s|json)$/i

/** Which of the files of a package holds its license, or `null` when none does. */
export function licenseFileAmong(names: readonly string[]): string | null {
  const candidates = names
    .filter((name) => LICENSE_FILE.test(name) && !CODE_FILE.test(name))
    .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))
  return candidates[0] ?? null
}

function rank(name: string): number {
  const lower = name.toLowerCase()
  return lower.startsWith("licen") ? 0 : lower.startsWith("copying") ? 1 : 2
}

/** One entry for each version of each package, in the order of their names. */
export function noticesOf(inventory: Inventory, textOf: (path: string) => string | null): Notice[] {
  const notices: Notice[] = []
  for (const packages of Object.values(inventory)) {
    for (const entry of packages) {
      entry.versions.forEach((version, index) => {
        const path = entry.paths[index] ?? entry.paths[0]
        notices.push({
          name: entry.name,
          version,
          license: entry.license,
          author: entry.author ?? null,
          homepage: entry.homepage ?? null,
          text: path === undefined ? null : textOf(path),
        })
      })
    }
  }
  return notices.sort((a, b) =>
    a.name === b.name ? (a.version < b.version ? -1 : a.version > b.version ? 1 : 0) : a.name < b.name ? -1 : 1,
  )
}

const RULE = "-".repeat(78)

/** The packages one after another, each with its license. */
function entries(notices: readonly Notice[]): string[] {
  return notices.flatMap((notice) => [
    RULE,
    `${notice.name} ${notice.version}`,
    `License: ${notice.license}`,
    ...(notice.author === null ? [] : [`Author: ${notice.author}`]),
    ...(notice.homepage === null ? [] : [`Homepage: ${notice.homepage}`]),
    "",
    notice.text === null
      ? `The package ships no license text. It is distributed under the ${notice.license} license.`
      : notice.text.replaceAll("\r\n", "\n").trim(),
    "",
  ])
}

/** The notices as one plain text file. The same inventory gives the same bytes on every system. */
export function renderNotices(notices: readonly Notice[]): string {
  const counts = new Map<string, number>()
  for (const notice of notices) {
    counts.set(notice.license, (counts.get(notice.license) ?? 0) + 1)
  }
  const summary = [...counts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([license, count]) => `${count} under ${license}`)
    .join(", ")
  const head = [
    "napkid: third-party notices",
    "",
    "napkid contains the packages listed below. Each is the work of its authors and is used under",
    "the license named with it, whose text follows where the package ships one.",
    "",
    `${notices.length} packages: ${summary}.`,
    "",
    "The runtime, Electron, and what it is built from come with notices of their own, in the files",
    "LICENSE.electron.txt and LICENSES.chromium.html beside the app.",
    "",
  ]
  return `${[...head, ...entries(notices)].join("\n")}\n`
}

/** The heading of the notices at the end of the migrator's file. What checks the file looks for it. */
export const BUNDLE_NOTICES_HEADING = "napkid-migrate: its license, and third-party notices"

/**
 * The notices that the migrator carries at the end of its one file, every line a comment: the
 * license of napkid, and the packages that are built into the file (migrator spec 30.3). A release
 * artifact carries the notices of what it holds (spec 16.3), and this one is a single file.
 */
export function renderBundleNotices(ownLicense: string, notices: readonly Notice[]): string {
  const lines = [
    BUNDLE_NOTICES_HEADING,
    "",
    "napkid-migrate is a part of napkid and is distributed under this license:",
    "",
    ...ownLicense.replaceAll("\r\n", "\n").trim().split("\n"),
    "",
    "This file contains the packages listed below. Each is the work of its authors and is used under",
    "the license named with it, whose text follows where the package ships one.",
    "",
    ...entries(notices).flatMap((entry) => entry.split("\n")),
  ]
  return `${lines.map((line) => (line === "" ? "//" : `// ${line}`)).join("\n")}\n`
}
