import { useEffect, useState } from "react"
import { useApi, useIssues, usePrompts } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { type IssueEntry, isDirty } from "@/stores/issue-store"
import { MarkdownEditor } from "./MarkdownEditor"
import { MarkdownPreview } from "./MarkdownPreview"

type Mode = "preview" | "write"

/**
 * The description of an issue (spec 12.5): rendered in Preview, edited in Write. The unsaved text lives
 * in the issue store, so the panel and the tab of one issue show the same draft (spec 12.4).
 */
export function Description({ id, entry }: { id: number; entry: IssueEntry }) {
  const api = useApi()
  const startEditing = useIssues((state) => state.startEditing)
  const setDraftText = useIssues((state) => state.setDraftText)
  const saveDescription = useIssues((state) => state.saveDescription)
  const discardDraft = useIssues((state) => state.discardDraft)
  const reloadCurrentText = useIssues((state) => state.reloadCurrentText)
  const keepMyVersion = useIssues((state) => state.keepMyVersion)
  const dismissSetAside = useIssues((state) => state.dismissSetAside)
  const fail = useIssues((state) => state.fail)
  const ask = usePrompts((state) => state.ask)
  const { detail, draft, saving, setAside } = entry
  const editing = draft !== null
  // A draft that exists when the view opens is shown as it was left: in the editor.
  const [mode, setMode] = useState<Mode>(editing ? "write" : "preview")
  const [comparing, setComparing] = useState(false)
  const readOnly = entry.unavailable !== null
  const dirty = isDirty(entry)
  const conflict = draft?.conflict ?? null

  useEffect(() => {
    // Saved or cancelled, here or in the other view of this issue: back to the rendered text.
    if (!editing) {
      setMode("preview")
      setComparing(false)
    }
  }, [editing])

  if (detail === null) {
    return null
  }

  function show(next: Mode) {
    if (next === "write" && !editing) {
      startEditing(id)
    }
    setMode(next)
  }

  async function cancel() {
    if (dirty) {
      const choice = await ask({
        title: "Discard changes",
        message: `The changes to the description of issue #${id} are not saved. Discard them?`,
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
    await discardDraft(id)
  }

  async function openLink(url: string) {
    const result = await api.app.openExternalLink({ url }).catch(() => null)
    if (result === null || !result.ok) {
      fail(id, result?.error.message ?? "The link could not be opened.")
    }
  }

  const text = draft?.text ?? detail.description.text
  const editor = draft !== null && (
    <MarkdownEditor
      label={comparing ? "Your version of the description" : "Description"}
      value={draft.text}
      onChange={(next) => setDraftText(id, next)}
      onSave={() => void saveDescription(id)}
      autoFocus
    />
  )

  return (
    <section aria-labelledby={`description-title-${id}`} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`description-title-${id}`} className="text-sm font-semibold">
          Description
        </h3>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          aria-label="Description mode"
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
      </div>

      {conflict !== null && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive p-3 text-sm">
          <p>
            The description was changed outside napkid while you were editing it. Both versions are kept, and nothing is
            saved until you choose what to do.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => reloadCurrentText(id)}>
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
            <Button variant="outline" size="sm" onClick={() => dismissSetAside(id)}>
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
                aria-label="Current version of the description"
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
        <p className="text-sm text-muted-foreground">No description.</p>
      ) : (
        <MarkdownPreview text={text} onOpenLink={(url) => void openLink(url)} />
      )}

      {editing && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span aria-live="polite" className="mr-auto text-xs text-muted-foreground">
            {saving ? "Saving..." : dirty ? "Unsaved changes" : ""}
          </span>
          <Button variant="outline" size="sm" onClick={() => void cancel()}>
            Cancel
          </Button>
          {conflict !== null && comparing ? (
            <Button
              size="sm"
              disabled={saving || readOnly}
              onClick={() => {
                // The user has both versions in front of them and chooses their own (INV-1).
                keepMyVersion(id)
                void saveDescription(id)
              }}
            >
              Save my version
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={saving || readOnly || conflict !== null}
              onClick={() => void saveDescription(id)}
            >
              Save
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
