import { describe, expect, it } from "vitest"
import { docPathExists, findDocPaths, isRead, isWalked } from "./doc-paths.ts"

// The check reads this file too. A made-up path is therefore put together from its parts, so that it
// stands nowhere here as a whole.
const docs = "docs"

describe("findDocPaths", () => {
  it("finds a path in a comment, with its place", () => {
    expect(findDocPaths(`const a = 1\n  // Why: see ${docs}/nowhere/a-note.md for the measurements.\n`)).toEqual([
      { line: 2, column: 15, path: `${docs}/nowhere/a-note.md` },
    ])
  })

  it("finds every path of a line", () => {
    expect(findDocPaths(`(${docs}/a.md, ${docs}/b/c.md)`).map((mention) => mention.path)).toEqual([
      `${docs}/a.md`,
      `${docs}/b/c.md`,
    ])
  })

  it("leaves out the full stop that ends a sentence, and keeps the slash of a folder", () => {
    const text = `It is in ${docs}/nowhere/page.md. The folder is ${docs}/nowhere/.`
    expect(findDocPaths(text).map((mention) => mention.path)).toEqual([`${docs}/nowhere/page.md`, `${docs}/nowhere/`])
  })

  it("takes a version number in a name as part of the name", () => {
    expect(findDocPaths(`${docs}/releases/1.0.0.md`).map((mention) => mention.path)).toEqual([
      `${docs}/releases/1.0.0.md`,
    ])
  })

  it("stops where a placeholder begins", () => {
    const text = `${docs}/releases/\${version}.md and ${docs}/releases/<version>.md`
    expect(findDocPaths(text).map((mention) => mention.path)).toEqual([`${docs}/releases/`, `${docs}/releases/`])
  })

  it("does not take the end of a longer path or of an address", () => {
    const longer = [`../${docs}/a.md`, `https://example.com/${docs}/a.md`, `apps/${docs}/a.md`, `my${docs}/a.md`]
    expect(findDocPaths(longer.join("\n"))).toEqual([])
  })

  it("finds nothing where only the folder itself is named", () => {
    expect(findDocPaths(`Everything under ${docs}/ is read, and ${docs}/**/* is the pattern.`)).toEqual([])
  })

  it("counts the column in characters", () => {
    expect(findDocPaths(`\u{1f600} ${docs}/a.md`)).toEqual([{ line: 1, column: 3, path: `${docs}/a.md` }])
  })
})

describe("isWalked", () => {
  it("goes into the folders that hold code, workflows, rules, and documents", () => {
    for (const directory of ["apps", "apps/desktop/src", "scripts", ".github", ".claude", docs, `${docs}/_internal`]) {
      expect(isWalked(directory), directory).toBe(true)
    }
  })

  it("stays out of build output, reports, test data, and the folders of tools", () => {
    const left = [
      "node_modules",
      "apps/desktop/node_modules",
      "apps/desktop/out",
      "apps/migrator/dist",
      "coverage",
      "packages/core/fixtures",
      "apps/desktop/build",
      ".git",
      ".idea",
    ]
    for (const directory of left) {
      expect(isWalked(directory), directory).toBe(false)
    }
  })
})

describe("isRead", () => {
  it("reads code, workflows, configuration, and documents", () => {
    const read = [
      "scripts/notices.ts",
      "apps/desktop/src/renderer/App.tsx",
      ".github/workflows/ci.yml",
      "pnpm-workspace.yaml",
      "lychee.toml",
      "CLAUDE.md",
      "scripts/docs-ascii-allowlist.txt",
      `${docs}/dev/ci.md`,
      `${docs}/_internal/spec.md`,
    ]
    for (const file of read) {
      expect(isRead(file), file).toBe(true)
    }
  })

  it("does not read the lockfile, data, or pictures", () => {
    for (const file of ["pnpm-lock.yaml", "package.json", ".github/images/board-light.png", "LICENSE"]) {
      expect(isRead(file), file).toBe(false)
    }
  })

  it("does not read the records, which name a file by the path it had at the time", () => {
    const records = [
      `${docs}/_internal/progress.md`,
      `${docs}/_internal/adr/0002-packaging-and-bundling.md`,
      `${docs}/_internal/notes/2026-11-12-phase-0-findings.md`,
    ]
    for (const file of records) {
      expect(isRead(file), file).toBe(false)
    }
  })
})

describe("docPathExists", () => {
  const tree: Record<string, readonly string[]> = {
    "": [docs, "README.md"],
    [docs]: ["README.md", "dev", "_internal"],
    [`${docs}/dev`]: ["ci.md"],
    [`${docs}/_internal`]: ["adr"],
    [`${docs}/_internal/adr`]: ["0002-packaging-and-bundling.md", "README.md"],
  }
  const namesIn = (directory: string) => tree[directory]

  it("finds a file, and a folder with or without its slash", () => {
    expect(docPathExists(`${docs}/dev/ci.md`, namesIn)).toBe(true)
    expect(docPathExists(`${docs}/dev`, namesIn)).toBe(true)
    expect(docPathExists(`${docs}/dev/`, namesIn)).toBe(true)
  })

  it("does not find what is not there, nor anything below a file", () => {
    expect(docPathExists(`${docs}/dev/testing.md`, namesIn)).toBe(false)
    expect(docPathExists(`${docs}/ci.md`, namesIn)).toBe(false)
    expect(docPathExists(`${docs}/README.md/ci.md`, namesIn)).toBe(false)
  })

  it("takes a name letter for letter, as Linux does", () => {
    expect(docPathExists(`${docs}/Dev/ci.md`, namesIn)).toBe(false)
    expect(docPathExists(`${docs}/dev/CI.md`, namesIn)).toBe(false)
  })

  it("finds a decision record that is named by its number alone", () => {
    expect(docPathExists(`${docs}/_internal/adr/0002`, namesIn)).toBe(true)
    expect(docPathExists(`${docs}/_internal/adr/0003`, namesIn)).toBe(false)
    expect(docPathExists(`${docs}/_internal/0002/README.md`, namesIn)).toBe(false)
  })
})
