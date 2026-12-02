import { describe, expect, it } from "vitest"
import { z } from "zod"
import { MigratorError } from "../errors.ts"
import { failureOf, rejectionOf } from "../test-support/failures.ts"
import { output, recordingRunner } from "../test-support/runner.ts"
import { createGh, defineQuery, type GhOutput } from "./gh.ts"
import { type ApiContext, DEFAULT_RETRY, readAnswer, runQuery } from "./graphql.ts"

const viewer = defineQuery("query Viewer { viewer { login } }")
const Viewer = z.object({ viewer: z.object({ login: z.string() }).nullable() })
const body = (value: unknown) => JSON.stringify(value)
const read = (result: GhOutput) => readAnswer(result, viewer, Viewer)
const codeOf = (result: GhOutput) => failureOf(() => read(result)).code

describe("readAnswer", () => {
  it("gives the data in the form the query asks for", () => {
    expect(read(output(body({ data: { viewer: { login: "someone", more: 1 } } })))).toEqual({
      data: { viewer: { login: "someone" } },
      errors: [],
    })
  })

  it("gives the errors beside the data, each with its class and its place (spec 8.6)", () => {
    const answer = read(
      output(
        body({
          data: { viewer: null },
          errors: [
            { type: "NOT_FOUND", path: ["viewer", 3, "login"], message: "Gone.", locations: [{ line: 1, column: 1 }] },
            { message: "Something else." },
          ],
        }),
        1,
        "gh: Gone.\n",
      ),
    )
    expect(answer).toEqual({
      data: { viewer: null },
      errors: [
        { type: "NOT_FOUND", path: ["viewer", 3, "login"], message: "Gone." },
        { type: null, path: [], message: "Something else." },
      ],
    })
  })

  it("says how to get the permission to read projects, whatever data came with the error", () => {
    const answer = body({
      data: { viewer: null },
      errors: [{ type: "INSUFFICIENT_SCOPES", message: "Your token has not been granted the required scopes." }],
    })
    const failure = failureOf(() => read(output(answer, 1)))
    expect(failure.code).toBe("GH_INSUFFICIENT_SCOPES")
    expect(failure.message).toContain("gh auth refresh --hostname github.com --scopes read:project")
  })

  it("knows a rate limit in the errors, in the body, and in what gh says", () => {
    const limited = { type: "RATE_LIMITED", message: "API rate limit exceeded for user ID 1." }
    expect(codeOf(output(body({ data: { viewer: null }, errors: [limited] }), 1))).toBe("API_RATE_LIMITED")
    expect(codeOf(output(body({ errors: [limited] }), 1))).toBe("API_RATE_LIMITED")
    const secondary = body({ message: "You have exceeded a secondary rate limit." })
    expect(codeOf(output(secondary, 1, "gh: You have exceeded a secondary rate limit. (HTTP 403)\n"))).toBe(
      "API_RATE_LIMITED",
    )
    expect(codeOf(output(body({ message: "API rate limit exceeded" }), 1, "gh: (HTTP 429)\n"))).toBe("API_RATE_LIMITED")
  })

  it("tells a refusal from a session that is not accepted", () => {
    const forbidden = { type: "FORBIDDEN", message: "Resource protected by organization SAML enforcement." }
    const failure = failureOf(() => read(output(body({ data: null, errors: [forbidden] }), 1)))
    expect(failure.code).toBe("GH_FORBIDDEN")
    expect(failure.message).toContain("SAML enforcement")
    expect(codeOf(output(body({ message: "Forbidden" }), 1, "gh: Forbidden (HTTP 403)\n"))).toBe("GH_FORBIDDEN")
    expect(codeOf(output(body({ message: "Bad credentials" }), 1, "gh: Bad credentials (HTTP 401)\n"))).toBe(
      "GH_NOT_AUTHENTICATED",
    )
    expect(codeOf(output("", 4, "To get started with GitHub CLI, please run:  gh auth login\n"))).toBe(
      "GH_NOT_AUTHENTICATED",
    )
  })

  it("takes a server error and a broken connection for failures that pass", () => {
    expect(codeOf(output("<html>Bad Gateway</html>", 1, "gh: HTTP 502: Bad Gateway (HTTP 502)\n"))).toBe(
      "API_TRANSIENT",
    )
    expect(codeOf(output(body({ message: "Server Error" }), 1, "gh: Server Error (HTTP 500)\n"))).toBe("API_TRANSIENT")
    for (const said of [
      "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com\n",
      'Post "https://api.github.com/graphql": dial tcp: lookup api.github.com: no such host\n',
      'Post "https://api.github.com/graphql": net/http: TLS handshake timeout\n',
      'Post "https://api.github.com/graphql": read tcp: connection reset by peer\n',
      'Post "https://api.github.com/graphql": unexpected EOF\n',
    ]) {
      expect(codeOf(output("", 1, said)), said).toBe("API_TRANSIENT")
    }
  })

  it("says what GitHub said when a request is wrong, and that nothing was said when nothing was", () => {
    const unknownField = {
      message: "Field 'nope' doesn't exist on type 'User'",
      extensions: { code: "undefinedField" },
    }
    const failure = failureOf(() => read(output(body({ errors: [unknownField] }), 1, "gh: Field 'nope'\n")))
    expect(failure.code).toBe("API_ERROR")
    expect(failure.message).toBe("GitHub did not answer the request (Viewer): gh: Field 'nope'")
    expect(failureOf(() => read(output("", 1))).message).toBe(
      "GitHub did not answer the request (Viewer): no reason given",
    )
    for (const text of ["not json", "[]", '"text"', "null", body({ errors: "odd" }), body({ data: null })]) {
      expect(codeOf(output(text, 1)), text).toBe("API_ERROR")
    }
  })

  it("refuses an answer in another form, and names the place but never the value", () => {
    const failure = failureOf(() => read(output(body({ data: { viewer: { login: ["private text"] } } }))))
    expect(failure.code).toBe("API_UNEXPECTED_RESPONSE")
    expect(failure.message).toContain("Viewer")
    expect(failure.message).toContain("viewer.login")
    expect(failure.message).not.toContain("private text")
  })
})

describe("readAnswer: what the GitHub CLI says goes into messages, and a token never does (spec 28.4)", () => {
  // Put together here, so that no file of the repository holds anything of the form.
  const classic = ["ghp", "A1b2C3d4".repeat(5)].join("_")
  const fine = ["github", "pat", "11ABCDEFG0".repeat(3)].join("_")

  it("takes out of a message whatever has the form of a token", () => {
    for (const token of [classic, fine, classic.replace("ghp", "gho"), classic.replace("ghp", "ghs")]) {
      const said = output("", 1, `gh: HTTP 400: bad request with ${token} in it\n`)
      const failure = failureOf(() => read(said))
      expect(failure.code).toBe("API_ERROR")
      expect(failure.message).not.toContain(token)
      expect(failure.message).toContain("bad request with [removed] in it")
    }
    const refused = output("", 1, `gh: Resource not accessible by ${classic} (HTTP 403)\n`)
    expect(failureOf(() => read(refused)).message).toBe(
      "GitHub refused the request (Viewer): gh: Resource not accessible by [removed] (HTTP 403)",
    )
  })

  it("leaves everything else of a message as it is", () => {
    const said = output("", 1, "gh: HTTP 400: ghost_writer and gho_short and github_pattern stay\n")
    expect(failureOf(() => read(said)).message).toContain(
      "gh: HTTP 400: ghost_writer and gho_short and github_pattern stay",
    )
  })
})

describe("runQuery", () => {
  const good = output(body({ data: { viewer: { login: "someone" } } }))
  const transient = output("", 1, "gh: (HTTP 503)\n")
  const limited = output(body({ errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }), 1)

  function context(answers: (GhOutput | MigratorError)[]) {
    const pauses: number[] = []
    const recording = recordingRunner(() => {
      const next = answers.shift()
      if (next === undefined) {
        throw new Error("The test has no further answer.")
      }
      if (next instanceof MigratorError) {
        throw next
      }
      return next
    })
    const api: ApiContext = {
      gh: createGh(recording.runner),
      retry: DEFAULT_RETRY,
      sleep: async (milliseconds) => {
        pauses.push(milliseconds)
      },
    }
    return { api, pauses, calls: recording.calls }
  }

  it("sends the query once when it is answered", async () => {
    const { api, pauses, calls } = context([good])
    expect((await runQuery(api, viewer, {}, Viewer)).data).toEqual({ viewer: { login: "someone" } })
    expect(calls).toHaveLength(1)
    expect(pauses).toEqual([])
  })

  it("tries again after a failure that passes, with a pause that grows (spec 8.5)", async () => {
    const late = new MigratorError("GH_TIMEOUT", "late")
    const { api, pauses, calls } = context([transient, late, transient, good])
    expect((await runQuery(api, viewer, {}, Viewer)).data).toEqual({ viewer: { login: "someone" } })
    expect(calls).toHaveLength(4)
    expect(pauses).toEqual([1_000, 2_000, 4_000])
  })

  it("waits at least a minute after a rate limit", async () => {
    const { api, pauses } = context([limited, limited, good])
    await runQuery(api, viewer, {}, Viewer)
    expect(pauses).toEqual([60_000, 120_000])
  })

  it("gives up after a bounded number of attempts", async () => {
    const failing = context([transient, transient, transient, transient, good])
    expect((await rejectionOf(runQuery(failing.api, viewer, {}, Viewer))).code).toBe("API_TRANSIENT")
    expect(failing.calls).toHaveLength(4)
    expect(failing.pauses).toHaveLength(3)

    const limitedForLong = context([limited, limited, limited, limited, good])
    expect((await rejectionOf(runQuery(limitedForLong.api, viewer, {}, Viewer))).code).toBe("API_RATE_LIMITED")
    expect(limitedForLong.calls).toHaveLength(4)
  })

  it("does not ask again where asking again changes nothing", async () => {
    const refusals = [
      output("", 1, "gh: Forbidden (HTTP 403)\n"),
      output("", 4, ""),
      output(body({ data: { viewer: { login: 1 } } })),
      new MigratorError("GH_NOT_FOUND", "no gh"),
      new MigratorError("GH_CANCELLED", "cancelled"),
    ]
    for (const refusal of refusals) {
      const { api, pauses, calls } = context([refusal, good])
      await rejectionOf(runQuery(api, viewer, {}, Viewer))
      expect(calls).toHaveLength(1)
      expect(pauses).toEqual([])
    }
  })

  it("passes on what is not a failure of the migrator at all", async () => {
    const { api } = context([])
    await expect(runQuery(api, viewer, {}, Viewer)).rejects.toThrow("no further answer")
  })
})
