export const APP_SCHEME = "napkid"
export const APP_HOST = "app"
export const APP_ENTRY_URL = `${APP_SCHEME}://${APP_HOST}/index.html`

/**
 * True when the URL is the application's own content: the app protocol, or the development server
 * when one is given. Development builds are the only ones that pass a development server.
 */
export function isAppContentUrl(url: string, devServerUrl: string | null): boolean {
  const parsed = URL.parse(url)
  if (parsed === null) {
    return false
  }
  if (parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST) {
    return true
  }
  const devServer = devServerUrl === null ? null : URL.parse(devServerUrl)
  if (devServer === null) {
    return false
  }
  // The development server pushes module updates over a WebSocket on the same host and port.
  return parsed.host === devServer.host && (parsed.protocol === devServer.protocol || parsed.protocol === "ws:")
}
