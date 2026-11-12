import { isAppContentUrl } from "../app-origin"

export interface RequestPolicy {
  /** The development server, in development builds only. */
  readonly devServerUrl: string | null
  /** The developer tools load their own bundled pages; development builds only. */
  readonly allowDevTools: boolean
}

/** Decides whether a request from the app's session may proceed (spec 14.3). Everything else is cancelled. */
export function isAllowedRequestUrl(url: string, policy: RequestPolicy): boolean {
  if (isAppContentUrl(url, policy.devServerUrl)) {
    return true
  }
  return policy.allowDevTools && URL.parse(url)?.protocol === "devtools:"
}
