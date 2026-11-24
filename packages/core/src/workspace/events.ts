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
  /** Another configuration is in effect, or `config.yaml` can or cannot be used any more (spec 7.10). */
  | { readonly type: "config-changed" }
  /** How far a change that rewrites issue files has come: steps done, of all its steps (spec 7.7). */
  | { readonly type: "bulk-progress"; readonly done: number; readonly total: number }
  /**
   * A committed change started to wait for a file it cannot get at, waits for another one now, or is
   * finished (spec 10.4). What waits is asked for with `pendingOperation`.
   */
  | { readonly type: "pending-changed" }
  /** The session stopped writing for good; the workspace has to be opened again. */
  | {
      readonly type: "closed"
      readonly code: "WORKSPACE_LOCK_LOST" | "WORKSPACE_RECOVERY_REQUIRED" | "WORKSPACE_NOT_FOUND"
    }
