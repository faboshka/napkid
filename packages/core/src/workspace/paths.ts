import { formatIssueId, issueFileName } from "../issues/issue-id"

/** Where things are in a workspace (spec 5.1). All paths are relative to the workspace root. */
export const WORKSPACE_PATHS = {
  internal: ".napkid",
  config: ".napkid/config.yaml",
  state: ".napkid/state.json",
  lock: ".napkid/lock",
  gitignore: ".napkid/.gitignore",
  history: ".napkid/history",
  configHistory: ".napkid/config-history",
  archive: ".napkid/archive",
  trash: ".napkid/trash",
  recovery: ".napkid/recovery",
  transactions: ".napkid/recovery/transactions",
  setAside: ".napkid/recovery/set-aside",
  drafts: ".napkid/recovery/drafts",
} as const

export function issuePath(id: number): string {
  return issueFileName(id)
}

export function historyDirectory(id: number): string {
  return `${WORKSPACE_PATHS.history}/${formatIssueId(id)}`
}

/** A revision number in file names: zero-padded to at least six digits, like an issue ID (spec 9.1). */
export function revisionPaths(id: number, revision: number): { snapshot: string; metadata: string } {
  const name = String(revision).padStart(6, "0")
  return { snapshot: `${historyDirectory(id)}/${name}.md`, metadata: `${historyDirectory(id)}/${name}.json` }
}
