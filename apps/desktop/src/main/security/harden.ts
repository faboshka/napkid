import type { App, Session } from "electron"
import { isAppContentUrl } from "../app-origin"
import { isAllowedRequestUrl, type RequestPolicy } from "./request-filter"

/** Denies every permission and cancels every request that is not the app's own content (spec 14.2, 14.3). */
export function hardenSession(session: Session, policy: RequestPolicy, devServerPolicyHeader: string | null): void {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.setPermissionCheckHandler(() => false)
  session.setDevicePermissionHandler(() => false)
  // The spellchecker would download dictionaries on Windows and Linux (spec 14.5).
  session.setSpellCheckerEnabled(false)

  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedRequestUrl(details.url, policy) })
  })

  // The app protocol sends the policy itself. Pages from a development server get it added here.
  if (devServerPolicyHeader !== null) {
    session.webRequest.onHeadersReceived((details, callback) => {
      if (isAppContentUrl(details.url, policy.devServerUrl)) {
        callback({
          responseHeaders: { ...details.responseHeaders, "Content-Security-Policy": [devServerPolicyHeader] },
        })
      } else {
        callback({})
      }
    })
  }
}

/** No new windows, no embedded pages, and no navigation away from the app, for every page that is ever created. */
export function hardenWebContents(app: App, devServerUrl: string | null): void {
  app.on("web-contents-created", (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: "deny" }))
    contents.on("will-attach-webview", (event) => event.preventDefault())
    contents.on("will-navigate", (event, url) => {
      if (!isAppContentUrl(url, devServerUrl)) {
        event.preventDefault()
      }
    })
  })
}
