import { writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { MigratorError } from "../src/errors.ts"
import { createGh, createProcessRunner } from "../src/github/gh.ts"
import { DEFAULT_RETRY } from "../src/github/graphql.ts"
import { parseProjectUrl } from "../src/github/project-url.ts"
import { runSpike } from "./probes.ts"

// Run by the owner against a real project (CLAUDE.md), from the repository root:
//
//   node apps/migrator/spike/spike.ts --project https://github.com/orgs/NAME/projects/NUMBER --out spike-NAME.json
//
// It reads through the GitHub CLI, writes nothing to GitHub, and asks for the first byte of a few
// attachments unless --no-downloads is given. What it reports is described in probes.ts. Git ignores
// a report named spike-<something>.json in the repository root: it is never committed.

const USAGE =
  "Usage: node apps/migrator/spike/spike.ts --project <address> [--gh <path>] [--out <file>] [--history-sample <number>] [--no-downloads]"

async function main(): Promise<number> {
  const log = (line: string) => process.stderr.write(`${line}\n`)
  let values: {
    project?: string
    gh?: string
    out?: string
    "history-sample"?: string
    "no-downloads"?: boolean
    help?: boolean
  }
  try {
    values = parseArgs({
      options: {
        project: { type: "string" },
        gh: { type: "string" },
        out: { type: "string" },
        "history-sample": { type: "string" },
        "no-downloads": { type: "boolean" },
        help: { type: "boolean" },
      },
    }).values
  } catch (error) {
    log(error instanceof Error ? error.message : "The arguments could not be read.")
    log(USAGE)
    return 2
  }
  const historySample = Number(values["history-sample"] ?? "15")
  if (
    values.help === true ||
    values.project === undefined ||
    !Number.isSafeInteger(historySample) ||
    historySample < 0
  ) {
    log(USAGE)
    return values.help === true ? 0 : 2
  }

  try {
    const gh = createGh(createProcessRunner({ file: values.gh ?? "gh", leadingArguments: [] }))
    const report = await runSpike(
      {
        gh,
        retry: DEFAULT_RETRY,
        sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
        onItems: (read, total) => log(`  ${read} / ${total} items read`),
      },
      parseProjectUrl(values.project),
      { historySample, downloads: values["no-downloads"] !== true, fetch, log, now: () => Date.now() },
    )
    const text = `${JSON.stringify(report, null, 2)}\n`
    if (values.out === undefined) {
      process.stdout.write(text)
    } else {
      writeFileSync(values.out, text)
      log(`Written to ${values.out}.`)
      log("It holds no text of an issue, and the names of the fields and options as they are, which can be")
      log("names of people. Read it before you hand it on.")
    }
    return 0
  } catch (error) {
    if (error instanceof MigratorError) {
      log(`${error.code}: ${error.message}`)
      return error.code === "PROJECT_URL_INVALID" ? 2 : 1
    }
    throw error
  }
}

process.exitCode = await main()
