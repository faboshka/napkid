import { readFile } from "node:fs/promises"
import { extname, resolve, sep } from "node:path"
import { APP_HOST, APP_SCHEME } from "./app-origin"

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
}

/**
 * Maps a request URL to a file inside the renderer directory, or to null when the URL does not name one.
 * Anything that could leave the directory is refused outright instead of being normalized.
 */
export function resolveAppFilePath(requestUrl: string, rendererDir: string): string | null {
  const url = URL.parse(requestUrl)
  if (url === null || url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) {
    return null
  }
  let pathname: string
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  // A backslash is a separator on Windows and a colon selects a drive or a stream there; no served file needs either.
  if (/[\\:\0]/.test(pathname)) {
    return null
  }
  const segments = pathname.split("/").filter((segment) => segment !== "")
  if (segments.length === 0 || segments.some((segment) => segment === "." || segment === "..")) {
    return null
  }
  const root = resolve(rendererDir)
  const filePath = resolve(root, ...segments)
  return filePath.startsWith(root + sep) ? filePath : null
}

export interface AppProtocolOptions {
  readonly rendererDir: string
  readonly contentSecurityPolicy: string
}

/** Serves the built renderer files, and nothing else, with the security headers on every response. */
export function createAppProtocolHandler(options: AppProtocolOptions): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method !== "GET") {
      return new Response(null, { status: 405 })
    }
    const filePath = resolveAppFilePath(request.url, options.rendererDir)
    const contentType = filePath === null ? undefined : CONTENT_TYPES[extname(filePath).toLowerCase()]
    if (filePath === null || contentType === undefined) {
      return new Response(null, { status: 404 })
    }
    let body: Uint8Array<ArrayBuffer>
    try {
      body = new Uint8Array(await readFile(filePath))
    } catch {
      return new Response(null, { status: 404 })
    }
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Security-Policy": options.contentSecurityPolicy,
        "X-Content-Type-Options": "nosniff",
      },
    })
  }
}
