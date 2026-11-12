import { builtinModules } from "node:module"
import { posix } from "node:path"

// The package boundaries of spec 4.3, as data and as a check over import statements.
// Biome enforces the same rules while editing; this check is the one that fails the build.

export interface Violation {
  readonly file: string
  readonly specifier: string
  readonly rule: string
}

interface Area {
  readonly name: string
  /** Directory of the area, relative to the repository root, with a trailing slash. */
  readonly directory: string
  /** The package the area belongs to; a relative import must not leave it. */
  readonly packageDirectory: string
  readonly forbiddenPackages: readonly string[]
  readonly forbiddenDirectories: readonly string[]
  readonly allowsNodeBuiltins: boolean
}

const AREAS: readonly Area[] = [
  {
    name: "contracts",
    directory: "packages/contracts/",
    packageDirectory: "packages/contracts/",
    forbiddenPackages: ["electron", "react", "react-dom", "@napkid/core", "@napkid/desktop"],
    forbiddenDirectories: [],
    allowsNodeBuiltins: false,
  },
  {
    name: "core",
    directory: "packages/core/",
    packageDirectory: "packages/core/",
    forbiddenPackages: ["electron", "react", "react-dom", "@napkid/desktop"],
    forbiddenDirectories: [],
    allowsNodeBuiltins: true,
  },
  {
    name: "renderer",
    directory: "apps/desktop/src/renderer/",
    packageDirectory: "apps/desktop/",
    forbiddenPackages: ["@napkid/core", "electron"],
    forbiddenDirectories: ["apps/desktop/src/main/", "apps/desktop/src/preload/"],
    allowsNodeBuiltins: false,
  },
  {
    name: "preload",
    directory: "apps/desktop/src/preload/",
    packageDirectory: "apps/desktop/",
    forbiddenPackages: ["@napkid/core", "react", "react-dom"],
    forbiddenDirectories: ["apps/desktop/src/main/", "apps/desktop/src/renderer/"],
    allowsNodeBuiltins: false,
  },
  {
    name: "main",
    directory: "apps/desktop/src/main/",
    packageDirectory: "apps/desktop/",
    forbiddenPackages: ["react", "react-dom"],
    forbiddenDirectories: ["apps/desktop/src/renderer/", "apps/desktop/src/preload/"],
    allowsNodeBuiltins: true,
  },
]

const IMPORT_PATTERNS: readonly RegExp[] = [
  /\b(?:import|export)\b[^'"`;]*?\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g,
]

const TEST_FILE = /\.test\.[cm]?tsx?$/
const BUILTINS: ReadonlySet<string> = new Set(builtinModules)

/** The module specifiers a source file imports, re-exports, or requires, including type-only ones. */
export function findImports(source: string): string[] {
  const specifiers = new Set<string>()
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      if (match[1] !== undefined) {
        specifiers.add(match[1])
      }
    }
  }
  return [...specifiers]
}

function isNodeBuiltin(specifier: string): boolean {
  return specifier.startsWith("node:") || BUILTINS.has(specifier) || BUILTINS.has(specifier.split("/")[0] ?? "")
}

function namesPackage(specifier: string, packageName: string): boolean {
  return specifier === packageName || specifier.startsWith(`${packageName}/`)
}

/** Checks one source file. `file` is relative to the repository root and uses forward slashes. */
export function checkSource(file: string, source: string): Violation[] {
  const area = AREAS.find((candidate) => file.startsWith(candidate.directory))
  if (area === undefined) {
    return []
  }
  const violations: Violation[] = []
  for (const specifier of findImports(source)) {
    const forbiddenPackage = area.forbiddenPackages.find((name) => namesPackage(specifier, name))
    if (forbiddenPackage !== undefined) {
      violations.push({ file, specifier, rule: `${area.name} must not import ${forbiddenPackage}` })
    }
    // Tests run under Node.js whatever the area is, so they may use its built-in modules.
    if (!area.allowsNodeBuiltins && !TEST_FILE.test(file) && isNodeBuiltin(specifier)) {
      violations.push({ file, specifier, rule: `${area.name} must not import Node.js built-in modules` })
    }
    if (specifier.startsWith(".")) {
      const target = posix.join(posix.dirname(file), specifier)
      if (!target.startsWith(area.packageDirectory)) {
        violations.push({ file, specifier, rule: `${area.name} must not import from outside its package` })
      }
      const forbiddenDirectory = area.forbiddenDirectories.find((directory) => `${target}/`.startsWith(directory))
      if (forbiddenDirectory !== undefined) {
        violations.push({ file, specifier, rule: `${area.name} must not import from ${forbiddenDirectory}` })
      }
    }
  }
  return violations
}

const MANIFEST_RULES: Readonly<Record<string, readonly string[]>> = {
  "packages/contracts/package.json": ["electron", "react", "react-dom", "@napkid/core", "@napkid/desktop"],
  "packages/core/package.json": ["electron", "react", "react-dom", "@napkid/desktop"],
}

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]

/** Checks one package manifest: contracts and core must not even list what they must not import. */
export function checkManifest(file: string, manifest: Readonly<Record<string, unknown>>): Violation[] {
  const forbidden = MANIFEST_RULES[file] ?? []
  const listed = DEPENDENCY_FIELDS.flatMap((field) => {
    const value = manifest[field]
    return typeof value === "object" && value !== null ? Object.keys(value) : []
  })
  return forbidden
    .filter((name) => listed.includes(name))
    .map((name) => ({ file, specifier: name, rule: `${file} must not list ${name}` }))
}

export const CHECKED_MANIFESTS: readonly string[] = Object.keys(MANIFEST_RULES)
export const CHECKED_DIRECTORIES: readonly string[] = [...new Set(AREAS.map((area) => area.directory))]
