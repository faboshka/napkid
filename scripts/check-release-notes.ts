import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { findWrappedLines } from "./release-notes.ts"

// Fails when a paragraph or an item of a list in the notes of a release runs over more than one line
// (spec 20.3). The release workflow hands the file to GitHub as the text of the release, and GitHub
// shows that text with every line break of the file (ADR 0038).

const root = join(import.meta.dirname, "..")
const directory = "docs/releases"
const files = readdirSync(join(root, directory))
  .filter((name) => name.endsWith(".md"))
  .sort()
  .map((name) => `${directory}/${name}`)

// Every release has its notes (spec 16.3), so a folder without any means that the check looks in the
// wrong place. It does not pass by reading nothing.
if (files.length === 0) {
  console.error(`${directory}/ holds no notes of a release.`)
  process.exit(1)
}

let findings = 0
for (const file of files) {
  for (const line of findWrappedLines(readFileSync(join(root, file), "utf8"))) {
    console.error(`${file}:${line}: goes on with the line before it`)
    findings += 1
  }
}

if (findings > 0) {
  console.error(
    `\n${findings} line(s) that go on with the line before them, in ${files.length} file(s). GitHub shows the ` +
      "notes of a release with every line break of the file: write each paragraph and each item of a list in " +
      "one line.",
  )
  process.exit(1)
}
console.log(`The notes of every release have one line for each paragraph and item (${files.length} file(s) checked).`)
