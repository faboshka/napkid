import { open, rm } from "node:fs/promises"
import { MigratorError } from "../errors.ts"
import { uploadForm, useful } from "./references.ts"

// Fetching an upload (migrator spec 20.5, 20.7 to 20.9, 28.3). This is the only place in the
// repository that opens a connection by itself. It asks GitHub for what `uploadForm` knows and for
// nothing else, sends no credentials, follows a redirect only to a host on its list, and stops at
// its limits. Whatever goes wrong is a reason, not a failure of the migration.

export interface DownloadLimits {
  /** The largest file that is taken, in bytes. */
  readonly maxBytes: number
  /** How long one request may take, from the asking to the last byte. */
  readonly timeoutMs: number
  readonly maxRedirects: number
}

/** The limits of spec 20.9. One download runs at a time. */
export const DOWNLOAD_LIMITS: DownloadLimits = { maxBytes: 100 * 1024 * 1024, timeoutMs: 60_000, maxRedirects: 3 }

/**
 * The hosts a download may ask: the two an upload is addressed at, and the two that GitHub sends a
 * request on to, its storage. Those two are the ones that answered in M1
 * (docs/_internal/notes/2026-12-01-migrator-spike-second-runs.md). A redirect to any other host ends the
 * download.
 */
const HOSTS: readonly string[] = [
  "github.com",
  "user-images.githubusercontent.com",
  "objects.githubusercontent.com",
  "github-production-user-asset-6210df.s3.amazonaws.com",
]

export type Download =
  | {
      readonly ok: true
      readonly bytes: number
      /** The type the answer names, without its parameters, in lower case. */
      readonly contentType: string | null
      /** The file name the answer names, when it names one. */
      readonly fileName: string | null
    }
  | { readonly ok: false; readonly reason: string }

export interface DownloadDeps {
  readonly fetch: typeof fetch
  /** Aborted when the user ends the run. */
  readonly signal: AbortSignal
  readonly limits: DownloadLimits
}

function failed(reason: string): Download {
  return { ok: false, reason }
}

/** An address the download may ask: https, one of the hosts, the usual port, nobody's name in it. */
function allowed(address: string): URL | string {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return "it led to something that is no address"
  }
  if (url.protocol !== "https:") {
    return "it led to an address that is not https"
  }
  if (!HOSTS.includes(url.hostname) || url.port !== "" || url.username !== "" || url.password !== "") {
    return `it led to ${url.hostname}, which is not one of the hosts GitHub keeps uploads on`
  }
  return url
}

function fileNameOf(disposition: string | null): string | null {
  if (disposition === null) {
    return null
  }
  const encoded = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(disposition)?.[1]
  if (encoded !== undefined) {
    try {
      return decodeURIComponent(encoded.trim())
    } catch {
      // Not what it claims to be: the plain form is tried.
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/.exec(disposition)
  const name = (plain?.[1] ?? plain?.[2] ?? "").trim()
  return name === "" ? null : name
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`
}

/** What a status that is not 200 means for an upload. */
function refusal(status: number): string {
  if (status === 404) {
    return "GitHub answered 404: the upload is gone, or it is one that cannot be read without signing in"
  }
  if (status === 401 || status === 403) {
    return `GitHub answered ${status}: the upload is not open to a request without credentials`
  }
  return `GitHub answered ${status}`
}

/**
 * Fetches an upload into a new file. Returns what arrived, or the reason nothing did; a file that
 * was begun and not finished is removed. Throws only when the run was ended by the user.
 */
export async function downloadUpload(address: string, destination: string, deps: DownloadDeps): Promise<Download> {
  const { limits } = deps
  if (uploadForm(address) === null) {
    return failed("it is not an upload of GitHub")
  }
  let current = address
  for (let hop = 0; hop <= limits.maxRedirects; hop += 1) {
    const url = allowed(current)
    if (typeof url === "string") {
      return failed(url)
    }
    const timeout = AbortSignal.timeout(limits.timeoutMs)
    const ended = (): Download => {
      if (deps.signal.aborted) {
        throw new MigratorError("CANCELLED", "Cancelled.")
      }
      return failed(
        timeout.aborted ? `it did not arrive within ${limits.timeoutMs / 1000} seconds` : "the connection failed",
      )
    }
    let response: Response
    try {
      // No credentials, no cookies, and no redirect that is not looked at first.
      response = await deps.fetch(url, {
        redirect: "manual",
        credentials: "omit",
        headers: { accept: "*/*" },
        signal: AbortSignal.any([deps.signal, timeout]),
      })
    } catch {
      return ended()
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location")
      await response.body?.cancel().catch(() => undefined)
      if (location === null) {
        return failed("GitHub sent it elsewhere without saying where")
      }
      current = URL.canParse(location, url.href) ? new URL(location, url).toString() : location
      continue
    }
    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? null
    const announced = Number(response.headers.get("content-length") ?? "0")
    const reason =
      response.status !== 200
        ? refusal(response.status)
        : contentType === "text/html"
          ? "the answer was a page, not a file"
          : announced > limits.maxBytes
            ? `it is larger than ${megabytes(limits.maxBytes)}`
            : null
    if (reason !== null) {
      await response.body?.cancel().catch(() => undefined)
      return failed(reason)
    }

    const file = await open(destination, "wx")
    let bytes = 0
    let tooLarge = false
    try {
      // A length that was not announced, or announced wrongly, is found out here.
      for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
        bytes += chunk.byteLength
        if (bytes > limits.maxBytes) {
          tooLarge = true
          break
        }
        await file.write(chunk)
      }
    } catch {
      await file.close()
      await rm(destination, { force: true })
      return ended()
    }
    await file.close()
    if (tooLarge) {
      await response.body?.cancel().catch(() => undefined)
      await rm(destination, { force: true })
      return failed(`it is larger than ${megabytes(limits.maxBytes)}`)
    }
    return { ok: true, bytes, contentType, fileName: fileNameOf(response.headers.get("content-disposition")) }
  }
  return failed(`it was sent on more than ${limits.maxRedirects} times`)
}

/** The endings of the types an upload usually has. */
const ENDINGS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/bmp": "bmp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "application/pdf": "pdf",
  "application/zip": "zip",
  "application/json": "json",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
}

/**
 * A name for a downloaded upload, before the core makes it safe and unique: the name the answer
 * gives; else the last part of the address, when that is a file name; else what the reference
 * called it, with the ending of its type. An upload of the newer form has an identifier for an
 * address and no name anywhere but there.
 */
export function suggestedName(
  address: string,
  label: string,
  answer: { readonly fileName: string | null; readonly contentType: string | null },
): string {
  if (answer.fileName !== null) {
    return answer.fileName
  }
  const last = address.split("/").at(-1) ?? ""
  if (/\.[A-Za-z0-9]{1,8}$/.test(last)) {
    try {
      return decodeURIComponent(last)
    } catch {
      return last
    }
  }
  const ending = answer.contentType === null ? undefined : ENDINGS[answer.contentType]
  const stem = useful(label) || "attachment"
  return ending === undefined ? stem : `${stem}.${ending}`
}
