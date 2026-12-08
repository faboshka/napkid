import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { docPathExists, findDocPaths, isRead, isWalked } from "./doc-paths.ts"

// Fails when a file of the repository names a path under docs/ that is not there (spec 20.3): a comment
// that points to a note, a message that names a page, a path in CLAUDE.md. The links between the
// documents are checked by lychee (pnpm check:links); this covers what is no link, in files that
// lychee does not read.

const root = join(import.meta.dirname, "..")

const listings = new Map<string, readonly string[] | undefined>()
function namesIn(directory: string): readonly string[] | undefined {
  if (!listings.has(directory)) {
    let names: readonly string[] | undefined
    try {
      names = readdirSync(join(root, directory))
    } catch {
      names = undefined
    }
    listings.set(directory, names)
  }
  return listings.get(directory)
}

function filesUnder(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`
    if (entry.isDirectory()) {
      if (isWalked(path)) {
        files.push(...filesUnder(path))
      }
    } else if (entry.isFile() && isRead(path)) {
      files.push(path)
    }
  }
  return files
}

const files = filesUnder("").sort()
let paths = 0
let findings = 0
for (const file of files) {
  for (const mention of findDocPaths(readFileSync(join(root, file), "utf8"))) {
    paths += 1
    if (!docPathExists(mention.path, namesIn)) {
      console.error(`${file}:${mention.line}:${mention.column}: ${mention.path} is not there`)
      findings += 1
    }
  }
}

if (findings > 0) {
  console.error(`\n${findings} path(s) under docs/ that do not exist, in ${files.length} file(s) read.`)
  process.exit(1)
}
console.log(`Every path under docs/ that a file names is there (${paths} paths in ${files.length} files).`)
