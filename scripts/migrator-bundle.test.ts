import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  bundleProblems,
  type Expected,
  FIRST_LINE,
  modulesAskedFor,
  noticesProblems,
  releaseFileName,
  runProblems,
} from "./migrator-bundle.ts"
import { BUNDLE_NOTICES_HEADING, renderBundleNotices } from "./notices.ts"

const root = join(import.meta.dirname, "..")
const versionIn = (manifest: string): string =>
  (JSON.parse(readFileSync(join(root, manifest), "utf8")) as { version: string }).version

describe("the migrator in a release (migrator spec 30.3, 30.5)", () => {
  it("carries the version of the app it is released with, in its manifest and in its name", () => {
    expect(versionIn("apps/migrator/package.json")).toBe(versionIn("apps/desktop/package.json"))
    expect(releaseFileName("1.2.3")).toBe("napkid-migrate-1.2.3.js")
  })
})

describe("what a built file asks its runtime for", () => {
  it("is everything it imports and requires, each once, in order", () => {
    const text = [
      FIRST_LINE,
      'import { createRequire } from "node:module";',
      "import { readFile } from 'node:fs/promises'",
      'import "node:process";',
      'export { a } from "./other.js";',
      'export * from "zod"',
      "var __require = createRequire(import.meta.url);",
      'var buffer = __require("buffer");',
      'const lazy = await import("yaml");',
      "const old = require('node:fs/promises')",
    ].join("\n")
    expect(modulesAskedFor(text)).toEqual([
      "./other.js",
      "buffer",
      "node:fs/promises",
      "node:module",
      "node:process",
      "yaml",
      "zod",
    ])
  })

  it("is nothing that only stands in a comment or in the middle of a line", () => {
    const text = [
      '// import { z } from "zod"',
      ' * import { parse } from "yaml"',
      'const text = "import x from \\"left-pad\\""',
      "const url = import.meta.url",
      "important('not-a-module')",
    ].join("\n")
    expect(modulesAskedFor(text)).toEqual([])
  })
})

describe("a built file that is the whole program", () => {
  const whole = `${FIRST_LINE}\nimport { join } from "node:path";\nvar p = __require("process");\nvar b = __require("buffer");\n`

  it("begins with the line that lets a system start it, and asks for nothing but Node.js", () => {
    expect(bundleProblems(whole)).toEqual([])
  })

  it("is not one without its first line, or with the line anywhere else", () => {
    const expected = [`The file does not begin with the line "${FIRST_LINE}", which lets a system start it.`]
    expect(bundleProblems(whole.slice(FIRST_LINE.length + 1))).toEqual(expected)
    expect(bundleProblems(`\n${whole}`)).toEqual(expected)
    expect(bundleProblems(`${FIRST_LINE} --inspect\n`)).toEqual(expected)
  })

  it("is not one when it asks for a package, a file beside it, or a part of the repository", () => {
    const text = `${whole}import { z } from "zod";\nimport "./chunk.js";\nconst core = await import("@napkid/core");\n`
    expect(bundleProblems(text)).toEqual([
      'The file asks for "./chunk.js", which is no part of Node.js: it would not run by itself.',
      'The file asks for "@napkid/core", which is no part of Node.js: it would not run by itself.',
      'The file asks for "zod", which is no part of Node.js: it would not run by itself.',
    ])
  })
})

describe("the notices a released file carries (spec 16.3)", () => {
  const YAML = { name: "yaml", version: "2.9.1", license: "ISC", author: null, homepage: null, text: "ISC text" }
  const ZOD = { name: "zod", version: "4.6.7", license: "MIT", author: null, homepage: null, text: "zod text" }
  const notices = [YAML, ZOD]
  const carried = `${FIRST_LINE}\nconsole.log(1)\n\n${renderBundleNotices("MIT License\n\nCopyright (c) napkid\n", notices)}`

  it("are its own license and an entry for each package that is built into it", () => {
    expect(noticesProblems(carried, ["yaml", "zod"])).toEqual([])
  })

  it("are missing as a whole from a file without them", () => {
    expect(noticesProblems(`${FIRST_LINE}\nconsole.log("${BUNDLE_NOTICES_HEADING}")\n`, ["yaml"])).toEqual([
      "The file does not carry its license and the notices of what is built into it.",
    ])
  })

  it("lack a package that has no entry, also when another one begins with its name", () => {
    expect(noticesProblems(carried, ["yaml", "zo", "zod", "left-pad"])).toEqual([
      "The notices of the file do not name zo, which is built into it.",
      "The notices of the file do not name left-pad, which is built into it.",
    ])
  })

  it("lack the license of napkid when only the packages are there", () => {
    const other = `${FIRST_LINE}\n\n${renderBundleNotices("Some other terms\n", [YAML])}`
    expect(noticesProblems(other, ["yaml"])).toEqual(["The notices of the file do not hold the license of napkid."])
  })
})

describe("what a start of the program must show", () => {
  const expected: Expected = {
    what: "Asked for its version",
    status: 0,
    stdout: /^napkid-migrate 1\.0\.0\n$/,
    stderr: /^$/,
  }

  it("is met by a run that shows it", () => {
    expect(runProblems(expected, { status: 0, stdout: "napkid-migrate 1.0.0\n", stderr: "" })).toEqual([])
  })

  it("is missed by another exit code, by other output, and by a word of failure, each said", () => {
    expect(runProblems(expected, { status: 1, stdout: "napkid-migrate 1.0.0\n", stderr: "" })).toEqual([
      "Asked for its version: it ended with code 1, and 0 was expected.",
    ])
    expect(runProblems(expected, { status: null, stdout: "napkid-migrate 2.0.0\n", stderr: "Oops" })).toEqual([
      "Asked for its version: it ended with code null, and 0 was expected.",
      'Asked for its version: it wrote "napkid-migrate 2.0.0\\n", which is not /^napkid-migrate 1\\.0\\.0\\n$/.',
      'Asked for its version: it said "Oops" of its failure, which is not /^$/.',
    ])
  })

  it("shows the beginning of an answer that is long", () => {
    const [problem] = runProblems(expected, { status: 0, stdout: "x".repeat(500), stderr: "" })
    expect(problem).toBe(
      `Asked for its version: it wrote "${"x".repeat(200)}...", which is not /^napkid-migrate 1\\.0\\.0\\n$/.`,
    )
  })
})
