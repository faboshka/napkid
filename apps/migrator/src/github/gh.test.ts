import type { ExecFileException } from "node:child_process"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { MigratorError } from "../errors.ts"
import { failureOf, rejectionOf } from "../test-support/failures.ts"
import { output, recordingRunner } from "../test-support/runner.ts"
import {
  createGh,
  createProcessRunner,
  defineQuery,
  type GhCommand,
  isReadOnlyInvocation,
  readOnlyOperationName,
  runOutcome,
} from "./gh.ts"

// The Node.js executable stands in for gh, with a script as its first argument, on every system.
const fake: GhCommand = {
  file: process.execPath,
  leadingArguments: [join(import.meta.dirname, "..", "test-support", "fake-gh.mjs")],
}
const quick = { timeoutMs: 20_000, signal: null }

describe("createProcessRunner, with a real process", () => {
  it("runs the program and returns what it wrote", async () => {
    const result = await createProcessRunner(fake)(["--version"], quick)
    expect(result).toEqual({
      exitCode: 0,
      stdout: "gh version 2.99.0 (2026-01-01)\nhttps://github.com/cli/cli/releases/tag/v2.99.0\n",
      stderr: "",
    })
  })

  it("passes every argument exactly as it is given: there is no shell to read it", async () => {
    const hostile = [
      "two words",
      'a "quoted" one',
      "$(echo no) `echo no` %PATH% $HOME",
      "; echo injected && echo injected | cat",
      "query=query A { viewer { login } }\nwith a second line",
      "caf\u00e9 \u65e5\u672c\u8a9e",
      "",
      "-f",
      "@not-a-file",
    ]
    const result = await createProcessRunner(fake)(["echo", ...hostile], quick)
    expect(JSON.parse(result.stdout)).toMatchObject({ args: hostile })
  })

  it("keeps gh from asking, coloring, and tracing, and leaves the rest of the environment", async () => {
    const environment = { ...process.env, GH_FORCE_TTY: "100", GH_DEBUG: "api", CLICOLOR_FORCE: "1", KEPT: "yes" }
    const result = await createProcessRunner(fake, { environment })(["echo"], quick)
    expect(JSON.parse(result.stdout)).toMatchObject({
      env: {
        GH_PROMPT_DISABLED: "1",
        GH_NO_UPDATE_NOTIFIER: "1",
        NO_COLOR: "1",
        GH_FORCE_TTY: null,
        GH_DEBUG: null,
        CLICOLOR_FORCE: null,
        KEPT: "yes",
      },
    })
  })

  it("takes an exit code for an answer, with everything that was written", async () => {
    const result = await createProcessRunner(fake)(["fail", "3"], quick)
    expect(result).toEqual({ exitCode: 3, stdout: "what was written before", stderr: "gh: it went wrong\n" })
  })

  it("says that the GitHub CLI was not found, and how to get it", async () => {
    const missing = createProcessRunner({ file: join(import.meta.dirname, "no-such-gh"), leadingArguments: [] })
    const failure = await rejectionOf(missing(["--version"], quick))
    expect(failure.code).toBe("GH_NOT_FOUND")
    expect(failure.message).toContain("--gh")
  })

  it("ends a program that does not answer in time", async () => {
    const failure = await rejectionOf(createProcessRunner(fake)(["wait"], { timeoutMs: 300, signal: null }))
    expect(failure.code).toBe("GH_TIMEOUT")
  })

  it("ends the program when the request is cancelled", async () => {
    const controller = new AbortController()
    const running = createProcessRunner(fake)(["wait"], { timeoutMs: 20_000, signal: controller.signal })
    setTimeout(() => controller.abort(), 100)
    expect((await rejectionOf(running)).code).toBe("GH_CANCELLED")
  })

  it("stops reading an answer that is too large", async () => {
    const small = createProcessRunner(fake, { maxOutputBytes: 1024 })
    expect((await rejectionOf(small(["flood", "200000"], quick))).code).toBe("GH_OUTPUT_TOO_LARGE")
  })

  it("refuses a script that only a shell could start, and asks for gh.exe", () => {
    for (const file of ["gh.cmd", "C:\\Tools\\gh.CMD", "gh.bat", "/somewhere/gh.Bat"]) {
      const failure = failureOf(() => createProcessRunner({ file, leadingArguments: [] }))
      expect(failure.code, file).toBe("GH_UNSUPPORTED_EXECUTABLE")
      expect(failure.message).toContain("gh.exe")
    }
  })
})

describe("runOutcome", () => {
  const error = (fields: Partial<ExecFileException>): ExecFileException => Object.assign(new Error("failed"), fields)
  const code = (fields: Partial<ExecFileException>) => {
    const outcome = runOutcome(error(fields), "gh", 5_000)
    return outcome instanceof MigratorError ? outcome.code : outcome
  }

  it("tells an exit code from the ways a process does not reach its end", () => {
    expect(code({ code: 1 })).toBe(1)
    expect(code({ code: 4 })).toBe(4)
    expect(code({ code: "ENOENT" })).toBe("GH_NOT_FOUND")
    expect(code({ code: "EACCES" })).toBe("GH_FAILED")
    expect(code({ code: "EINVAL" })).toBe("GH_FAILED")
    expect(code({ code: null, signal: "SIGSEGV" })).toBe("GH_FAILED")
    expect(code({})).toBe("GH_FAILED")
    expect(code({ killed: true, signal: "SIGTERM", code: null })).toBe("GH_TIMEOUT")
    expect(code({ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER", killed: true })).toBe("GH_OUTPUT_TOO_LARGE")
    expect(code({ name: "AbortError", code: "ABORT_ERR", killed: true })).toBe("GH_CANCELLED")
  })

  it("says what stood in the way", () => {
    const failed = runOutcome(error({ code: "EACCES" }), "/opt/gh", 5_000)
    expect(failed).toMatchObject({ message: '"/opt/gh" could not be run as the GitHub CLI (EACCES).' })
    const killed = runOutcome(error({ code: null, signal: "SIGSEGV" }), "/opt/gh", 5_000)
    expect(killed).toMatchObject({ message: '"/opt/gh" could not be run as the GitHub CLI (SIGSEGV).' })
    const late = runOutcome(error({ killed: true }), "gh", 30_000)
    expect(late).toMatchObject({ message: "The GitHub CLI did not answer within 30 seconds." })
  })
})

describe("defineQuery", () => {
  it("takes one named query and gives it its name", () => {
    const document = defineQuery("\n  query Viewer($n: Int!) { viewer { login } }\n")
    expect(document).toEqual({ name: "Viewer", text: "query Viewer($n: Int!) { viewer { login } }" })
    expect(Object.isFrozen(document)).toBe(true)
    expect(readOnlyOperationName("query Viewer{ viewer { login } }")).toBe("Viewer")
  })

  it("MIG read-only: refuses everything that is not a named query, and everything that could write", () => {
    const refused = [
      "",
      "{ viewer { login } }",
      "query { viewer { login } }",
      "mutation AddComment { addComment(input: {}) { clientMutationId } }",
      "subscription Watch { issue { id } }",
      "query Sneaky { viewer { login } } mutation Change { addStar(input: {}) { clientMutationId } }",
      "query Sneaky { viewer { login } }\nmutation Change { addStar(input: {}) { clientMutationId } }",
      "query Sneaky { viewer { login } }mutation Change { x }",
      "fragment F on User { login } query Viewer { viewer { ...F } }",
      "querymutation X { x }",
    ]
    for (const text of refused) {
      expect(readOnlyOperationName(text), text).toBeNull()
      expect(() => defineQuery(text), text).toThrow("never writes")
    }
  })
})

describe("isReadOnlyInvocation (spec 7.7, 28.5)", () => {
  const graphql = ["api", "graphql", "--hostname", "github.com"]
  const query = "query=query Viewer { viewer { login } }"

  it("MIG read-only: knows the version, the session, and a query with its variables", () => {
    expect(isReadOnlyInvocation(["--version"])).toBe(true)
    expect(isReadOnlyInvocation(["auth", "status", "--hostname", "github.com"])).toBe(true)
    expect(isReadOnlyInvocation([...graphql, "-f", query])).toBe(true)
    expect(isReadOnlyInvocation([...graphql, "-f", query, "-f", "login=some-org", "-F", "number=12"])).toBe(true)
    expect(isReadOnlyInvocation([...graphql, "-f", "cursor=", "-f", query])).toBe(true)
  })

  it("MIG read-only: knows nothing else", () => {
    const refused = [
      [],
      ["--version", "--help"],
      ["version"],
      ["auth", "status"],
      ["auth", "status", "--hostname", "github.com", "--show-token"],
      ["auth", "token"],
      ["auth", "login"],
      ["auth", "refresh", "--scopes", "project"],
      ["issue", "edit", "1", "--title", "x"],
      ["issue", "comment", "1", "--body", "x"],
      ["project", "item-edit", "--id", "x"],
      ["extension", "exec", "something"],
      ["api", "repos/owner/name/issues", "--method", "POST"],
      ["api", "graphql"],
      graphql,
      ["api", "graphql", "--hostname", "example.com", "-f", query],
      [...graphql, "-f", "query=mutation Change { addStar(input: {}) { clientMutationId } }"],
      [...graphql, "-f", "query={ viewer { login } }"],
      [...graphql, "-f", query, "-f", query],
      [...graphql, "-F", query],
      [...graphql, "-f", "login=x"],
      [...graphql, "-f", query, "-X", "POST"],
      [...graphql, "-f", query, "--method", "POST"],
      [...graphql, "-f", query, "--input", "file.json"],
      [...graphql, "-f", query, "-H", "X-Header: x"],
      [...graphql, "-f", query, "-F", "body=@secret-file"],
      [...graphql, "-f", query, "-F", "flag=true"],
      [...graphql, "-f", query, "-f"],
      [...graphql, "-f", query, "-f", "=x"],
      [...graphql, "-f", query, "--field", "a=b"],
    ]
    for (const args of refused) {
      expect(isReadOnlyInvocation(args), args.join(" ")).toBe(false)
    }
  })
})

describe("createGh", () => {
  const viewer = defineQuery("query Viewer($login: String!, $number: Int!) { viewer { login } }")

  it("reads the version of the GitHub CLI", async () => {
    const { runner, calls, options } = recordingRunner(() => output("gh version 2.63.2 (2024-12-05)\nhttps://x\n"))
    expect(await createGh(runner).version()).toBe("2.63.2")
    expect(calls).toEqual([["--version"]])
    expect(options).toEqual([{ timeoutMs: 60_000, signal: null }])
  })

  it("does not take another program for the GitHub CLI", async () => {
    for (const answer of [output("git version 2.47.0\n"), output("gh version 2.63.2\n", 1), output("")]) {
      const failure = await rejectionOf(createGh(recordingRunner(() => answer).runner).version())
      expect(failure.code).toBe("GH_FAILED")
    }
  })

  it("asks for the session of github.com and passes nothing of the answer on", async () => {
    const signedIn = recordingRunner(() => output("", 0, "github.com\n  Logged in to github.com account someone\n"))
    await createGh(signedIn.runner).checkAuthentication()
    expect(signedIn.calls).toEqual([["auth", "status", "--hostname", "github.com"]])

    const signedOut = recordingRunner(() => output("", 1, "You are not logged into any GitHub hosts. account someone"))
    const failure = await rejectionOf(createGh(signedOut.runner).checkAuthentication())
    expect(failure.code).toBe("GH_NOT_AUTHENTICATED")
    expect(failure.message).toContain("gh auth login")
    expect(failure.message).not.toContain("someone")
  })

  it("sends a query with text as text and whole numbers as numbers", async () => {
    const { runner, calls, options } = recordingRunner(() => output('{"data":{}}'))
    const controller = new AbortController()
    const gh = createGh(runner, { timeoutMs: 5_000, signal: controller.signal })
    const result = await gh.graphql(viewer, { login: "@some-org", number: 12, cursor: "true" })
    expect(result).toEqual(output('{"data":{}}'))
    expect(calls).toEqual([
      [
        "api",
        "graphql",
        "--hostname",
        "github.com",
        "-f",
        `query=${viewer.text}`,
        "-f",
        "login=@some-org",
        "-F",
        "number=12",
        "-f",
        "cursor=true",
      ],
    ])
    expect(options).toEqual([{ timeoutMs: 5_000, signal: controller.signal }])
  })

  it("MIG read-only: sends only a query that defineQuery made, with variables it can name", async () => {
    const { runner, calls } = recordingRunner(() => output("{}"))
    const gh = createGh(runner)
    const forged = { name: "Viewer", text: "mutation Change { addStar(input: {}) { clientMutationId } }" }
    await expect(gh.graphql(forged, {})).rejects.toThrow("defineQuery")
    await expect(gh.graphql({ ...viewer }, {})).rejects.toThrow("defineQuery")
    await expect(gh.graphql(viewer, { query: "mutation X { x }" })).rejects.toThrow("cannot be the name")
    await expect(gh.graphql(viewer, { "bad name": "x" })).rejects.toThrow("cannot be the name")
    await expect(gh.graphql(viewer, { number: -1 })).rejects.toThrow("whole number")
    await expect(gh.graphql(viewer, { number: 1.5 })).rejects.toThrow("whole number")
    await expect(gh.graphql(viewer, { number: Number.NaN })).rejects.toThrow("whole number")
    expect(calls).toEqual([])
  })
})
