import { ATTACHMENT_ORIGIN } from "@napkid/contracts"

export const ATTACHMENT_HOST = "attachments"

/** True for an address of the attachment protocol (spec 14.3, 14.4). */
export function isAttachmentUrl(url: string): boolean {
  const parsed = URL.parse(url)
  return parsed !== null && `${parsed.protocol}//${parsed.host}` === ATTACHMENT_ORIGIN
}

export interface AttachmentRequestTarget {
  readonly workspaceId: string
  readonly issueId: number
  readonly name: string
}

/**
 * What an address of the attachment protocol names, or `null` when it does not name one file of one
 * issue. The address has exactly three parts: workspace, issue, file. Anything that could stand for
 * another place is refused outright instead of being normalized.
 */
export function parseAttachmentUrl(requestUrl: string): AttachmentRequestTarget | null {
  const url = URL.parse(requestUrl)
  if (url === null || !isAttachmentUrl(requestUrl) || url.search !== "" || url.username !== "" || url.password !== "") {
    return null
  }
  const segments = url.pathname.split("/").slice(1)
  if (segments.length !== 3) {
    return null
  }
  let decoded: string[]
  try {
    decoded = segments.map((segment) => decodeURIComponent(segment))
  } catch {
    return null
  }
  const [workspaceId = "", issue = "", name = ""] = decoded
  if (workspaceId === "" || !/^[1-9][0-9]{0,15}$/.test(issue) || name === "" || name === "." || name === "..") {
    return null
  }
  // A separator, a drive or stream colon, or a NUL has no place in the name of one file.
  if (/[\\/:\0]/.test(name)) {
    return null
  }
  return { workspaceId, issueId: Number(issue), name }
}

export interface AttachmentProtocolOptions {
  /**
   * The content of an attachment of the open workspace that may be shown inline, with its content
   * type; `null` for everything else: another workspace, a file that is not there, a type that is not
   * shown inline. Where the file is, and that no link is followed, is the workspace's business.
   */
  readonly read: (target: AttachmentRequestTarget) => Promise<{ data: Uint8Array; contentType: string } | null>
}

/**
 * Serves attachment images to the preview (spec 14.4): one file of one issue of the open workspace
 * per address, with a fixed content type and with sniffing off. Should such an address ever be opened
 * as a page, its own policy allows it nothing.
 */
export function createAttachmentProtocolHandler(
  options: AttachmentProtocolOptions,
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method !== "GET") {
      return new Response(null, { status: 405 })
    }
    const target = parseAttachmentUrl(request.url)
    const found = target === null ? null : await options.read(target).catch(() => null)
    if (found === null) {
      return new Response(null, { status: 404 })
    }
    return new Response(new Uint8Array(found.data), {
      status: 200,
      headers: {
        "Content-Type": found.contentType,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        // The file can be replaced by another one of the same name.
        "Cache-Control": "no-store",
      },
    })
  }
}
