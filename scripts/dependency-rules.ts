import { builtinModules } from "node:module"
import { posix } from "node:path"

// The package boundaries of spec 4.3 and the offline rule of spec 14.1, as data and as a check over
// import statements.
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
  /** Whether the area may start other programs or open connections itself (spec 14.1). */
  readonly allowsProcessesAndNetwork: boolean
}

const AREAS: readonly Area[] = [
  {
    name: "contracts",
    directory: "packages/contracts/",
    packageDirectory: "packages/contracts/",
    forbiddenPackages: ["electron", "react", "react-dom", "@napkid/core", "@napkid/desktop", "@napkid/migrator"],
    forbiddenDirectories: [],
    allowsNodeBuiltins: false,
    allowsProcessesAndNetwork: false,
  },
  {
    name: "core",
    directory: "packages/core/",
    packageDirectory: "packages/core/",
    forbiddenPackages: ["electron", "react", "react-dom", "@napkid/desktop", "@napkid/migrator"],
    forbiddenDirectories: [],
    allowsNodeBuiltins: true,
    allowsProcessesAndNetwork: false,
  },
  {
    name: "renderer",
    directory: "apps/desktop/src/renderer/",
    packageDirectory: "apps/desktop/",
    forbiddenPackages: ["@napkid/core", "@napkid/migrator", "electron"],
    forbiddenDirectories: ["apps/desktop/src/main/", "apps/desktop/src/preload/"],
    allowsNodeBuiltins: false,
    allowsProcessesAndNetwork: false,
  },
  {
    name: "preload",
    directory: "apps/desktop/src/preload/",
    packageDirectory: "apps/desktop/",
    forbiddenPackages: ["@napkid/core", "@napkid/migrator", "react", "react-dom"],
    forbiddenDirectories: ["apps/desktop/src/main/", "apps/desktop/src/renderer/"],
    allowsNodeBuiltins: false,
    allowsProcessesAndNetwork: false,
  },
  {
    name: "main",
    directory: "apps/desktop/src/main/",
    packageDirectory: "apps/desktop/",
    forbiddenPackages: ["react", "react-dom", "@napkid/migrator"],
    forbiddenDirectories: ["apps/desktop/src/renderer/", "apps/desktop/src/preload/"],
    allowsNodeBuiltins: true,
    allowsProcessesAndNetwork: false,
  },
  {
    // The GitHub migrator: a program of its own, and the only area that reaches out (ADR 0027).
    name: "migrator",
    directory: "apps/migrator/",
    packageDirectory: "apps/migrator/",
    forbiddenPackages: ["electron", "react", "react-dom", "@napkid/desktop"],
    forbiddenDirectories: [],
    allowsNodeBuiltins: true,
    allowsProcessesAndNetwork: true,
  },
]

// The built-in modules that start another program or open a connection. The app, the core, and the
// contracts stay offline (spec 14.1, INV-11), so outside their tests none of them may import one.
const OUTWARD_BUILTINS: ReadonlySet<string> = new Set([
  "child_process",
  "cluster",
  "dgram",
  "dns",
  "http",
  "http2",
  "https",
  "net",
  "tls",
])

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

function isOutwardBuiltin(specifier: string): boolean {
  const name = specifier.startsWith("node:") ? specifier.slice("node:".length) : specifier
  return isNodeBuiltin(specifier) && OUTWARD_BUILTINS.has(name.split("/")[0] ?? "")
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
    } else if (!area.allowsProcessesAndNetwork && !TEST_FILE.test(file) && isOutwardBuiltin(specifier)) {
      violations.push({ file, specifier, rule: `${area.name} must not start programs or open connections` })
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
  "packages/contracts/package.json": [
    "electron",
    "react",
    "react-dom",
    "@napkid/core",
    "@napkid/desktop",
    "@napkid/migrator",
  ],
  "packages/core/package.json": ["electron", "react", "react-dom", "@napkid/desktop", "@napkid/migrator"],
  "apps/desktop/package.json": ["@napkid/migrator"],
  "apps/migrator/package.json": ["electron", "react", "react-dom", "@napkid/desktop"],
}

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]

/** Checks one package manifest: a package must not even list what it must not import. */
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
