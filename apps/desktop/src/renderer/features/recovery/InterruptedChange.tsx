import { type InterruptedChange, SET_ASIDE_PATH } from "@napkid/contracts"
import { Button } from "@/components/ui/button"
import { Dialog, DialogActions } from "@/components/ui/dialog"

/** What can be said to someone who has to decide: why it stopped, and whether trying again can help. */
function advice(change: InterruptedChange): string {
  if (change.reason === "blocked") {
    return "Try again once the file is free."
  }
  if (change.reason === "unreadable-journal") {
    return "Trying again will not help while the record cannot be read."
  }
  return "Trying again helps only when the file is again what the change expects."
}

/** The way on that was asked for and is not answered yet. */
export type Settling = "retry" | "set-aside"

/**
 * What the screen says about a try: that one is under way, or that one came back with nothing
 * changed. Without it, Try again that changes nothing looks like a button that does nothing.
 */
function progress(settling: Settling | null, triedAgain: boolean): string {
  if (settling === "retry") {
    return "Trying again..."
  }
  if (settling === "set-aside") {
    return "Setting the change aside..."
  }
  return triedAgain ? "Tried again just now. The change still cannot be completed." : ""
}

interface Props {
  readonly change: InterruptedChange
  /** Which way on is under way; null when none is. Nothing else can be asked for meanwhile. */
  readonly settling: Settling | null
  /** The last try came back with this same change. */
  readonly triedAgain: boolean
  readonly onRetry: () => void
  readonly onSetAside: () => void
  readonly onCancel: () => void
}

/**
 * The recovery screen (spec 10.5). A workspace with a change that was interrupted and cannot be
 * finished does not open: this says what the change was, what stands in its way, which files it
 * touches, and where what it was going to write is kept, and offers the two ways on.
 */
export function InterruptedChangeDialog({ change, settling, triedAgain, onRetry, onSetAside, onCancel }: Props) {
  const busy = settling !== null
  return (
    <Dialog
      title="An interrupted change could not be completed"
      onClose={onCancel}
      className="w-[min(40rem,calc(100vw-2rem))]"
    >
      <p className="text-sm">
        The workspace stays closed until this is settled. A change that is only partly applied is never shown as if it
        were complete.
      </p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="font-medium">What was being done</dt>
        <dd dir="auto">
          {change.operation === "unknown" ? "Not known: the record of the change cannot be read." : change.operation}
        </dd>
        <dt className="font-medium">What stopped it</dt>
        <dd>
          <code>{change.path}</code>
          <span className="block">{change.message}</span>
        </dd>
        {change.paths.length > 0 && (
          <>
            <dt className="font-medium">Files of this change</dt>
            <dd>
              <ul aria-label="Files of this change" className="max-h-40 overflow-auto">
                {change.paths.map((path) => (
                  <li key={path}>
                    <code>{path}</code>
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        <dt className="font-medium">What it was going to write</dt>
        <dd>
          Kept in <code>{change.preservedIn}</code>. Nothing of it is deleted.
        </dd>
      </dl>
      <p className="mt-4 text-sm text-muted-foreground">
        {advice(change)} Or keep the files as they are now: what the change was going to write is then set aside in{" "}
        <code>
          {SET_ASIDE_PATH}/{change.id}
        </code>
        , for you to use by hand.
      </p>
      <p role="status" className="mt-4 min-h-5 text-sm font-medium">
        {progress(settling, triedAgain)}
      </p>
      <DialogActions>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="outline" onClick={onSetAside} disabled={busy}>
          Keep the files, set the change aside
        </Button>
        <Button onClick={onRetry} disabled={busy}>
          Try again
        </Button>
      </DialogActions>
    </Dialog>
  )
}
