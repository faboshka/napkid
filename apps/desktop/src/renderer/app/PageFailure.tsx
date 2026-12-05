import {
  type IpcResult,
  PAGE_FAILURE_MAX_LINE_LENGTH,
  PAGE_FAILURE_MAX_LINES,
  type PageFailureReport,
} from "@napkid/contracts"
import { Component, type ErrorInfo, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

interface Props {
  readonly children: ReactNode
  /** Loads the page anew. What the page showed is asked of the main process again. */
  readonly reload: () => void
  /** Closes the workspace that is open, if one is. */
  readonly closeWorkspace: () => Promise<unknown>
  /** Has where it failed written to the log. */
  readonly report: (failure: PageFailureReport) => Promise<IpcResult<null>>
}

interface State {
  /** What was thrown while the page was drawn; null while nothing was. */
  readonly failure: { readonly text: string } | null
  /** Whether the main process said that the log has it. */
  readonly logged: boolean
}

function textOf(thrown: unknown): string {
  return thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown)
}

const ERROR_NAME = /^[A-Za-z_$][A-Za-z0-9_$.]{0,79}$/

/** The lines of a stack that say where: `at`, then a place. Whatever else the text holds is left out. */
function placesOf(stack: string): string[] {
  return stack
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^at \S/.test(line))
    .slice(0, PAGE_FAILURE_MAX_LINES)
    .map((line) => line.slice(0, PAGE_FAILURE_MAX_LINE_LENGTH))
}

/**
 * The stack of an error without its message. The engine starts a stack with the name and the message,
 * and a message can have lines of its own, so the start is cut off as it is, up to the end of the
 * message. A stack that does not start that way is used whole; only its lines that say where are kept.
 */
function stackWithoutMessage(error: Error): string {
  const stack = error.stack ?? ""
  const at = error.message === "" ? -1 : stack.indexOf(error.message)
  return at !== -1 && !stack.slice(0, at).includes("\n") ? stack.slice(at + error.message.length) : stack
}

/**
 * What is written to the log of a failure (spec 12.15): the kind of error, where it was thrown, and the
 * components around it. Never its message, which can quote what it failed on, and that may be the text
 * of an issue: the log holds no issue content (spec 12.13).
 */
export function pageFailureReport(thrown: unknown, componentStack: string | null | undefined): PageFailureReport {
  const error = thrown instanceof Error ? thrown : null
  return {
    name: error !== null && ERROR_NAME.test(error.name) ? error.name : "Error",
    stack: error === null ? [] : placesOf(stackWithoutMessage(error)),
    components: placesOf(componentStack ?? ""),
  }
}

/**
 * Stands around the whole page (spec 12.15, INV-13). When anything inside fails while it is drawn,
 * React takes everything down that it drew, and without this the window would be blank, with no
 * word of what happened and no way on but closing it. This says so, shows what failed, and offers
 * the two ways on. It uses nothing of the app that could itself be what failed: no store and no
 * call of its own. Where it failed is handed to `report` for the log, and whatever becomes of that
 * leaves this screen as it is.
 *
 * A component with a class, because React gives only those a way to catch what their children throw.
 */
export class PageFailureBoundary extends Component<Props, State> {
  override state: State = { failure: null, logged: false }
  private reported = false

  static getDerivedStateFromError(thrown: unknown): Partial<State> {
    return { failure: { text: textOf(thrown) } }
  }

  override componentDidCatch(thrown: unknown, info: ErrorInfo): void {
    // One draw can fail in several places at once, and React tells of each. The first is reported:
    // it is the one the rest tend to follow from, and one failed draw is one entry in the log.
    if (this.reported) {
      return
    }
    this.reported = true
    // Inside a promise, so that a report that throws is a report that failed and nothing more.
    Promise.resolve()
      .then(() => this.props.report(pageFailureReport(thrown, info.componentStack)))
      .then(
        (result) => {
          if (result.ok) {
            this.setState({ logged: true })
          }
        },
        () => undefined,
      )
  }

  override render(): ReactNode {
    const { failure, logged } = this.state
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
          {logged && (
            <p className="mt-2 text-muted-foreground">
              Where in the app it failed is written to the log. Open Log Folder in the Help menu shows the file.
            </p>
          )}
        </details>
      </main>
    )
  }
}
