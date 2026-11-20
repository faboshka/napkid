import { type ReactNode, useEffect, useState } from "react"
import { useIssues, usePrompts } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { draftOf, type IssueEntry, type Region, updateKey } from "@/stores/issue-store"
import { MarkdownEditor } from "./MarkdownEditor"
import { MarkdownPreview, type PreviewAttachments } from "./MarkdownPreview"

type Mode = "preview" | "write"

export interface MarkdownRegionProps {
  readonly id: number
  readonly region: Region
  readonly entry: IssueEntry
  /** The text of the region as it is saved. */
  readonly saved: string
  /** What the region is called: the name of its editor, and part of its messages. */
  readonly label: string
  /** What stands at the left of the first row: a heading, or the time of an update. */
  readonly title: ReactNode
  /**
   * `always`: the Preview and Write switch is there at all times, and Write starts editing (the
   * description). `editing`: the region shows its text and `actions` until it is being edited (an update).
   */
  readonly switcher: "always" | "editing"
  /** What stands at the right of the first row while the region is not being edited. */
  readonly actions?: ReactNode
  readonly saveLabel?: string
  readonly emptyText?: string
  readonly attachments: PreviewAttachments
  readonly onOpenLink: (url: string) => void
  readonly onOpenAttachment: (name: string) => void
}

/**
 * A text of an issue that is rendered in Preview and edited in Write (spec 12.5): the description, an
 * update, or the update that is being written. The unsaved text lives in the issue store, so the panel
 * and the tab of one issue show the same draft (spec 12.4).
 */
export function MarkdownRegion(props: MarkdownRegionProps) {
  const { id, region, entry, saved, label } = props
  const startEditing = useIssues((state) => state.startEditing)
  const setDraftText = useIssues((state) => state.setDraftText)
  const saveRegion = useIssues((state) => state.saveRegion)
  const discardDraft = useIssues((state) => state.discardDraft)
  const reloadCurrentText = useIssues((state) => state.reloadCurrentText)
  const keepMyVersion = useIssues((state) => state.keepMyVersion)
  const dismissSetAside = useIssues((state) => state.dismissSetAside)
  const noteCursor = useIssues((state) => state.noteCursor)
  const ask = usePrompts((state) => state.ask)
  const draft = draftOf(entry, region)
  const setAside = region === "description" ? entry.setAside : (entry.updateSetAside[updateKey(region.update)] ?? null)
  const editing = draft !== null
  // A draft that exists when the view opens is shown as it was left: in the editor.
  const [mode, setMode] = useState<Mode>(editing ? "write" : "preview")
  const [comparing, setComparing] = useState(false)
  const readOnly = entry.unavailable !== null
  const dirty = draft !== null && draft.text !== draft.baseText
  const conflict = draft?.conflict ?? null
  const lower = label.toLowerCase()

  useEffect(() => {
    // Editing began or ended, here or in the other view of this issue.
    setMode(editing ? "write" : "preview")
    if (!editing) {
      setComparing(false)
    }
  }, [editing])

  function show(next: Mode) {
    if (next === "write" && !editing) {
      startEditing(id, region)
    }
    setMode(next)
  }

  async function cancel() {
    if (dirty) {
      const choice = await ask({
        title: "Discard changes",
        message:
          region === "description"
            ? `The changes to the description of issue #${id} are not saved. Discard them?`
            : `The text of this update of issue #${id} is not saved. Discard it?`,
        actions: [
          { id: "keep", label: "Keep editing", variant: "outline" },
          { id: "discard", label: "Discard", variant: "destructive" },
        ],
        cancel: "keep",
      })
      if (choice !== "discard") {
        return
      }
    }
    await discardDraft(id, region)
  }

  const text = draft?.text ?? saved
  const editor = draft !== null && (
    <MarkdownEditor
      label={comparing ? `Your version of the ${lower}` : label}
      value={draft.text}
      onChange={(next) => setDraftText(id, next, region)}
      onSave={() => void saveRegion(id, region)}
      onCursor={(position) => noteCursor(id, region, position)}
      autoFocus
    />
  )

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {props.title}
        {props.switcher === "always" || editing ? (
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            aria-label={`${label} mode`}
            value={mode}
            onValueChange={(next) => {
              if (next === "preview" || next === "write") {
                show(next)
              }
            }}
          >
            <ToggleGroupItem value="preview">Preview</ToggleGroupItem>
            <ToggleGroupItem value="write" disabled={readOnly && !editing}>
              Write
            </ToggleGroupItem>
          </ToggleGroup>
        ) : (
          props.actions
        )}
      </div>

      {conflict !== null && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive p-3 text-sm">
          <p>
            The {lower} was changed outside napkid while you were editing it. Both versions are kept, and nothing is
            saved until you choose what to do.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => reloadCurrentText(id, region)}>
              Reload current text
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setComparing(!comparing)
                setMode("write")
              }}
            >
              {comparing ? "Hide comparison" : "Compare versions"}
            </Button>
          </div>
        </div>
      )}

      {setAside !== null && (
        <div className="flex flex-col gap-2 rounded-md border p-3 text-sm">
          <p className="font-medium">Your earlier text</p>
          <p className="text-muted-foreground">
            It was replaced by the current text and is not saved anywhere. Copy what you still need.
          </p>
          <textarea
            readOnly
            dir="auto"
            aria-label="Your earlier text"
            value={setAside}
            className="min-h-24 rounded-md border border-input bg-muted p-2 font-mono text-xs"
          />
          <div>
            <Button variant="outline" size="sm" onClick={() => dismissSetAside(id, region)}>
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {mode === "write" && editor !== false ? (
        comparing && conflict !== null ? (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-medium text-muted-foreground">Current version, as saved by another program</p>
              <textarea
                readOnly
                dir="auto"
                aria-label={`Current version of the ${lower}`}
                value={conflict.text}
                className="min-h-40 flex-1 rounded-md border border-input bg-muted p-3 font-mono text-xs"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-medium text-muted-foreground">Your version</p>
              {editor}
            </div>
          </div>
        ) : (
          editor
        )
      ) : text === "" ? (
        props.emptyText !== undefined && <p className="text-sm text-muted-foreground">{props.emptyText}</p>
      ) : (
        <MarkdownPreview
          text={text}
          attachments={props.attachments}
          onOpenLink={props.onOpenLink}
          onOpenAttachment={props.onOpenAttachment}
        />
      )}

      {editing && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span aria-live="polite" className="mr-auto text-xs text-muted-foreground">
            {entry.saving ? "Saving..." : dirty ? "Unsaved changes" : ""}
          </span>
          <Button variant="outline" size="sm" onClick={() => void cancel()}>
            Cancel
          </Button>
          {conflict !== null && comparing ? (
            <Button
              size="sm"
              disabled={entry.saving || readOnly}
              onClick={() => {
                // The user has both versions in front of them and chooses their own (INV-1).
                keepMyVersion(id, region)
                void saveRegion(id, region)
              }}
            >
              Save my version
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={entry.saving || readOnly || conflict !== null}
              onClick={() => void saveRegion(id, region)}
            >
              {props.saveLabel ?? "Save"}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
