import type { z } from "zod"
import { MigratorError } from "../errors.ts"
import type { QueryDocument, QueryVariables } from "./gh.ts"
import { type ApiContext, type GraphqlAnswer, type GraphqlError, runQuery } from "./graphql.ts"

// What every reading of GitHub shares (spec 8.3, 8.4): a connection is read to its end, a thing that
// comes twice counts once, and what the reading asked of the API is counted.

export interface Page<T> {
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null }
  readonly nodes: readonly T[]
}

/** What a reading asked of the API. The cost is null as long as GitHub did not say. */
export interface Usage {
  requests: number
  cost: number | null
  remaining: number | null
}

export type Ask = <T extends { readonly rateLimit: { readonly cost: number; readonly remaining: number } | null }>(
  document: QueryDocument,
  variables: QueryVariables,
  schema: z.ZodType<T>,
) => Promise<GraphqlAnswer<T>>

/** Sends queries and counts them. */
export function counting(context: ApiContext): { readonly ask: Ask; readonly usage: Usage } {
  const usage: Usage = { requests: 0, cost: null, remaining: null }
  const ask: Ask = async (document, variables, schema) => {
    const answer = await runQuery(context, document, variables, schema)
    usage.requests += 1
    if (answer.data.rateLimit !== null) {
      usage.cost = (usage.cost ?? 0) + answer.data.rateLimit.cost
      usage.remaining = answer.data.rateLimit.remaining
    }
    return answer
  }
  return { ask, usage }
}

export function incomplete(what: string, reason: string): MigratorError {
  return new MigratorError("EXTRACTION_INCOMPLETE", `${what} could not be read completely: ${reason}`)
}

/** The data of an answer that must be whole: an error beside it means that something is missing (spec 8.6). */
export function whole<T>(answer: GraphqlAnswer<T>, what: string): T {
  const [error] = answer.errors
  if (error !== undefined) {
    throw incomplete(what, error.message)
  }
  return answer.data
}

export function found<T>(node: T | null, what: string): T {
  if (node === null) {
    throw incomplete(what, "GitHub no longer finds it. It may have changed while it was read.")
  }
  return node
}

/** The cursor after a page, or null at the end. A page that leads nowhere new would be read without end. */
export function cursorAfter(page: Page<unknown>, seen: Set<string>, what: string): string | null {
  if (!page.pageInfo.hasNextPage) {
    return null
  }
  const cursor = page.pageInfo.endCursor
  if (cursor === null || seen.has(cursor)) {
    throw new MigratorError("API_UNEXPECTED_RESPONSE", `GitHub's pages of ${what} do not lead on.`)
  }
  seen.add(cursor)
  return cursor
}

/** A connection to its end, from the page that came with its parent (spec 8.3). */
export async function toTheEnd<T>(
  first: Page<T>,
  what: string,
  next: (cursor: string) => Promise<Page<T>>,
): Promise<T[]> {
  const nodes = [...first.nodes]
  const seen = new Set<string>()
  for (let cursor = cursorAfter(first, seen, what); cursor !== null; ) {
    const page = await next(cursor)
    nodes.push(...page.nodes)
    cursor = cursorAfter(page, seen, what)
  }
  return nodes
}

/** The values without those whose key came before: a page that is sent again brings nothing new (spec 15.3). */
export function uniqueBy<T>(values: readonly T[], key: (value: T) => string): T[] {
  const seen = new Set<string>()
  return values.filter((value) => {
    const known = seen.has(key(value))
    seen.add(key(value))
    return !known
  })
}

/**
 * The errors of a page of project items, by the place of the item they belong to. An error anywhere
 * else concerns the page as a whole, which is then not read.
 */
export function errorsByItem(errors: readonly GraphqlError[], what: string): Map<number, string> {
  const byItem = new Map<number, string>()
  for (const error of errors) {
    const [node, items, nodes, index] = error.path
    if (node !== "node" || items !== "items" || nodes !== "nodes" || typeof index !== "number") {
      throw incomplete(what, error.message)
    }
    byItem.set(index, error.message)
  }
  return byItem
}
