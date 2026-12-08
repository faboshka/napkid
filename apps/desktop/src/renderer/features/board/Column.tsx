import { useDroppable } from "@dnd-kit/core"
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable"
import type { IssueSummary, StatusOption, WorkspaceConfig } from "@napkid/contracts"
import { ChevronDown, ChevronRight, Plus } from "lucide-react"
import { memo, useMemo } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Card } from "./Card"

export function columnId(status: string): string {
  return `column:${status}`
}

export interface ColumnProps {
  readonly status: StatusOption
  readonly issues: readonly IssueSummary[]
  readonly config: WorkspaceConfig
  readonly collapsed: boolean
  readonly draggable: boolean
  /** Both are called with the ID of the status, so that one function serves every column. */
  readonly onToggle: (status: string) => void
  readonly onAdd: (status: string) => void
}

/**
 * One status of the board (spec 12.2): its name and color, the number of visible issues, and the cards.
 * Drawn again only when something it is handed changed, or what the dragged card is over
 * (docs/_internal/notes/2026-12-03-smoother-dragging-on-a-large-board.md).
 */
export const Column = memo(function Column({
  status,
  issues,
  config,
  collapsed,
  draggable,
  onToggle,
  onAdd,
}: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: columnId(status.id) })
  // The same list for as long as the cards are the same: the drag library takes a new list for a
  // change of the column, and tells every card of it.
  const ids = useMemo(() => issues.map((issue) => issue.id), [issues])
  const headingId = `column-title-${status.id}`
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      className={cn(
        "flex max-h-full shrink-0 flex-col rounded-lg border bg-muted",
        collapsed ? "w-12" : "w-72",
        isOver && "border-ring",
      )}
    >
      <header className={cn("flex items-center gap-2 p-2", collapsed && "flex-col")}>
        <Button
          variant="ghost"
          size="icon"
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${status.name}`}
          onClick={() => onToggle(status.id)}
        >
          {collapsed ? <ChevronRight aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </Button>
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: status.color }} />
        <h2
          id={headingId}
          dir="auto"
          className={cn("min-w-0 flex-1 truncate text-sm font-semibold", collapsed && "[writing-mode:vertical-rl]")}
        >
          {status.name}
        </h2>
        <span className="text-xs text-muted-foreground" title={`${issues.length} issues`}>
          {issues.length}
        </span>
        {!collapsed && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Add issue to ${status.name}`}
            onClick={() => onAdd(status.id)}
          >
            <Plus aria-hidden="true" />
          </Button>
        )}
      </header>
      {!collapsed && (
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul aria-labelledby={headingId} className="flex min-h-16 flex-col gap-2 overflow-y-auto p-2 pt-0">
            {issues.map((issue) => (
              <Card key={issue.id} issue={issue} config={config} draggable={draggable} />
            ))}
            {issues.length === 0 && (
              <li className="list-none px-1 py-4 text-center text-xs text-muted-foreground">No issues</li>
            )}
          </ul>
        </SortableContext>
      )}
    </section>
  )
})
