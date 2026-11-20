import { ATTACHMENT_ORIGIN } from "@napkid/contracts"

/**
 * The Content Security Policy sent with the application's pages (spec 14.2). Images may also come from
 * the attachment protocol, which serves files of the open workspace and nothing else (spec 14.3, 14.4).
 * A development server needs inline scripts and styles and a WebSocket for module updates;
 * those relaxations exist only when a development server is given.
 */
export function buildContentSecurityPolicy(devServerUrl: string | null): string {
  const devServer = devServerUrl === null ? null : URL.parse(devServerUrl)
  const directives =
    devServer === null
      ? [
          "default-src 'none'",
          "script-src 'self'",
          "style-src 'self'",
          `img-src 'self' ${ATTACHMENT_ORIGIN}`,
          "font-src 'self'",
          "connect-src 'none'",
        ]
      : [
          "default-src 'none'",
          "script-src 'self' 'unsafe-inline'",
          "style-src 'self' 'unsafe-inline'",
          `img-src 'self' data: ${ATTACHMENT_ORIGIN}`,
          "font-src 'self'",
          `connect-src 'self' ws://${devServer.host}`,
        ]
  return [...directives, "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join("; ")
}
