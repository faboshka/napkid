import { mkdtemp, readdir, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createNodeEnvironment, createNodeFileSystem, type FileSystem, openWorkspace } from "@napkid/core"
import type { GhRunner } from "../github/gh.ts"
import { type MainDeps, main } from "../main.ts"
import {
  type FakeField,
  type FakeItem,
  type FakeOptions,
  type FakeProject,
  type FakeStatusChange,
  fakeGitHub,
} from "./fake-github.ts"

// A migration from the command line to the folder, with a GitHub that exists only in the test. The
// folders are real: what is written is written by the code that writes it for a user.

export const NOW = Date.parse("2026-12-01T08:00:00Z")

export const FIELDS = {
  title: { id: "F_title", name: "Title", dataType: "TITLE" },
  status: {
    id: "F_status",
    name: "Status",
    dataType: "SINGLE_SELECT",
    options: [
      { id: "O_todo", name: "Todo", color: "GRAY" },
      { id: "O_doing", name: "In progress", color: "YELLOW" },
      { id: "O_done", name: "Done", color: "GREEN" },
    ],
  },
  priority: {
    id: "F_priority",
    name: "Priority",
    dataType: "SINGLE_SELECT",
    options: [
      { id: "O_p0", name: "P0", color: "RED" },
      { id: "O_p1", name: "P1", color: "ORANGE" },
    ],
  },
  due: { id: "F_due", name: "Target date", dataType: "DATE" },
} as const satisfies Record<string, FakeField>

export function fakeProject(items: readonly FakeItem[], more: Partial<FakeProject> = {}): FakeProject {
  return {
    ownerType: "organization",
    owner: "some-org",
    number: 12,
    id: "PVT_1",
    title: "Project Alpha",
    fields: [FIELDS.title, FIELDS.status, FIELDS.priority, FIELDS.due],
    items,
    ...more,
  }
}

export interface FakeIssue {
  readonly repository?: string
  readonly title?: string
  readonly body?: string
  readonly author?: string
  readonly labels?: readonly string[]
  readonly comments?: readonly { id: string; body: string; createdAt: string; lastEditedAt?: string; author?: string }[]
  readonly status?: "O_todo" | "O_doing" | "O_done"
  readonly priority?: "O_p0" | "O_p1"
  readonly due?: string
  readonly archived?: boolean
  readonly statusChanges?: readonly FakeStatusChange[]
}

export function fakeIssue(number: number, more: FakeIssue = {}): FakeItem {
  const repository = more.repository ?? "some-org/frontend"
  return {
    id: `PVTI_${repository}_${number}`,
    archived: more.archived ?? false,
    values: [
      ...(more.status === undefined
        ? []
        : [{ kind: "single-select" as const, fieldId: "F_status", optionId: more.status }]),
      ...(more.priority === undefined
        ? []
        : [{ kind: "single-select" as const, fieldId: "F_priority", optionId: more.priority }]),
      ...(more.due === undefined ? [] : [{ kind: "date" as const, fieldId: "F_due", date: more.due }]),
    ],
    content: {
      kind: "issue",
      id: `I_${repository}_${number}`,
      repository,
      number,
      title: more.title ?? `Issue ${number}`,
      body: more.body ?? `Body of ${number}`,
      ...(more.author === undefined ? { author: "octocat" } : { author: more.author }),
      labels: more.labels ?? [],
      comments: more.comments ?? [],
      ...(more.statusChanges === undefined ? {} : { statusChanges: more.statusChanges }),
    },
  }
}

const folders: string[] = []

/** A new empty folder for a test to work in. `removeFolders` takes them all away again. */
export async function workFolder(): Promise<string> {
  // A space and a letter beyond ASCII in the path, as a user's folder may have (spec 29).
  const folder = await mkdtemp(join(tmpdir(), "napkid migrate ü-"))
  folders.push(folder)
  return folder
}

export async function removeFolders(): Promise<void> {
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true })
  }
}

export interface RunSetup {
  /** Further arguments, behind `github --project ... --output ...`. */
  readonly args?: readonly string[]
  readonly github?: FakeOptions
  readonly files?: Readonly<Record<string, string>>
  readonly openFolder?: (path: string) => FileSystem
  /** Called with every request to the fake GitHub, before it answers, and with the path of the output. */
  readonly onRequest?: (name: string, output: string) => void | Promise<void>
  readonly signal?: AbortSignal
  /** Puts something into the folder that the output goes into, before the run. */
  readonly prepare?: (parent: string) => Promise<unknown>
  /** The address to give as --project, when it is not that of the project. */
  readonly url?: string
  /** Stands between the program and the fake GitHub CLI. */
  readonly wrapRunner?: (runner: GhRunner) => GhRunner
  /** What answers a request for an upload. Without it, a request for one fails the test. */
  readonly fetch?: typeof fetch
  /** What a pause is. Without it, a pause is over at once. */
  readonly sleep?: (milliseconds: number) => Promise<void>
}

/** Runs the command line against a project and a folder that does not exist yet. */
export async function runMigration(project: FakeProject, setup: RunSetup = {}) {
  const parent = await workFolder()
  // Where the program keeps what it fetched until it is written: a folder beside, never in, the output.
  const waiting = await workFolder()
  await setup.prepare?.(parent)
  const output = join(parent, "new workspace")
  const github = fakeGitHub(project, setup.github)
  const wrap = setup.wrapRunner ?? ((runner: GhRunner) => runner)
  const out: string[] = []
  const err: string[] = []
  const deps: MainDeps = {
    runner: () => async (args, options) => {
      if (args[0] === "api") {
        await setup.onRequest?.(/query=query\s+(\w+)/.exec(args.join(" "))?.[1] ?? "", output)
      }
      return wrap(github.runner)(args, options)
    },
    readTextFile: async (path) => {
      const text = setup.files?.[path]
      if (text === undefined) {
        throw new Error("no such file")
      }
      return text
    },
    openFolder: setup.openFolder ?? ((path) => createNodeFileSystem(path)),
    fetch:
      setup.fetch ??
      (async (input) => {
        throw new Error(`The test did not expect a request for ${String(input)}`)
      }),
    temporaryDirectory: () => mkdtemp(join(waiting, "fetched-")),
    signal: setup.signal ?? new AbortController().signal,
    now: () => NOW,
    sleep: setup.sleep ?? (async () => {}),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  }
  const url =
    setup.url ??
    `https://github.com/${project.ownerType === "user" ? "users" : "orgs"}/${project.owner}/projects/${project.number}`
  const code = await main(["github", "--project", url, "--output", output, ...(setup.args ?? [])], deps)
  return { code, out, err, output, parent, github, waiting }
}

/** Runs the command line with arguments of the test's own. Starting `gh` fails the test: nothing here should need it. */
export async function runArguments(args: readonly string[], files: Readonly<Record<string, string>> = {}) {
  const out: string[] = []
  const err: string[] = []
  let started = false
  const code = await main(args, {
    runner: () => async () => {
      started = true
      throw new Error("The test did not expect gh to be started.")
    },
    readTextFile: async (path) => {
      const text = files[path]
      if (text === undefined) {
        throw new Error("no such file")
      }
      return text
    },
    openFolder: (path) => createNodeFileSystem(path),
    fetch: async (input) => {
      throw new Error(`The test did not expect a request for ${String(input)}`)
    },
    temporaryDirectory: () => workFolder(),
    signal: new AbortController().signal,
    now: () => NOW,
    sleep: async () => {},
    out: (line) => out.push(line),
    err: (line) => err.push(line),
  })
  return { code, out, err, started }
}

/** Every file below a folder, by its path with forward slashes. */
export async function filesIn(folder: string, prefix = ""): Promise<string[]> {
  const found: string[] = []
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      found.push(...(await filesIn(join(folder, entry.name), path)))
    } else {
      found.push(path)
    }
  }
  return found
}

export const readText = (folder: string, path: string) => readFile(join(folder, ...path.split("/")), "utf8")

/** Opens a workspace the way the app does: through the core, with nothing of the migrator. */
export async function openWritten(folder: string) {
  const opened = await openWorkspace(createNodeFileSystem(folder), createNodeEnvironment({ appVersion: "0.0.0-test" }))
  if (!opened.ok) {
    throw new Error(`${opened.error.code}: ${opened.error.message}`)
  }
  return opened.data
}
