import { describe, expect, it } from "vitest"
import {
  BUNDLE_NOTICES_HEADING,
  type Inventory,
  licenseFileAmong,
  licenseProblems,
  noticesOf,
  renderBundleNotices,
  renderNotices,
} from "./notices.ts"

const INVENTORY: Inventory = {
  MIT: [
    { name: "zeta", versions: ["2.0.0"], paths: ["/store/zeta"], license: "MIT", author: "Z. Author" },
    {
      name: "alpha",
      versions: ["1.2.0", "1.10.0"],
      paths: ["/store/alpha-1.2.0", "/store/alpha-1.10.0"],
      license: "MIT",
      homepage: "https://example.invalid/alpha",
    },
  ],
  ISC: [{ name: "middle", versions: ["0.1.0"], paths: ["/store/middle"], license: "ISC" }],
}

const TEXTS: Record<string, string> = {
  "/store/zeta": "MIT License\r\n\r\nCopyright (c) Z. Author\r\n",
  "/store/alpha-1.2.0": "MIT License\n\nCopyright (c) the alpha authors, 1.2\n\n\n",
  "/store/alpha-1.10.0": "MIT License\n\nCopyright (c) the alpha authors, 1.10\n",
}
const textOf = (path: string): string | null => TEXTS[path] ?? null

describe("third-party notices (spec 16.3, 17)", () => {
  it("accepts the licenses of the dependency policy, and a package under another one only with its note", () => {
    expect(licenseProblems(INVENTORY)).toEqual([])
    expect(
      licenseProblems({ "Apache-2.0": [{ name: "a", versions: ["1"], paths: [], license: "Apache-2.0" }] }),
    ).toEqual([])
    expect(licenseProblems({ "0BSD": [{ name: "tslib", versions: ["2"], paths: [], license: "0BSD" }] })).toEqual([])

    const refused = licenseProblems({
      "GPL-3.0": [{ name: "copyleft", versions: ["1"], paths: [], license: "GPL-3.0" }],
      // The note is for one package under one license: neither another package nor another license passes.
      "0BSD": [{ name: "other", versions: ["1"], paths: [], license: "0BSD" }],
      Unlicense: [{ name: "tslib", versions: ["3"], paths: [], license: "Unlicense" }],
      MIT: [{ name: "fine", versions: ["1"], paths: [], license: "MIT" }],
    })
    expect(refused).toHaveLength(3)
    expect(refused.join("\n")).toContain('copyleft is under "GPL-3.0"')
    expect(refused.join("\n")).toContain('other is under "0BSD"')
    expect(refused.join("\n")).toContain('tslib is under "Unlicense"')
    expect(refused.join("\n")).not.toContain("fine")
  })

  it("finds the license among the files of a package, whatever it is called", () => {
    expect(licenseFileAmong(["index.js", "LICENSE", "README.md"])).toBe("LICENSE")
    expect(licenseFileAmong(["license.md", "package.json"])).toBe("license.md")
    expect(licenseFileAmong(["LICENCE.txt"])).toBe("LICENCE.txt")
    expect(licenseFileAmong(["LICENSE-MIT", "NOTICE", "COPYING"])).toBe("LICENSE-MIT")
    expect(licenseFileAmong(["NOTICE", "COPYING"])).toBe("COPYING")
    expect(licenseFileAmong(["NOTICE.txt"])).toBe("NOTICE.txt")
    // A file that only has the word in its name is not the license.
    expect(
      licenseFileAmong(["licenses.js", "license-checker.js", "license.js", "unlicensed.md", "README.md"]),
    ).toBeNull()
    expect(licenseFileAmong(["LICENSE-MIT.txt", "license.json"])).toBe("LICENSE-MIT.txt")
    expect(licenseFileAmong(["LICENSE.APACHE2"])).toBe("LICENSE.APACHE2")
    expect(licenseFileAmong([])).toBeNull()
  })

  it("lists every version of every package once, in the order of their names, each with its own text", () => {
    const notices = noticesOf(INVENTORY, textOf)
    expect(notices.map((notice) => `${notice.name} ${notice.version}`)).toEqual([
      "alpha 1.10.0",
      "alpha 1.2.0",
      "middle 0.1.0",
      "zeta 2.0.0",
    ])
    expect(notices[0]?.text).toContain("1.10")
    expect(notices[1]?.text).toContain("1.2")
    expect(notices[2]).toMatchObject({ license: "ISC", author: null, homepage: null, text: null })
    expect(notices[3]).toMatchObject({ author: "Z. Author", homepage: null })
  })

  it("renders one text file that is the same bytes wherever it is made", () => {
    const text = renderNotices(noticesOf(INVENTORY, textOf))
    expect(text.startsWith("napkid: third-party notices\n")).toBe(true)
    expect(text).toContain("4 packages: 1 under ISC, 3 under MIT.")
    expect(text).toContain("LICENSE.electron.txt")
    expect(text).toContain(
      ["alpha 1.10.0", "License: MIT", "Homepage: https://example.invalid/alpha", "", "MIT License"].join("\n"),
    )
    expect(text).toContain(["zeta 2.0.0", "License: MIT", "Author: Z. Author", "", "MIT License"].join("\n"))
    // A package without a text of its own is still named, with its license.
    expect(text).toContain("The package ships no license text. It is distributed under the ISC license.")
    // Line endings of the packages' files do not get into the file, and it ends with one line end.
    expect(text.includes("\r")).toBe(false)
    expect(text.endsWith("\n")).toBe(true)
    expect(text.endsWith("\n\n\n")).toBe(false)
    expect(renderNotices(noticesOf(INVENTORY, textOf))).toBe(text)
  })
})

describe("the notices at the end of the migrator's one file (migrator spec 30.3)", () => {
  const own = "MIT License\r\n\r\nCopyright (c) the authors of napkid\r\n"
  const text = renderBundleNotices(own, noticesOf(INVENTORY, textOf))

  it("are comment lines and nothing else, whatever a license text holds", () => {
    const closing = renderBundleNotices("Ends a comment: */ and begins one: /*\n", [])
    for (const line of [...text.split("\n"), ...closing.split("\n")].filter((one) => one !== "")) {
      expect(line === "//" || line.startsWith("// ")).toBe(true)
    }
    expect(text.endsWith("\n")).toBe(true)
    expect(text).not.toContain("\r")
  })

  it("begin with their heading, hold the license of napkid, and then every package with its own", () => {
    const lines = text.split("\n")
    expect(lines.slice(0, 7)).toEqual([
      `// ${BUNDLE_NOTICES_HEADING}`,
      "//",
      "// napkid-migrate is a part of napkid and is distributed under this license:",
      "//",
      "// MIT License",
      "//",
      "// Copyright (c) the authors of napkid",
    ])
    const entries = lines.filter((line) => /^\/\/ (alpha|middle|zeta) [0-9]/.test(line))
    expect(entries).toEqual(["// alpha 1.10.0", "// alpha 1.2.0", "// middle 0.1.0", "// zeta 2.0.0"])
    expect(text).toContain(
      "// alpha 1.2.0\n// License: MIT\n// Homepage: https://example.invalid/alpha\n//\n// MIT License\n",
    )
    expect(text).toContain("// middle 0.1.0\n// License: ISC\n//\n// The package ships no license text.")
  })

  it("are the same bytes wherever they are made", () => {
    expect(renderBundleNotices(own.replaceAll("\r\n", "\n"), noticesOf(INVENTORY, textOf))).toBe(text)
  })
})
