import { attachmentDirectory, attachmentNameOf, inlineImageType } from "@napkid/contracts"
import type { IssueDocument } from "./issue-file"

export { attachmentDirectory, inlineImageType }

// Names and references of attachments (spec 8.6). Everything here is pure: no file is touched.

export const ATTACHMENT_NAME_MAX_LENGTH = 100
/** Most file systems limit a name to 255 bytes or units; this leaves room for a numeric suffix. */
const ATTACHMENT_NAME_MAX_BYTES = 240

// Not allowed in a file name on at least one supported system, or awkward in a Markdown reference.
function isUnsafeCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0
  return code < 0x20 || code === 0x7f || '<>:"/\\|?*'.includes(character)
}

const RESERVED_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

/** Shortens a name from the end of its stem, keeping the extension, until it fits both limits. */
function shortened(stem: string, extension: string): string {
  const points = [...stem]
  const fits = (candidate: string): boolean => {
    const name = candidate + extension
    return [...name].length <= ATTACHMENT_NAME_MAX_LENGTH && utf8Length(name) <= ATTACHMENT_NAME_MAX_BYTES
  }
  while (points.length > 1 && !fits(points.join(""))) {
    points.pop()
  }
  return points.join("").trimEnd() + extension
}

/** Two names that one file system would take for the same file. */
function sameFile(a: string, b: string): boolean {
  return a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase()
}

/**
 * The name an imported file gets (spec 8.6): the original name where possible, made safe for every
 * supported system, at most 100 characters, and different from every existing name without regard
 * to case, so that no attachment is ever overwritten and the folder means the same on every system.
 */
export function attachmentFileName(original: string, existing: Iterable<string>): string {
  const base = original.slice(Math.max(original.lastIndexOf("/"), original.lastIndexOf("\\")) + 1).normalize("NFC")
  let cleaned = [...base]
    .map((character) => (isUnsafeCharacter(character) ? "_" : character))
    .join("")
    .trim()
    // Windows drops dots and spaces from the end of a name.
    .replace(/[. ]+$/, "")
  if (cleaned === "" || /^\.+$/.test(cleaned)) {
    cleaned = "attachment"
  }
  const dot = cleaned.lastIndexOf(".")
  let stem = dot <= 0 ? cleaned : cleaned.slice(0, dot)
  // An extension longer than this is part of the name, not a type.
  const extension = dot <= 0 || cleaned.length - dot > 17 ? "" : cleaned.slice(dot)
  if (extension === "") {
    stem = cleaned
  }
  // A device name is reserved on Windows whatever extension follows it.
  if (RESERVED_DEVICE_NAME.test(stem.split(".")[0] ?? "")) {
    stem = `_${stem}`
  }
  const taken = [...existing]
  const first = shortened(stem, extension)
  if (!taken.some((name) => sameFile(name, first))) {
    return first
  }
  for (let suffix = 2; ; suffix += 1) {
    const candidate = shortened(stem, `-${suffix}${extension}`)
    if (!taken.some((name) => sameFile(name, candidate))) {
      return candidate
    }
  }
}

/** The name of a pasted image (spec 8.6): the time it was pasted, in UTC like every stored time. */
export function pastedImageName(timeMs: number, extension = "png"): string {
  const stamp = new Date(timeMs).toISOString()
  return `pasted-${stamp.slice(0, 10).replaceAll("-", "")}-${stamp.slice(11, 19).replaceAll(":", "")}.${extension}`
}

/** A file name inside a Markdown destination: encoded only where Markdown or a URL would misread it. */
function encodeForReference(name: string): string {
  return [...name]
    .map((character) => {
      const needs = /[\s()<>%#?"'`[\]\\]/.test(character)
      return needs
        ? [...new TextEncoder().encode(character)]
            .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`)
            .join("")
        : character
    })
    .join("")
}

/**
 * The Markdown that refers to an attachment (spec 8.6): relative to the issue file, with forward
 * slashes, so that it stays valid wherever the issue moves. An image for a file that is shown inline,
 * a link otherwise.
 */
export function attachmentReference(id: number, name: string): string {
  const path = `${attachmentDirectory(id)}/${encodeForReference(name)}`
  const label = name.replace(/[[\]\\]/g, "\\$&")
  if (inlineImageType(name) === null) {
    return `[${label}](${path})`
  }
  const dot = label.lastIndexOf(".")
  return `![${dot <= 0 ? label : label.slice(0, dot)}](${path})`
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const INLINE_DESTINATION = /\]\(\s*(?:<([^>\n]*)>|([^)\s]+))/g
const DEFINITION = /^ {0,3}\[[^\]]+\]:\s*(?:<([^>\n]*)>|(\S+))/

/**
 * The attachments that the text of an issue refers to: in its description and in its updates that are
 * not deleted. Links and images count alike, written inline or as a reference definition; code blocks
 * do not.
 */
export function referencedAttachments(document: IssueDocument): string[] {
  const texts = [
    document.body.description.text,
    ...document.body.updates.filter((update) => update.deletedAt === null).map((update) => update.text),
  ]
  const names = new Set<string>()
  for (const text of texts) {
    let fence: string | null = null
    for (const line of text.split("\n")) {
      const marker = FENCE.exec(line)?.[1]
      if (marker !== undefined) {
        if (fence === null) {
          fence = marker
        } else if (marker[0] === fence[0] && marker.length >= fence.length) {
          fence = null
        }
        continue
      }
      if (fence !== null) {
        continue
      }
      const destinations = [...line.matchAll(INLINE_DESTINATION)].map((match) => match[1] ?? match[2] ?? "")
      const definition = DEFINITION.exec(line)
      if (definition !== null) {
        destinations.push(definition[1] ?? definition[2] ?? "")
      }
      for (const destination of destinations) {
        const name = attachmentNameOf(destination, document.fields.id)
        if (name !== null) {
          names.add(name)
        }
      }
    }
  }
  return [...names].sort()
}
