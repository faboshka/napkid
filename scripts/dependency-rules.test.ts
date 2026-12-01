import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { CHECKED_DIRECTORIES, CHECKED_MANIFESTS, checkManifest, checkSource, findImports } from "./dependency-rules.ts"

const root = join(import.meta.dirname, "..")

describe("findImports", () => {
  it("finds static, type-only, side-effect, re-exported, dynamic, and required modules", () => {
    const source = `
      import a from "module-a"
      import type { B } from "module-b"
      import { c,
        d } from 'module-c'
      import "module-d"
      export { e } from "module-e"
      export * from "module-f"
      const g = await import("module-g")
      const h = require("module-h")
    `
    expect(findImports(source).sort()).toEqual(
      ["module-a", "module-b", "module-c", "module-d", "module-e", "module-f", "module-g", "module-h"].sort(),
    )
  })

  it("does not mistake ordinary code for an import", () => {
    expect(findImports(`const from = "x"; export const important = from; const text = 'y'`)).toEqual([])
  })
})

describe("the check catches every forbidden direction of spec 4.3", () => {
  const rules = (file: string, source: string) => checkSource(file, source).map((violation) => violation.rule)

  it("renderer -> core", () => {
    expect(rules("apps/desktop/src/renderer/features/board/Board.tsx", `import { x } from "@napkid/core"`)).toEqual([
      "renderer must not import @napkid/core",
    ])
    expect(rules("apps/desktop/src/renderer/a.ts", `import type { X } from "@napkid/core/issues"`)).toHaveLength(1)
    expect(rules("apps/desktop/src/renderer/a.ts", `const core = await import("@napkid/core")`)).toHaveLength(1)
    expect(rules("apps/desktop/src/renderer/a.ts", `import { x } from "../../../../packages/core/src/index"`)).toEqual([
      "renderer must not import from outside its package",
    ])
  })

  it("renderer -> Electron, Node.js, main, and preload", () => {
    expect(rules("apps/desktop/src/renderer/a.ts", `import { ipcRenderer } from "electron"`)).toHaveLength(1)
    expect(rules("apps/desktop/src/renderer/a.ts", `import { readFile } from "node:fs/promises"`)).toHaveLength(1)
    expect(rules("apps/desktop/src/renderer/a.ts", `import fs from "fs"`)).toHaveLength(1)
    expect(rules("apps/desktop/src/renderer/a.ts", `import { x } from "../main/theme"`)).toHaveLength(1)
    expect(rules("apps/desktop/src/renderer/app/a.ts", `import { x } from "../../preload/index"`)).toHaveLength(1)
  })

  it("core -> desktop, Electron, and React", () => {
    expect(rules("packages/core/src/a.ts", `import { app } from "electron"`)).toHaveLength(1)
    expect(rules("packages/core/src/a.ts", `import { useState } from "react"`)).toHaveLength(1)
    expect(rules("packages/core/src/a.ts", `import { x } from "@napkid/desktop"`)).toHaveLength(1)
    expect(rules("packages/core/src/a.ts", `import { x } from "../../../apps/desktop/src/main/index"`)).toHaveLength(1)
  })

  it("contracts -> desktop, core, Electron, React, and Node.js", () => {
    expect(rules("packages/contracts/src/a.ts", `import { x } from "@napkid/core"`)).toHaveLength(1)
    expect(rules("packages/contracts/src/a.ts", `import { x } from "@napkid/desktop"`)).toHaveLength(1)
    expect(rules("packages/contracts/src/a.ts", `import type { IpcMain } from "electron"`)).toHaveLength(1)
    expect(rules("packages/contracts/src/a.ts", `import type { ReactNode } from "react"`)).toHaveLength(1)
    expect(rules("packages/contracts/src/a.ts", `import { readFile } from "node:fs/promises"`)).toHaveLength(1)
    expect(rules("packages/contracts/src/a.ts", `import { x } from "../../core/src/index"`)).toHaveLength(1)
  })

  it("preload -> core and main", () => {
    expect(rules("apps/desktop/src/preload/index.ts", `import { x } from "@napkid/core"`)).toHaveLength(1)
    expect(rules("apps/desktop/src/preload/index.ts", `import { x } from "../main/index"`)).toHaveLength(1)
  })

  it("main -> renderer and React", () => {
    expect(rules("apps/desktop/src/main/index.ts", `import { App } from "../renderer/app/App"`)).toHaveLength(1)
    expect(rules("apps/desktop/src/main/index.ts", `import { createElement } from "react"`)).toHaveLength(1)
  })

  it("the app, the core, and the contracts -> the migrator", () => {
    for (const [file, area] of [
      ["packages/contracts/src/a.ts", "contracts"],
      ["packages/core/src/a.ts", "core"],
      ["apps/desktop/src/renderer/a.ts", "renderer"],
      ["apps/desktop/src/preload/a.ts", "preload"],
      ["apps/desktop/src/main/a.ts", "main"],
    ] as const) {
      expect(rules(file, `import { x } from "@napkid/migrator"`)).toEqual([`${area} must not import @napkid/migrator`])
      expect(rules(file, `const x = await import("@napkid/migrator/github")`)).toHaveLength(1)
    }
    expect(rules("packages/core/src/a.ts", `import { x } from "../../../apps/migrator/src/cli"`)).toEqual([
      "core must not import from outside its package",
    ])
  })

  it("migrator -> desktop, Electron, and React", () => {
    expect(rules("apps/migrator/src/a.ts", `import { x } from "@napkid/desktop"`)).toHaveLength(1)
    expect(rules("apps/migrator/src/a.ts", `import { app } from "electron"`)).toHaveLength(1)
    expect(rules("apps/migrator/src/a.ts", `import { useState } from "react"`)).toHaveLength(1)
    expect(rules("apps/migrator/src/a.ts", `import { x } from "../../desktop/src/main/index"`)).toHaveLength(1)
  })
})

describe("the check keeps the app, the core, and the contracts offline (spec 14.1)", () => {
  const rules = (file: string, source: string) => checkSource(file, source).map((violation) => violation.rule)
  const outward = [
    "node:child_process",
    "child_process",
    "node:cluster",
    "node:dgram",
    "node:dns",
    "node:dns/promises",
    "node:http",
    "node:http2",
    "node:https",
    "https",
    "node:net",
    "node:tls",
  ]

  it("INV-11: core and main -> a module that starts programs or opens connections", () => {
    for (const specifier of outward) {
      expect(rules("packages/core/src/a.ts", `import { x } from "${specifier}"`)).toEqual([
        "core must not start programs or open connections",
      ])
      expect(rules("apps/desktop/src/main/a.ts", `const x = await import("${specifier}")`)).toEqual([
        "main must not start programs or open connections",
      ])
    }
  })

  it("names such a module once where no built-in module is allowed at all", () => {
    for (const file of [
      "packages/contracts/src/a.ts",
      "apps/desktop/src/renderer/a.ts",
      "apps/desktop/src/preload/a.ts",
    ]) {
      expect(rules(file, `import { request } from "node:https"`)).toHaveLength(1)
    }
  })

  it("leaves a test free to start a program, and the other built-in modules to core and main", () => {
    expect(checkSource("packages/core/src/a.test.ts", `import { spawnSync } from "node:child_process"`)).toEqual([])
    expect(checkSource("apps/desktop/src/main/a.test.ts", `import { createServer } from "node:http"`)).toEqual([])
    const others = `import { join } from "node:path"\nimport { hostname } from "node:os"\nimport { open } from "node:fs/promises"`
    expect(checkSource("packages/core/src/a.ts", others)).toEqual([])
    expect(checkSource("apps/desktop/src/main/a.ts", others)).toEqual([])
  })

  it("INV-11: the linter refuses the functions that open a connection in the same places", () => {
    interface Override {
      readonly includes?: readonly string[]
      readonly linter?: {
        readonly rules?: {
          readonly style?: {
            readonly noRestrictedGlobals?: {
              readonly level?: string
              readonly options?: { readonly deniedGlobals?: Record<string, string> }
            }
          }
        }
      }
    }
    const biome = JSON.parse(readFileSync(join(root, "biome.json"), "utf8")) as { overrides?: readonly Override[] }
    const rule = (biome.overrides ?? []).find(
      (override) => override.linter?.rules?.style?.noRestrictedGlobals !== undefined,
    )
    expect(rule?.includes).toEqual(["packages/core/**", "packages/contracts/**", "apps/desktop/src/**"])
    expect(rule?.linter?.rules?.style?.noRestrictedGlobals?.level).toBe("error")
    expect(Object.keys(rule?.linter?.rules?.style?.noRestrictedGlobals?.options?.deniedGlobals ?? {}).sort()).toEqual([
      "EventSource",
      "WebSocket",
      "XMLHttpRequest",
      "fetch",
    ])
  })
})

describe("the check accepts what spec 4.3 allows", () => {
  it("main -> core, contracts, Electron, and Node.js", () => {
    const source = `
      import { x } from "@napkid/core"
      import { y } from "@napkid/contracts"
      import { app } from "electron"
      import { join } from "node:path"
      import { z } from "./window"
    `
    expect(checkSource("apps/desktop/src/main/index.ts", source)).toEqual([])
  })

  it("renderer and preload -> contracts", () => {
    expect(checkSource("apps/desktop/src/renderer/a.tsx", `import { ok } from "@napkid/contracts"`)).toEqual([])
    expect(
      checkSource("apps/desktop/src/preload/index.ts", `import { IPC_CHANNELS } from "@napkid/contracts/channels"`),
    ).toEqual([])
    expect(checkSource("apps/desktop/src/preload/index.ts", `import { contextBridge } from "electron"`)).toEqual([])
  })

  it("core -> contracts and Node.js", () => {
    const source = `import { err } from "@napkid/contracts"\nimport { readFile } from "node:fs/promises"`
    expect(checkSource("packages/core/src/a.ts", source)).toEqual([])
  })

  it("Node.js built-in modules in a test, whatever the area", () => {
    expect(checkSource("apps/desktop/src/renderer/a.test.tsx", `import { join } from "node:path"`)).toEqual([])
    expect(checkSource("packages/contracts/src/a.test.ts", `import { join } from "node:path"`)).toEqual([])
  })

  it("migrator -> core, contracts, Node.js, and the modules that start programs and open connections", () => {
    const source = `
      import { x } from "@napkid/core"
      import { y } from "@napkid/contracts"
      import { execFile } from "node:child_process"
      import { request } from "node:https"
      import { z } from "./github/gh.ts"
    `
    expect(checkSource("apps/migrator/src/cli.ts", source)).toEqual([])
  })

  it("files outside the checked areas", () => {
    expect(checkSource("scripts/typecheck.ts", `import { app } from "electron"`)).toEqual([])
  })
})

describe("manifest check", () => {
  it("catches a forbidden package in any dependency field", () => {
    for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      expect(checkManifest("packages/core/package.json", { [field]: { electron: "1.0.0" } })).toHaveLength(1)
      expect(checkManifest("packages/contracts/package.json", { [field]: { react: "1.0.0" } })).toHaveLength(1)
    }
    expect(
      checkManifest("packages/contracts/package.json", { dependencies: { "@napkid/core": "workspace:*" } }),
    ).toHaveLength(1)
  })

  it("catches the migrator in the manifests of the app, the core, and the contracts, and the app in its own", () => {
    for (const file of ["apps/desktop/package.json", "packages/core/package.json", "packages/contracts/package.json"]) {
      expect(checkManifest(file, { dependencies: { "@napkid/migrator": "workspace:*" } })).toHaveLength(1)
    }
    expect(
      checkManifest("apps/migrator/package.json", { devDependencies: { "@napkid/desktop": "workspace:*" } }),
    ).toHaveLength(1)
    expect(
      checkManifest("apps/migrator/package.json", {
        dependencies: { "@napkid/core": "workspace:*", "@napkid/contracts": "workspace:*", zod: "4.6.7" },
      }),
    ).toEqual([])
  })

  it("accepts core depending on contracts", () => {
    expect(
      checkManifest("packages/core/package.json", { dependencies: { "@napkid/contracts": "workspace:*" } }),
    ).toEqual([])
  })
})

describe("this repository", () => {
  const sourceFiles = CHECKED_DIRECTORIES.flatMap((directory) =>
    globSync(`${directory}**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}`, { cwd: root }),
  ).map((file) => file.replaceAll("\\", "/"))

  it("has source files in every checked area but possibly the ones not started yet", () => {
    expect(sourceFiles.length).toBeGreaterThan(20)
    for (const directory of [
      "packages/contracts/",
      "packages/core/",
      "apps/desktop/src/renderer/",
      "apps/desktop/src/main/",
      "apps/migrator/",
    ]) {
      expect(sourceFiles.some((file) => file.startsWith(directory))).toBe(true)
    }
  })

  it("keeps the package boundaries of spec 4.3 in every source file", () => {
    const violations = sourceFiles.flatMap((file) => checkSource(file, readFileSync(join(root, file), "utf8")))
    expect(violations).toEqual([])
  })

  it("keeps every manifest free of what its package must not import", () => {
    const violations = CHECKED_MANIFESTS.flatMap((file) =>
      checkManifest(file, JSON.parse(readFileSync(join(root, file), "utf8")) as Record<string, unknown>),
    )
    expect(violations).toEqual([])
  })
})
