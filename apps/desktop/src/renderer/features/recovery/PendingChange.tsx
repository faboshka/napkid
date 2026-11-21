import { CircleAlert } from "lucide-react"
import { useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"

/**
 * Says that a change is recorded and not finished, because a file it has to write cannot be got at,
 * and offers to try again (spec 10.4). It shows on every tab: until the change is through, nothing
 * else in the workspace can be changed, whatever the user is looking at.
 */
export function PendingChange() {
  const pending = useWorkspace((state) => state.workspace?.pending ?? null)
  const retrying = useWorkspace((state) => state.retrying)
  const failure = useWorkspace((state) => state.retryFailure)
  const retry = useWorkspace((state) => state.retryPending)
  if (pending === null) {
    return null
  }
  return (
    <section
      role="alert"
      aria-label="A change is waiting"
      className="flex flex-wrap items-center gap-3 border-b border-destructive px-3 py-2 text-sm"
    >
      <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p>
          <span className="font-medium">{pending.operation}</span> is recorded and not finished yet. {pending.message}.
          Nothing is lost, and nothing else can be changed until it is through. Put right what is in the way, for
          example by closing the program that has the file open, then try again.
        </p>
        {failure !== null && <p className="mt-1 text-destructive">{failure}</p>}
      </div>
      <Button size="sm" disabled={retrying} onClick={() => void retry()}>
        Try again
      </Button>
    </section>
  )
}
