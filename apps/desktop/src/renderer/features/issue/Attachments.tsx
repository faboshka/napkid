import type { Attachment } from "@napkid/contracts"
import { FolderOpen, Paperclip, Plus, TextCursorInput, Trash2 } from "lucide-react"
import { useIssues, usePrompts } from "@/app/stores"
import { Button } from "@/components/ui/button"
import type { IssueEntry } from "@/stores/issue-store"

export function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  const units = ["KB", "MB", "GB"]
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

/** The Markdown for files that were just attached: one reference per line. */
export function referencesTo(attachments: readonly Attachment[]): string {
  return attachments.map((attachment) => attachment.reference).join("\n")
}

/**
 * The files of an issue (spec 8.6): what is in its attachment folder, whether the text refers to each,
 * and what can be done with it. Deleting a file is final, because attachments have no history.
 */
export function Attachments({ id, entry }: { id: number; entry: IssueEntry }) {
  const chooseAttachments = useIssues((state) => state.chooseAttachments)
  const deleteAttachment = useIssues((state) => state.deleteAttachment)
  const revealAttachment = useIssues((state) => state.revealAttachment)
  const insertText = useIssues((state) => state.insertText)
  const ask = usePrompts((state) => state.ask)
  const readOnly = entry.unavailable !== null
  const { attachments } = entry

  async function add() {
    const added = await chooseAttachments(id)
    if (added.length > 0) {
      insertText(id, referencesTo(added))
    }
  }

  async function remove(attachment: Attachment) {
    const choice = await ask({
      title: "Delete attachment",
      message: `"${attachment.name}" is removed from the workspace for good: attachments have no history.${
        attachment.referenced ? " The text of the issue still refers to it." : ""
      }`,
      actions: [
        { id: "keep", label: "Cancel", variant: "outline" },
        { id: "delete", label: "Delete", variant: "destructive" },
      ],
      cancel: "keep",
    })
    if (choice === "delete") {
      await deleteAttachment(id, attachment.name)
    }
  }

  return (
    <section aria-labelledby={`attachments-title-${id}`} className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id={`attachments-title-${id}`} className="text-sm font-semibold">
          Attachments
        </h3>
        <Button variant="outline" size="sm" disabled={readOnly} onClick={() => void add()}>
          <Plus aria-hidden="true" />
          Add files
        </Button>
      </div>
      {attachments !== null && attachments.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No attachments. Add files here, drop them on the issue, or paste them.
        </p>
      )}
      {attachments !== null && attachments.length > 0 && (
        <ul aria-label="Attachments" className="flex flex-col gap-1">
          {attachments.map((attachment) => (
            <li key={attachment.name} className="flex items-center gap-2 rounded-md border px-2 py-1 text-sm">
              <Paperclip aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
              <span dir="auto" className="min-w-0 flex-1 truncate" title={attachment.name}>
                {attachment.name}
              </span>
              {!attachment.referenced && (
                <span className="shrink-0 rounded-sm border px-1.5 text-xs text-muted-foreground">Not referenced</span>
              )}
              <span className="shrink-0 text-xs text-muted-foreground">{formatSize(attachment.size)}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Insert a reference to ${attachment.name}`}
                title="Insert a reference into the text"
                disabled={readOnly}
                onClick={() => insertText(id, attachment.reference)}
              >
                <TextCursorInput aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Show ${attachment.name} in the file manager`}
                title="Show in the file manager"
                onClick={() => void revealAttachment(id, attachment.name)}
              >
                <FolderOpen aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${attachment.name}`}
                title="Delete the file"
                disabled={readOnly}
                onClick={() => void remove(attachment)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
