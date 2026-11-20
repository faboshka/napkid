import type { KeyboardEvent, PointerEvent } from "react"
import { useUi } from "@/app/stores"
import { PANEL_MIN_WIDTH } from "@/stores/ui-store"
import { IssueView } from "./IssueView"

const KEY_STEP = 32
/** The board keeps at least this share of the window. */
const MAX_SHARE = 0.7

/** The side panel (spec 12.4): one issue at the right of the board, as wide as the user makes it. */
export function SidePanel() {
  const id = useUi((state) => state.panelIssue)
  const width = useUi((state) => state.panelWidth)
  const setPanelWidth = useUi((state) => state.setPanelWidth)
  if (id === null) {
    return null
  }
  const resize = (next: number) => setPanelWidth(Math.min(next, window.innerWidth * MAX_SHARE))

  function onPointerMove(event: PointerEvent<HTMLHRElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      resize(window.innerWidth - event.clientX)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLHRElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault()
      resize(width + (event.key === "ArrowLeft" ? KEY_STEP : -KEY_STEP))
    }
  }

  return (
    <aside
      aria-label="Issue panel"
      className="relative flex max-w-[70%] shrink-0 border-l bg-background"
      style={{ width }}
    >
      <hr
        aria-orientation="vertical"
        aria-label="Width of the side panel"
        aria-valuenow={width}
        aria-valuemin={PANEL_MIN_WIDTH}
        tabIndex={0}
        className="absolute inset-y-0 left-0 z-10 h-full w-1.5 cursor-col-resize border-0 bg-transparent outline-none hover:bg-ring/40 focus-visible:bg-ring/60"
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
      />
      <div className="min-w-0 flex-1 overflow-y-auto">
        <IssueView key={id} id={id} variant="panel" />
      </div>
    </aside>
  )
}
