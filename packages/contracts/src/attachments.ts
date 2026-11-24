import { z } from "zod"
import { IssueIdSchema } from "./fields"

/** A file in the attachment directory of an issue (spec 8.6). Its path never leaves the main process. */
export const AttachmentSchema = z.strictObject({
  name: z.string(),
  size: z.number().int().min(0),
  /** A type the preview shows inline. Every other file is a link (spec 14.4). */
  image: z.boolean(),
  /** Whether the description or an update refers to it. */
  referenced: z.boolean(),
  /** The Markdown that refers to it, relative to the issue file. */
  reference: z.string(),
})
export type Attachment = z.infer<typeof AttachmentSchema>

export const AttachmentRequestSchema = z.strictObject({ id: IssueIdSchema, name: z.string().min(1) })
export type AttachmentRequest = z.infer<typeof AttachmentRequestSchema>

/** Files above this size are imported only after a confirmation (spec 8.6). */
export const ATTACHMENT_CONFIRM_BYTES = 100 * 1024 * 1024

/**
 * What the preload script hands to the main process for an import: the paths of files the user dropped,
 * pasted, or picked, and the bytes of pasted data that is not a file, such as a screenshot. The page
 * itself never holds a path (spec 14.4).
 */
export const ImportAttachmentsRequestSchema = z.strictObject({
  id: IssueIdSchema,
  paths: z.array(z.string().min(1)),
  data: z.array(
    z.strictObject({
      name: z.string(),
      /** The media type the clipboard gave. */
      type: z.string(),
      bytes: z.instanceof(Uint8Array),
    }),
  ),
})
export type ImportAttachmentsRequest = z.infer<typeof ImportAttachmentsRequestSchema>

export const AttachmentsChangedEventSchema = z.strictObject({ id: IssueIdSchema })
export type AttachmentsChangedEvent = z.infer<typeof AttachmentsChangedEventSchema>

/** Where the attachments of an issue live, relative to the issue file, with forward slashes (spec 8.6). */
export function attachmentDirectory(issueId: number): string {
  return `attachments/${String(issueId).padStart(6, "0")}`
}

/**
 * File types the app shows inline, always as an image element and never in any other way.
 *
 * An SVG can carry script, links, and references to other files. Used as an image, none of it has
 * any effect: the runtime draws the picture and runs, follows, and loads nothing (ADR 0025).
 */
const INLINE_IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
}

/** The content type of an attachment that is shown inline, or `null` for one that is only linked. */
export function inlineImageType(name: string): string | null {
  const dot = name.lastIndexOf(".")
  return dot <= 0 ? null : (INLINE_IMAGE_TYPES[name.slice(dot + 1).toLowerCase()] ?? null)
}

/**
 * The attachment that a link destination in the text of an issue names, or `null` when it names
 * something else. Only a file directly in the attachment folder of that issue counts.
 */
export function attachmentNameOf(destination: string, issueId: number): string | null {
  let path = destination.split(/[?#]/)[0] ?? ""
  try {
    path = decodeURIComponent(path)
  } catch {
    // Not valid percent-encoding: the destination is taken as written.
  }
  path = path.replace(/^\.\//, "")
  const directory = attachmentDirectory(issueId)
  if (!path.startsWith(`${directory}/`)) {
    return null
  }
  const name = path.slice(directory.length + 1)
  return name === "" || name === "." || name === ".." || name.includes("/") || name.includes("\\") ? null : name
}

/** The scheme and host that serve attachment images to the preview (spec 14.4). */
export const ATTACHMENT_ORIGIN = "napkid://attachments"

/**
 * The address of an attachment image for the preview. It names the workspace, the issue, and the file,
 * and is good only while that workspace is open. It is never stored: Markdown holds the relative
 * reference (spec 8.6).
 */
export function attachmentUrl(workspaceId: string, issueId: number, name: string): string {
  return `${ATTACHMENT_ORIGIN}/${encodeURIComponent(workspaceId)}/${issueId}/${encodeURIComponent(name)}`
}
