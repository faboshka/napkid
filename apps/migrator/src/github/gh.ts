import { type ExecFileException, execFile } from "node:child_process"
import { MigratorError } from "../errors.ts"

/** What `gh` wrote and how it ended. */
export interface GhOutput {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

export interface GhRunOptions {
  readonly timeoutMs: number
  readonly signal: AbortSignal | null
}

/**
 * Starts `gh` with these arguments and waits for its end. An exit code is an answer, not a failure:
 * the promise is rejected only when the program could not be run to its end.
 */
export type GhRunner = (args: readonly string[], options: GhRunOptions) => Promise<GhOutput>

export interface GhCommand {
  /** The executable: a path, or a name that the system looks up in `PATH`. */
  readonly file: string
  /** Arguments before those of every invocation. None for `gh` itself; a test puts a script here. */
  readonly leadingArguments: readonly string[]
}

/** An answer larger than this is not read to its end (spec 7.4). */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024

/** What a failed start or an early end of the process means. A number is the exit code of a program that ran. */
export function runOutcome(error: ExecFileException, file: string, timeoutMs: number): number | MigratorError {
  if (error.name === "AbortError") {
    return new MigratorError("GH_CANCELLED", "The request to the GitHub CLI was cancelled.")
  }
  if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    return new MigratorError("GH_OUTPUT_TOO_LARGE", "The GitHub CLI answered with more than can be read.")
  }
  if (error.killed === true) {
    return new MigratorError(
      "GH_TIMEOUT",
      `The GitHub CLI did not answer within ${Math.round(timeoutMs / 1000)} seconds.`,
    )
  }
  if (typeof error.code === "number") {
    return error.code
  }
  if (error.code === "ENOENT") {
    return new MigratorError(
      "GH_NOT_FOUND",
      `The GitHub CLI was not found ("${file}"). Install it from https://cli.github.com, or give its path with --gh.`,
    )
  }
  return new MigratorError(
    "GH_FAILED",
    `"${file}" could not be run as the GitHub CLI (${error.code ?? error.signal ?? "no reason given"}).`,
  )
}

/**
 * Runs `gh` as a process of its own, without a shell: the arguments reach it exactly as they are
 * given, whatever they contain (spec 7.4, 28.2).
 */
export function createProcessRunner(
  command: GhCommand,
  options: { readonly environment?: NodeJS.ProcessEnv; readonly maxOutputBytes?: number } = {},
): GhRunner {
  if (/\.(?:cmd|bat)$/i.test(command.file)) {
    throw new MigratorError(
      "GH_UNSUPPORTED_EXECUTABLE",
      `"${command.file}" is a script, which can only be started through a shell. Give the path of gh.exe with --gh.`,
    )
  }
  // What would make gh ask, color its output, or trace its requests is taken out of its environment.
  const {
    GH_FORCE_TTY: _tty,
    GH_DEBUG: _debug,
    CLICOLOR_FORCE: _color,
    ...inherited
  } = options.environment ?? process.env
  const env = { ...inherited, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" }
  const maxBuffer = options.maxOutputBytes ?? MAX_OUTPUT_BYTES

  return (args, { timeoutMs, signal }) =>
    new Promise<GhOutput>((resolve, reject) => {
      execFile(
        command.file,
        [...command.leadingArguments, ...args],
        {
          encoding: "utf8",
          env,
          maxBuffer,
          timeout: timeoutMs,
          windowsHide: true,
          shell: false,
          ...(signal === null ? {} : { signal }),
        },
        (error, stdout, stderr) => {
          const outcome = error === null ? 0 : runOutcome(error, command.file, timeoutMs)
          if (typeof outcome === "number") {
            resolve({ exitCode: outcome, stdout, stderr })
          } else {
            reject(outcome)
          }
        },
      )
    })
}

/** A GraphQL document that only reads. Made by `defineQuery` and by nothing else. */
export interface QueryDocument {
  readonly name: string
  readonly text: string
}

/** Text and whole numbers. Text is sent as it is; nothing in it is ever read as a file or a type. */
export type QueryVariables = Readonly<Record<string, string | number>>

const OPERATION = /^query\s+([A-Za-z_][A-Za-z0-9_]*)\s*[({]/
const WRITING = /(?:^|[\s}])(?:mutation|subscription)\b/
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/
const TEXT_FIELD = /^([A-Za-z_][A-Za-z0-9_]*)=/
const NUMBER_FIELD = /^([A-Za-z_][A-Za-z0-9_]*)=[0-9]+$/

/** The name of the query, if the text is one named query and holds no operation that writes. */
export function readOnlyOperationName(text: string): string | null {
  const name = OPERATION.exec(text.trim())?.[1]
  return name === undefined || WRITING.test(text) ? null : name
}

const defined = new WeakSet<QueryDocument>()

/** Makes a document of a query that is a constant of the source (spec 7.7). Anything that could write is refused. */
export function defineQuery(text: string): QueryDocument {
  const name = readOnlyOperationName(text)
  if (name === null) {
    throw new Error("A GraphQL document of the migrator is one named query. It never writes.")
  }
  const document = Object.freeze({ name, text: text.trim() })
  defined.add(document)
  return document
}

const VERSION = ["--version"]
const AUTH_STATUS = ["auth", "status", "--hostname", "github.com"]
const GRAPHQL = ["api", "graphql", "--hostname", "github.com"]

function startsWith(args: readonly string[], prefix: readonly string[]): boolean {
  return prefix.every((part, index) => args[index] === part)
}

/**
 * Whether these arguments are one of the invocations the migrator has: the version, the status of
 * the session, or a GraphQL query with its variables (spec 7.7). The adapter starts nothing else.
 */
export function isReadOnlyInvocation(args: readonly string[]): boolean {
  if (args.length === VERSION.length && startsWith(args, VERSION)) {
    return true
  }
  if (args.length === AUTH_STATUS.length && startsWith(args, AUTH_STATUS)) {
    return true
  }
  const fields = args.slice(GRAPHQL.length)
  if (!startsWith(args, GRAPHQL) || fields.length % 2 !== 0) {
    return false
  }
  let queries = 0
  for (let index = 0; index < fields.length; index += 2) {
    const flag = fields[index]
    const field = fields[index + 1] ?? ""
    const name = (flag === "-f" ? TEXT_FIELD : flag === "-F" ? NUMBER_FIELD : null)?.exec(field)?.[1]
    if (name === undefined) {
      return false
    }
    if (name === "query") {
      // Only -f gets here with text: what -F takes is a number, which is no query.
      if (readOnlyOperationName(field.slice("query=".length)) === null) {
        return false
      }
      queries += 1
    }
  }
  return queries === 1
}

function graphqlArguments(document: QueryDocument, variables: QueryVariables): string[] {
  const args = [...GRAPHQL, "-f", `query=${document.text}`]
  for (const [name, value] of Object.entries(variables)) {
    if (!VARIABLE.test(name) || name === "query") {
      throw new Error(`"${name}" cannot be the name of a variable of a query.`)
    }
    if (typeof value === "string") {
      args.push("-f", `${name}=${value}`)
    } else if (Number.isSafeInteger(value) && value >= 0) {
      args.push("-F", `${name}=${value}`)
    } else {
      throw new Error(`The variable "${name}" of a query is text or a whole number that is not negative.`)
    }
  }
  return args
}

/** Everything the migrator asks of the GitHub CLI. All of it reads (spec 2.1, 7.7). */
export interface Gh {
  /** The version of the GitHub CLI, for the report. Fails when the executable is not the GitHub CLI. */
  version(): Promise<string>
  /** Fails unless a session for github.com exists. Says nothing about what that session may read. */
  checkAuthentication(): Promise<void>
  /** Sends a query and returns what `gh` wrote. Reading the answer is the caller's part. */
  graphql(document: QueryDocument, variables: QueryVariables): Promise<GhOutput>
}

export function createGh(
  runner: GhRunner,
  options: { readonly timeoutMs?: number; readonly signal?: AbortSignal } = {},
): Gh {
  const runOptions: GhRunOptions = { timeoutMs: options.timeoutMs ?? 60_000, signal: options.signal ?? null }
  const run = (args: readonly string[]): Promise<GhOutput> => {
    if (!isReadOnlyInvocation(args)) {
      throw new Error("The migrator starts the GitHub CLI only to read.")
    }
    return runner(args, runOptions)
  }

  return {
    async version() {
      const output = await run(VERSION)
      const version = /^gh version (\S+)/m.exec(output.stdout)?.[1]
      if (output.exitCode !== 0 || version === undefined) {
        throw new MigratorError("GH_FAILED", "The executable did not answer as the GitHub CLI does. Check --gh.")
      }
      return version
    },

    async checkAuthentication() {
      // What gh prints here is never passed on: it names the account and how it signed in.
      const output = await run(AUTH_STATUS)
      if (output.exitCode !== 0) {
        throw new MigratorError(
          "GH_NOT_AUTHENTICATED",
          "The GitHub CLI is not signed in to github.com. Run: gh auth login --hostname github.com",
        )
      }
    },

    async graphql(document, variables) {
      if (!defined.has(document)) {
        throw new Error("Only a query made with defineQuery is sent.")
      }
      return run(graphqlArguments(document, variables))
    },
  }
}
