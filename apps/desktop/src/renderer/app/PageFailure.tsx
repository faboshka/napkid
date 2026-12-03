import { Component, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

interface Props {
  readonly children: ReactNode
  /** Loads the page anew. What the page showed is asked of the main process again. */
  readonly reload: () => void
  /** Closes the workspace that is open, if one is. */
  readonly closeWorkspace: () => Promise<unknown>
}

interface State {
  /** What was thrown while the page was drawn; null while nothing was. */
  readonly failure: { readonly text: string } | null
}

function textOf(thrown: unknown): string {
  return thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown)
}

/**
 * Stands around the whole page (spec 12.15, INV-13). When anything inside fails while it is drawn,
 * React takes everything down that it drew, and without this the window would be blank, with no
 * word of what happened and no way on but closing it. This says so, shows what failed, and offers
 * the two ways on. It uses nothing of the app that could itself be what failed: no store and no
 * call of its own.
 *
 * A component with a class, because React gives only those a way to catch what their children throw.
 */
export class PageFailureBoundary extends Component<Props, State> {
  override state: State = { failure: null }

  static getDerivedStateFromError(thrown: unknown): State {
    return { failure: { text: textOf(thrown) } }
  }

  override render(): ReactNode {
    const { failure } = this.state
    if (failure === null) {
      return this.props.children
    }
    const { reload, closeWorkspace } = this.props
    return (
      <main role="alert" className="mx-auto flex h-full max-w-xl flex-col justify-center gap-4 p-8">
        <h1 className="text-xl font-semibold">napkid could not show this window</h1>
        <p className="text-sm">
          Something failed inside the app while it was drawing this window. The files of your workspace are not
          affected: drawing the window writes nothing.
        </p>
        <p className="text-sm text-muted-foreground">
          Loading the window again shows the workspace as it is on disk. Text that was typed and not saved is offered
          again where napkid had kept a draft of it. If the window fails again at once, close the workspace: it can be
          opened again from the list of recent workspaces.
        </p>
        <div className="flex gap-2">
          <Button autoFocus onClick={reload}>
            Load the window again
          </Button>
          {/* Whether the closing worked or not, the window is loaded again: it then shows which it was. */}
          <Button variant="outline" onClick={() => void closeWorkspace().then(reload, reload)}>
            Close the workspace
          </Button>
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">What failed</summary>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border p-3 text-xs">
            {failure.text}
          </pre>
        </details>
      </main>
    )
  }
}
