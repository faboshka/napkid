import type { EmergencyDraft } from "@napkid/contracts"
import { useState } from "react"
import { useIssues, useNavigation, usePrompts, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"

/** Tells the drafts of one issue apart: one per region. */
function keyOf(draft: EmergencyDraft): string {
  return `${draft.issueId}:${draft.type === "description" ? "description" : `update:${draft.updateId ?? ""}`}`
}

/** What the text was: the description of an issue, an update of it, or an update that was being written. */
function regionName(draft: EmergencyDraft): string {
  return draft.type === "description" ? "description" : draft.updateId === null ? "new update" : "update"
}

/**
 * Unsaved text that a crash left behind (spec 10.7), offered once per issue with Recover and Discard.
 * It stays on screen until each draft is dealt with (INV-13). Recovering puts the text into the editor;
 * the issue file changes only when the user saves.
 */
export function RecoveredDrafts() {
  const drafts = useIssues((state) => state.recoverable)
  const discardRecoverable = useIssues((state) => state.discardRecoverable)
  const issues = useWorkspace((state) => state.issues)
  const navigation = useNavigation()
  const ask = usePrompts((state) => state.ask)
  const [shown, setShown] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  if (drafts.length === 0) {
    return null
  }

  async function onRecover(draft: EmergencyDraft) {
    setFailure(null)
    if (!(await navigation.recover(draft))) {
      // The text is still worth having when it cannot be put back: it can be read and copied here.
      setShown(keyOf(draft))
      setFailure(
        draft.type === "description"
          ? `Issue #${draft.issueId} cannot be edited right now, so the text cannot be put back into it.`
          : `The ${regionName(draft)} of issue #${draft.issueId} cannot be edited right now, so the text cannot be put back into it.`,
      )
    }
  }

  async function onDiscard(draft: EmergencyDraft) {
    const choice = await ask({
      title: "Discard recovered text",
      message: `The unsaved ${regionName(draft)} of issue #${draft.issueId} will be deleted. This cannot be undone.`,
      actions: [
        { id: "keep", label: "Keep it", variant: "outline" },
        { id: "discard", label: "Discard", variant: "destructive" },
      ],
      cancel: "keep",
    })
    if (choice !== "discard") {
      return
    }
    const result = await discardRecoverable(draft)
    setFailure(result.ok ? null : result.error.message)
  }

  return (
    <section aria-label="Recovered drafts" className="flex flex-col gap-2 border-b px-4 py-2 text-sm">
      <p className="font-medium">
        napkid was closed while {drafts.length === 1 ? "a text" : "texts"} had unsaved changes. The text was kept.
      </p>
      {failure !== null && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {drafts.map((draft) => {
          const title = issues.find((issue) => issue.id === draft.issueId)?.title
          return (
            <li key={keyOf(draft)} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  #{draft.issueId} {title ?? "(this issue is not on the board any more)"}
                  {draft.type === "description" ? "" : ` - ${regionName(draft)}`}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-expanded={shown === keyOf(draft)}
                  onClick={() => setShown(shown === keyOf(draft) ? null : keyOf(draft))}
                >
                  {shown === keyOf(draft) ? "Hide text" : "Show text"}
                </Button>
                <Button variant="outline" size="sm" onClick={() => void onDiscard(draft)}>
                  Discard
                </Button>
                <Button size="sm" onClick={() => void onRecover(draft)}>
                  Recover
                </Button>
              </div>
              {shown === keyOf(draft) && (
                <textarea
                  readOnly
                  dir="auto"
                  aria-label={`Recovered text of issue ${draft.issueId}`}
                  value={draft.text}
                  className="min-h-24 rounded-md border border-input bg-muted p-2 font-mono text-xs"
                />
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
