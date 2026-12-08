import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { findNonAscii, isAllowed, parseAllowList } from "./docs-ascii.ts"

// Fails when README.md, SECURITY.md, or anything under docs/ contains a character outside ASCII
// (spec 20.3). The rare unavoidable character is listed in scripts/docs-ascii-allowlist.txt.

const root = join(import.meta.dirname, "..")
const allowList = parseAllowList(readFileSync(join(import.meta.dirname, "docs-ascii-allowlist.txt"), "utf8"))
const files = [
  "README.md",
  "SECURITY.md",
  ...globSync("docs/**/*", { cwd: root, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(root.length + 1)
        .replaceAll("\\", "/"),
    ),
].sort()

let findings = 0
for (const file of files) {
  let text: string
  try {
    text = readFileSync(join(root, file), "utf8")
  } catch {
    console.error(`${file}: cannot be read`)
    findings += 1
    continue
  }
  for (const found of findNonAscii(text)) {
    if (!isAllowed(allowList, file, found.codePoint)) {
      console.error(`${file}:${found.line}:${found.column}: non-ASCII character ${found.codePoint}`)
      findings += 1
    }
  }
}

if (findings > 0) {
  console.error(`\n${findings} problem(s) in ${files.length} file(s).`)
  process.exit(1)
}
console.log(`Documentation is ASCII-only (${files.length} files checked).`)
