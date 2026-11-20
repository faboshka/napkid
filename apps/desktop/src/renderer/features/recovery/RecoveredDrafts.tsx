import type { EmergencyDraft } from "@napkid/contracts"
import { useState } from "react"
import { useIssues, useNavigation, usePrompts, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"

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
  const [shown, setShown] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  if (drafts.length === 0) {
    return null
  }

  async function onRecover(draft: EmergencyDraft) {
    setFailure(null)
    if (!(await navigation.recover(draft))) {
      // The text is still worth having when its issue cannot be edited: it can be read and copied here.
      setShown(draft.issueId)
      setFailure(`Issue #${draft.issueId} cannot be edited right now, so the text cannot be put back into it.`)
    }
  }

  async function onDiscard(draft: EmergencyDraft) {
    const choice = await ask({
      title: "Discard recovered text",
      message: `The unsaved description of issue #${draft.issueId} will be deleted. This cannot be undone.`,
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
        napkid was closed while {drafts.length === 1 ? "a description" : "descriptions"} had unsaved changes. The text
        was kept.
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
            <li key={draft.issueId} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span dir="auto" className="min-w-0 flex-1 truncate">
                  #{draft.issueId} {title ?? "(this issue is not on the board any more)"}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-expanded={shown === draft.issueId}
                  onClick={() => setShown(shown === draft.issueId ? null : draft.issueId)}
                >
                  {shown === draft.issueId ? "Hide text" : "Show text"}
                </Button>
                <Button variant="outline" size="sm" onClick={() => void onDiscard(draft)}>
                  Discard
                </Button>
                <Button size="sm" onClick={() => void onRecover(draft)}>
                  Recover
                </Button>
              </div>
              {shown === draft.issueId && (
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
