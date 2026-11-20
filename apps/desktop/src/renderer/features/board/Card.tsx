import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import type { IssueSummary, WorkspaceConfig } from "@napkid/contracts"
import { CalendarDays, TriangleAlert } from "lucide-react"
import { memo } from "react"
import { cn } from "@/lib/utils"
import { isOverdue, localToday, showsOnCard } from "./model"

export interface CardProps {
  readonly issue: IssueSummary
  readonly config: WorkspaceConfig
}

/** What a card shows (spec 12.3). Nothing on it can be edited. */
export const CardContent = memo(function CardContent({ issue, config }: CardProps) {
  const priority = config.priorities.options.find((option) => option.id === issue.priority)
  const overdue = isOverdue(issue, config, localToday())
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs text-muted-foreground">#{issue.id}</span>
        {issue.warnings.length > 0 && (
          <span
            className="inline-flex items-center gap-1 text-xs font-medium text-destructive"
            title={issue.warnings.map((warning) => warning.message).join("\n")}
          >
            <TriangleAlert aria-hidden="true" className="size-3.5" />
            Warning
          </span>
        )}
      </div>
      <p dir="auto" className="mt-1 text-sm font-medium break-words">
        {issue.title}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground empty:hidden">
        {showsOnCard(config, "priority") && issue.priority !== null && (
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="size-2 rounded-full bg-muted-foreground"
              style={priority === undefined ? undefined : { backgroundColor: priority.color }}
            />
            {priority?.name ?? issue.priority}
          </span>
        )}
        {showsOnCard(config, "due_date") && issue.dueDate !== null && (
          <span className={cn("inline-flex items-center gap-1", overdue && "font-medium text-destructive")}>
            <CalendarDays aria-hidden="true" className="size-3.5" />
            {issue.dueDate}
            {overdue && " (overdue)"}
          </span>
        )}
        {showsOnCard(config, "tags") &&
          issue.tags.map((tag) => (
            <span key={tag} dir="auto" className="rounded-sm border px-1.5">
              {tag}
            </span>
          ))}
      </div>
    </>
  )
})

const CARD = "rounded-md border bg-card p-3 text-card-foreground shadow-xs"

/** A card on the board. It can be dragged with the pointer or the keyboard unless dragging is switched off. */
export function Card({ issue, config, draggable }: CardProps & { readonly draggable: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: issue.id,
    disabled: !draggable,
  })
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`Issue ${issue.id}: ${issue.title}`}
      className={cn(
        CARD,
        "list-none outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        draggable ? "cursor-grab touch-none" : "cursor-default",
        isDragging && "opacity-40",
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <CardContent issue={issue} config={config} />
    </li>
  )
}

/** The copy of a card that follows the pointer while it is dragged. */
export function CardPreview(props: CardProps) {
  return (
    <div className={cn(CARD, "cursor-grabbing shadow-lg")}>
      <CardContent {...props} />
    </div>
  )
}
