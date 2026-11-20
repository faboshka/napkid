import { createHash } from "node:crypto"

const encoder = new TextEncoder()

/** SHA-256 in the form used throughout a workspace: `sha256:` followed by lowercase hex (spec 8.1, 9.2). */
export function contentHash(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? encoder.encode(data) : data
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`
}
