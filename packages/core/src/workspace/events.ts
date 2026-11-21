import type { StoredLocation } from "@napkid/contracts"

/** What a session tells its listeners. Each event is a prompt to ask again, not the data itself (spec 13.3). */
export type WorkspaceEvent =
  | { readonly type: "issue-added" | "issue-changed"; readonly id: number; readonly version: string }
  | { readonly type: "issue-removed"; readonly id: number }
  | { readonly type: "problems-changed" }
  /** A file was added to or removed from the attachments of an issue. The issue file did not change. */
  | { readonly type: "attachments-changed"; readonly id: number }
  /** The archive or the trash holds something else than before (spec 8.7). */
  | { readonly type: "stored-changed"; readonly location: StoredLocation }
  /** The session stopped writing for good; the workspace has to be opened again. */
  | { readonly type: "closed"; readonly code: "WORKSPACE_LOCK_LOST" | "WORKSPACE_RECOVERY_REQUIRED" }
