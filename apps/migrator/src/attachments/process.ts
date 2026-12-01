import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { inlineImageType } from "@napkid/contracts"
import { attachmentFileName, attachmentReference, type PopulateAttachment, type PopulateIssue } from "@napkid/core"
import type { PreparedIssue } from "../migration/issues.ts"
import { type DownloadDeps, downloadUpload, suggestedName } from "./download.ts"
import { type Reference, type Resolution, referencesIn, rewriteReferences } from "./references.ts"

// What becomes of the uploads an issue refers to (migrator spec 20.1): downloaded and made its
// attachments, left as the addresses they are, or taken out of the text.

export type AttachmentMode = "download" | "links-only" | "skip"

export const ATTACHMENT_MODES: readonly AttachmentMode[] = ["download", "links-only", "skip"]

/** What was done about the uploads of one issue, for the report. */
export interface AttachmentNotes {
  /** How often its description and its comments refer to an upload. */
  readonly references: number
  /** Files that were fetched and are attachments of the issue now. */
  readonly downloaded: number
  /** Uploads that could not be fetched, each once, with the reason. Their references stay. */
  readonly failed: readonly { readonly url: string; readonly reason: string }[]
  /** References that were taken out of the text. */
  readonly removed: number
  /** References that are still the addresses they were. */
  readonly kept: number
}

export type MigratedIssue = PreparedIssue & { readonly attachments: AttachmentNotes }

export interface Downloader extends DownloadDeps {
  /** A folder of the migrator's own that the fetched files wait in until the workspace is written. */
  readonly directory: string
  /** Told after every upload that was asked for: how many are done, of how many. */
  readonly onProgress: (done: number, total: number) => void
}

const texts = (issue: PopulateIssue): string[] => [issue.description, ...issue.updates.map((update) => update.text)]

/** The uploads an issue refers to, each once, with what its first reference called it. */
function uploadsOf(issue: PopulateIssue): Map<string, string> {
  const uploads = new Map<string, string>()
  const note = (url: string, label: string) => {
    if (!uploads.has(url)) {
      uploads.set(url, label)
    }
  }
  for (const reference of texts(issue).flatMap(referencesIn)) {
    note(reference.url, "label" in reference ? reference.label : "")
    if (reference.kind === "linked image") {
      note(reference.target, "")
    }
  }
  return uploads
}

function rewritten(issue: PopulateIssue, resolve: (reference: Reference) => Resolution): PopulateIssue {
  return {
    ...issue,
    description: rewriteReferences(issue.description, resolve),
    updates: issue.updates.map((update) => ({ ...update, text: rewriteReferences(update.text, resolve) })),
  }
}

/** The destination of the Markdown that the core writes for an attachment: what stands between its last brackets. */
function destinationOf(reference: string): string {
  return reference.slice(reference.lastIndexOf("](") + 2, -1)
}

/**
 * Fetches nothing: every reference to an upload stays the address it is (`links-only`), or is
 * taken out of the text (`skip`). A dry run leaves them too, whatever a real run would do.
 */
export function withoutDownloads(issues: readonly PreparedIssue[], mode: "links-only" | "skip"): MigratedIssue[] {
  return issues.map((prepared) => {
    const references = texts(prepared.issue).flatMap(referencesIn).length
    if (mode === "links-only") {
      return { ...prepared, attachments: { references, downloaded: 0, failed: [], removed: 0, kept: references } }
    }
    return {
      ...prepared,
      issue: rewritten(prepared.issue, () => ({ kind: "remove" })),
      attachments: { references, downloaded: 0, failed: [], removed: references, kept: 0 },
    }
  })
}

/**
 * Fetches the uploads every issue refers to and makes them its attachments (spec 20.2), one after
 * the other. An upload that cannot be fetched keeps its reference and is noted with the reason; it
 * never fails the issue (spec 20.5). The same address in two issues is fetched twice and makes two
 * files (spec 20.10); in one issue it is fetched once, however often the text refers to it.
 */
export async function downloadAttachments(
  issues: readonly PreparedIssue[],
  downloader: Downloader,
): Promise<MigratedIssue[]> {
  const total = issues.reduce((sum, one) => sum + uploadsOf(one.issue).size, 0)
  let asked = 0
  const migrated: MigratedIssue[] = []
  for (const prepared of issues) {
    const { issue } = prepared
    const local = new Map<string, Resolution>()
    const names: string[] = []
    const attachments: PopulateAttachment[] = []
    const failed: { url: string; reason: string }[] = []
    for (const [url, label] of uploadsOf(issue)) {
      asked += 1
      const waiting = join(downloader.directory, String(asked))
      const answer = await downloadUpload(url, waiting, downloader)
      downloader.onProgress(asked, total)
      if (!answer.ok) {
        failed.push({ url, reason: answer.reason })
        continue
      }
      // The core makes the name safe on every system and different from the others of this issue.
      const name = attachmentFileName(suggestedName(url, label, answer), names)
      names.push(name)
      attachments.push({ name, data: () => readFile(waiting) })
      const reference = attachmentReference(issue.id, name)
      local.set(url, {
        kind: "local",
        path: destinationOf(reference),
        reference,
        image: inlineImageType(name) !== null,
      })
    }
    const before = texts(issue).flatMap(referencesIn)
    migrated.push({
      ...prepared,
      issue: { ...rewritten(issue, (reference) => local.get(reference.url) ?? { kind: "keep" }), attachments },
      attachments: {
        references: before.length,
        downloaded: attachments.length,
        failed,
        removed: 0,
        // A reference to an upload that could not be fetched is still the address it was.
        kept: before.filter((reference) => !local.has(reference.url)).length,
      },
    })
  }
  return migrated
}
