import {
  type ConfigIssue,
  defaultWorkspaceConfig,
  SCHEMA_VERSION,
  validateWorkspaceConfig,
  type WorkspaceConfig,
} from "@napkid/contracts"
import { parseDocument } from "yaml"
import { renderPlain, renderQuoted } from "../issues/frontmatter"
import { contentHash } from "../persistence/hash"

export type ConfigResult =
  | { readonly kind: "valid"; readonly config: WorkspaceConfig; readonly hash: string }
  /** Written by a newer napkid. Such a workspace is not opened and nothing in it is changed (spec 7.9). */
  | { readonly kind: "newer"; readonly version: number }
  | { readonly kind: "invalid"; readonly issues: readonly ConfigIssue[] }

/** Reads and validates the bytes of `config.yaml` (spec 7.1, 7.2). Never throws. */
export function readConfig(bytes: Uint8Array): ConfigResult {
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return { kind: "invalid", issues: [{ path: "", message: "The file is not valid UTF-8 text." }] }
  }
  const document = parseDocument(text, { version: "1.2", uniqueKeys: true, merge: false })
  const error = document.errors[0]
  if (error !== undefined) {
    const line = error.linePos?.[0].line
    const reason = (error.message.split("\n")[0] ?? "").replace(/ at line \d+, column \d+:?$/, "").replace(/\.$/, "")
    return {
      kind: "invalid",
      issues: [{ path: "", message: `Not valid YAML${line === undefined ? "" : ` on line ${line}`}: ${reason}.` }],
    }
  }
  let value: unknown
  try {
    value = document.toJS()
  } catch {
    return { kind: "invalid", issues: [{ path: "", message: "Not valid YAML: an alias refers to a missing anchor." }] }
  }
  const version =
    typeof value === "object" && value !== null ? (value as { schema_version?: unknown }).schema_version : undefined
  if (typeof version === "number" && Number.isInteger(version) && version > SCHEMA_VERSION) {
    return { kind: "newer", version }
  }
  const result = validateWorkspaceConfig(value)
  return result.ok
    ? { kind: "valid", config: result.config, hash: contentHash(bytes) }
    : { kind: "invalid", issues: result.issues }
}

/** The text of `config.yaml` for a new workspace, in the layout of spec 7.1. */
export function renderDefaultConfig(name: string): string {
  const config = defaultWorkspaceConfig(name)
  const field = (key: "priority" | "due_date" | "tags"): string[] => [
    `  ${key}:`,
    `    mode: ${config.fields[key].mode}`,
    `    visibility: ${config.fields[key].visibility}`,
  ]
  return [
    `schema_version: ${config.schema_version}`,
    "",
    "workspace:",
    `  name: ${renderQuoted(config.workspace.name)}`,
    "",
    "fields:",
    ...field("priority"),
    ...field("due_date"),
    ...field("tags"),
    "",
    "statuses:",
    `  default: ${config.statuses.default}`,
    "  options:",
    ...config.statuses.options.map(
      (option) =>
        `    - { id: ${option.id}, name: ${renderPlain(option.name)}, category: ${option.category}, color: ${renderQuoted(option.color)} }`,
    ),
    "",
    "priorities:",
    "  default: null",
    "  options:",
    ...config.priorities.options.map(
      (option) => `    - { id: ${option.id}, name: ${renderPlain(option.name)}, color: ${renderQuoted(option.color)} }`,
    ),
    "",
    "archiving:",
    "  automatic:",
    `    enabled: ${config.archiving.automatic.enabled}`,
    `    after_days: ${config.archiving.automatic.after_days}`,
    "",
    "configuration_history:",
    `  max_revisions: ${config.configuration_history.max_revisions}`,
    "",
  ].join("\n")
}
