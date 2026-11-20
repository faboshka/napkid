import { usePrompts } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Dialog, DialogActions } from "@/components/ui/dialog"

/** Shows the question that is waiting for an answer (spec 12.9). Rendered once, over whatever is open. */
export function PromptHost() {
  const current = usePrompts((state) => state.current)
  const answer = usePrompts((state) => state.answer)
  if (current === null) {
    return null
  }
  return (
    <Dialog title={current.title} onClose={() => answer(current.cancel)}>
      <p className="text-sm">{current.message}</p>
      <DialogActions>
        {current.actions.map((action) => (
          <Button
            key={action.id}
            variant={action.variant ?? "default"}
            // The answer that changes nothing has the focus, so a stray Enter does no harm.
            autoFocus={action.id === current.cancel}
            onClick={() => answer(action.id)}
          >
            {action.label}
          </Button>
        ))}
      </DialogActions>
    </Dialog>
  )
}
