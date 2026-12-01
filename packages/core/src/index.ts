export { CoreError } from "./errors/core-error"
export type { RevisionEvent, RevisionSource } from "./history/revisions"
export {
  attachmentDirectory,
  attachmentFileName,
  attachmentReference,
  pastedImageName,
} from "./issues/attachment-names"
export type { ExtraValue } from "./issues/issue-file"
export { formatIssueId, type IssueFileName, isValidIssueId, issueFileName, parseIssueFileName } from "./issues/issue-id"
export { writeFileDurable } from "./persistence/durable-write"
export type { DirEntry, FileKind, FileStat, FileSystem, FileSystemFailure } from "./persistence/file-system"
export { FileSystemError } from "./persistence/file-system"
export { createNodeFileSystem } from "./persistence/node-file-system"
export type { PendingTransaction } from "./persistence/transaction"
export { createNodeEnvironment, type Environment } from "./workspace/environment"
export type { FormerLocks, WorkspaceLockedDetails } from "./workspace/lock"
export { workspaceDirectory } from "./workspace/node-workspace"
export type { WorkspaceEvent } from "./workspace/events"
export {
  type PopulateAttachment,
  type PopulateIssue,
  type PopulateRequest,
  type PopulateUpdate,
  populateWorkspace,
} from "./workspace/populate"
export type { WorkspaceSession } from "./workspace/session"
export {
  createWorkspace,
  type DirectoryInspection,
  inspectDirectory,
  type OpenOptions,
  openWorkspace,
} from "./workspace/workspace"
