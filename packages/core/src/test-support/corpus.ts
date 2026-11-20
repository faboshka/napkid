import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

export interface Fixture {
  readonly name: string
  readonly bytes: Uint8Array
  /** What the file name promises: a valid issue, or the code of its Warning or Problem. */
  readonly expected: { readonly kind: "valid" } | { readonly kind: "warning" | "problem"; readonly code: string }
}

const DIRECTORY = fileURLToPath(new URL("../../fixtures/issues/", import.meta.url))

/**
 * The fixture corpus (spec 18.3). The name of a file states the expectation:
 * `valid--<case>`, `warning-<code>--<case>`, or `problem-<code>--<case>`.
 */
export function loadCorpus(): Fixture[] {
  return readdirSync(DIRECTORY)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const name = file.slice(0, -3)
      const [head = ""] = name.split("--")
      const kind = head.split("-")[0]
      const code = head.slice(head.indexOf("-") + 1)
      if (kind !== "valid" && kind !== "warning" && kind !== "problem") {
        throw new Error(`Fixture "${file}" does not say what it expects.`)
      }
      return {
        name,
        bytes: new Uint8Array(readFileSync(`${DIRECTORY}${file}`)),
        expected: kind === "valid" ? { kind } : { kind, code },
      }
    })
}
