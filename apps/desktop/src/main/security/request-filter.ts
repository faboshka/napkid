import { isAppContentUrl } from "../app-origin"
import { isAttachmentUrl } from "../attachment-protocol"

export interface RequestPolicy {
  /** The development server, in development builds only. */
  readonly devServerUrl: string | null
  /** The developer tools load their own bundled pages; development builds only. */
  readonly allowDevTools: boolean
}

/** Decides whether a request from the app's session may proceed (spec 14.3). Everything else is cancelled. */
export function isAllowedRequestUrl(url: string, policy: RequestPolicy): boolean {
  // The app's own pages, and attachment images of the open workspace: both are served by the app itself.
  if (isAppContentUrl(url, policy.devServerUrl) || isAttachmentUrl(url)) {
    return true
  }
  return policy.allowDevTools && URL.parse(url)?.protocol === "devtools:"
}
