import { z } from "zod"
import { MigratorError } from "../errors.ts"
import type { Gh, GhOutput, QueryDocument, QueryVariables } from "./gh.ts"

/** One entry of the `errors` of a GraphQL answer. */
export interface GraphqlError {
  /** GitHub's class of the error, such as `NOT_FOUND` or `FORBIDDEN`. Not every error has one. */
  readonly type: string | null
  readonly message: string
  /** Where in the data the error belongs. Empty when the answer does not say. */
  readonly path: readonly (string | number)[]
}

/** An answer can carry data and errors together (spec 8.6): the caller decides what the errors mean. */
export interface GraphqlAnswer<T> {
  readonly data: T
  readonly errors: readonly GraphqlError[]
}

export interface RetryPolicy {
  /** How often a request is sent at most, the first time included. */
  readonly attempts: number
  /** The pause after a failure that is expected to pass. It doubles with every further attempt. */
  readonly baseDelayMs: number
  /** The same for a rate limit, where GitHub asks for at least a minute. */
  readonly rateLimitDelayMs: number
}

export const DEFAULT_RETRY: RetryPolicy = { attempts: 4, baseDelayMs: 1_000, rateLimitDelayMs: 60_000 }

export interface ApiContext {
  readonly gh: Gh
  readonly retry: RetryPolicy
  readonly sleep: (milliseconds: number) => Promise<void>
}

const Envelope = z.looseObject({
  data: z.unknown().optional(),
  errors: z
    .array(
      z.looseObject({
        type: z.string().optional(),
        message: z.string(),
        path: z.array(z.union([z.string(), z.number()])).optional(),
      }),
    )
    .optional(),
  // What an answer that is not a GraphQL answer carries instead, for example a refusal of the request.
  message: z.string().optional(),
})

const NETWORK = /error connecting|dial tcp|connection re(?:set|fused)|timeout|timed out|TLS handshake|no such host|EOF/i

/**
 * What a token of GitHub looks like. The GitHub CLI prints none. Should it ever, the token gets no
 * further than here: what the CLI says goes into messages and reports (spec 28.4).
 */
const TOKEN = /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{16,}/g

function firstLine(text: string): string {
  const line = text.split("\n").find((candidate) => candidate.trim() !== "") ?? ""
  return line.trim().replaceAll(TOKEN, "[removed]").slice(0, 300)
}

/** What an answer without usable data means, from the status `gh` reports and from what it says. */
function refusal(output: GhOutput, name: string, said: string): MigratorError {
  const status = /\(HTTP ([0-9]{3})\)/.exec(output.stderr)?.[1] ?? ""
  const text = `${output.stderr}\n${said}`
  if (status === "401" || output.exitCode === 4) {
    return new MigratorError(
      "GH_NOT_AUTHENTICATED",
      "GitHub did not accept the session of the GitHub CLI. Run: gh auth login --hostname github.com",
    )
  }
  if (/rate limit/i.test(text)) {
    return new MigratorError("API_RATE_LIMITED", "GitHub's rate limit is used up for now. Try again later.")
  }
  if (status === "403") {
    return new MigratorError("GH_FORBIDDEN", `GitHub refused the request (${name}): ${firstLine(text)}`)
  }
  if (status.startsWith("5") || NETWORK.test(output.stderr)) {
    return new MigratorError("API_TRANSIENT", `GitHub could not be reached or did not answer (${name}).`)
  }
  return new MigratorError(
    "API_ERROR",
    `GitHub did not answer the request (${name}): ${firstLine(text) || "no reason given"}`,
  )
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Reads what `gh` wrote for a query: the data in the form the query asks for, and the errors beside it. */
export function readAnswer<T>(output: GhOutput, document: QueryDocument, schema: z.ZodType<T>): GraphqlAnswer<T> {
  const envelope = Envelope.safeParse(parseJson(output.stdout))
  if (!envelope.success) {
    throw refusal(output, document.name, "")
  }
  const errors: GraphqlError[] = (envelope.data.errors ?? []).map((error) => ({
    type: error.type ?? null,
    message: error.message,
    path: error.path ?? [],
  }))
  // These two concern the whole request, whatever data came with them.
  if (errors.some((error) => error.type === "INSUFFICIENT_SCOPES")) {
    throw new MigratorError(
      "GH_INSUFFICIENT_SCOPES",
      "The session of the GitHub CLI may not read projects. Run: gh auth refresh --hostname github.com --scopes read:project",
    )
  }
  if (errors.some((error) => error.type === "RATE_LIMITED")) {
    throw new MigratorError("API_RATE_LIMITED", "GitHub's rate limit is used up for now. Try again later.")
  }
  if (envelope.data.data === undefined || envelope.data.data === null) {
    const said = errors.map((error) => error.message).join(" ")
    if (errors.some((error) => error.type === "FORBIDDEN")) {
      throw new MigratorError("GH_FORBIDDEN", `GitHub refused the request (${document.name}): ${firstLine(said)}`)
    }
    throw refusal(output, document.name, said === "" ? (envelope.data.message ?? "") : said)
  }
  const data = schema.safeParse(envelope.data.data)
  if (!data.success) {
    // Paths and what was expected there, never a value: an answer can hold private text.
    const where = data.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    throw new MigratorError(
      "API_UNEXPECTED_RESPONSE",
      `GitHub's answer to ${document.name} is not in the expected form (${where.slice(0, 5).join("; ")}).`,
    )
  }
  return { data: data.data, errors }
}

/** How long to wait before the request is sent again, or null when it is not sent again. */
function pauseBefore(error: unknown, attempt: number, policy: RetryPolicy): number | null {
  if (!(error instanceof MigratorError) || attempt >= policy.attempts) {
    return null
  }
  const factor = 2 ** (attempt - 1)
  if (error.code === "API_TRANSIENT" || error.code === "GH_TIMEOUT") {
    return policy.baseDelayMs * factor
  }
  return error.code === "API_RATE_LIMITED" ? policy.rateLimitDelayMs * factor : null
}

/**
 * Sends a query and reads its answer. A failure that is expected to pass, and a rate limit, are met
 * with a bounded number of further attempts after a growing pause (spec 8.5). Everything else fails
 * at once: a refusal does not change by asking again.
 */
export async function runQuery<T>(
  context: ApiContext,
  document: QueryDocument,
  variables: QueryVariables,
  schema: z.ZodType<T>,
): Promise<GraphqlAnswer<T>> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return readAnswer(await context.gh.graphql(document, variables), document, schema)
    } catch (error) {
      const pause = pauseBefore(error, attempt, context.retry)
      if (pause === null) {
        throw error
      }
      await context.sleep(pause)
    }
  }
}
