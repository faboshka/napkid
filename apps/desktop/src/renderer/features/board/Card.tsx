import type { DraggableAttributes, DraggableSyntheticListeners } from "@dnd-kit/core"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import type { IssueSummary, WorkspaceConfig } from "@napkid/contracts"
import { CalendarDays, Maximize2, TriangleAlert } from "lucide-react"
import { type KeyboardEvent, type MouseEvent, memo, useState } from "react"
import { useNavigation } from "@/app/stores"
import { Menu } from "@/components/ui/menu"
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

/**
 * A card on the board (spec 12.3). A click opens the issue in the side panel; the middle button,
 * Ctrl/Cmd+click, the expand button, and the context menu open its tab. The context menu also
 * archives the issue and moves it to the trash. It can be dragged with the pointer or the keyboard
 * unless dragging is switched off.
 */
export function Card({ issue, config, draggable }: CardProps & { readonly draggable: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: issue.id,
    disabled: !draggable,
    // A card that makes room for the dragged one is at its new place at once. The drag library would
    // slide it there, and every card that slides costs frames on a board of several hundred
    // (docs/_internal/notes/2026-12-03-smoother-dragging-on-a-large-board.md).
    transition: null,
  })
  // The drag library draws every card again whenever what the dragged card is over changes. What it
  // hands out stays the same for a card that this does not concern, so the card itself is kept. The
  // position is handed on as text, which compares by value.
  return (
    <CardItem
      issue={issue}
      config={config}
      draggable={draggable}
      attributes={attributes}
      listeners={listeners}
      setNodeRef={setNodeRef}
      transform={CSS.Translate.toString(transform)}
      transition={transition}
      isDragging={isDragging}
    />
  )
}

interface CardItemProps extends CardProps {
  readonly draggable: boolean
  readonly attributes: DraggableAttributes
  readonly listeners: DraggableSyntheticListeners
  readonly setNodeRef: (element: HTMLElement | null) => void
  readonly transform: string | undefined
  readonly transition: string | undefined
  readonly isDragging: boolean
}

/** The card as the page holds it. Drawn again only when something it is handed changed. */
const CardItem = memo(function CardItem({
  issue,
  config,
  draggable,
  attributes,
  listeners,
  setNodeRef,
  transform,
  transition,
  isDragging,
}: CardItemProps) {
  const navigation = useNavigation()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  function onClick(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey) {
      navigation.openInTab(issue.id)
    } else {
      navigation.openInPanel(issue.id)
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    // A key pressed on something inside the card, its button or its menu, is not a key for the card:
    // Enter or Space there would pick the card up. The key is left alone and not stopped, so that
    // the shortcuts of the window (spec 12.10) see it wherever the focus is.
    if (event.target !== event.currentTarget) {
      return
    }
    // Space picks a card up and puts it down; Enter opens it, unless it ends a keyboard drag.
    if (event.key === "Enter" && !isDragging) {
      event.preventDefault()
      navigation.openInPanel(issue.id)
      return
    }
    listeners?.onKeyDown?.(event)
  }

  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`Issue ${issue.id}: ${issue.title}`}
      className={cn(
        CARD,
        "group relative list-none outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        draggable ? "cursor-grab touch-none" : "cursor-pointer",
        isDragging && "opacity-40",
      )}
      style={{ transform, transition }}
      onClick={onClick}
      onKeyDown={onKeyDown}
      // The middle button would start scrolling on Windows and paste on Linux.
      onMouseDown={(event) => {
        if (event.button === 1) {
          event.preventDefault()
        }
      }}
      onAuxClick={(event) => {
        if (event.button === 1) {
          navigation.openInTab(issue.id)
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenu({ x: event.clientX, y: event.clientY })
      }}
    >
      <CardContent issue={issue} config={config} />
      <button
        type="button"
        aria-label={`Open issue ${issue.id} in a tab`}
        className="absolute right-1 bottom-1 rounded-sm bg-card p-1 text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:bg-accent hover:text-accent-foreground focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onClick={(event) => {
          event.stopPropagation()
          navigation.openInTab(issue.id)
        }}
        // A press on the button is a press on the button, not the start of a drag of the card.
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Maximize2 aria-hidden="true" className="size-3.5" />
      </button>
      {menu !== null && (
        <Menu
          label={`Issue ${issue.id}`}
          position={menu}
          onClose={() => setMenu(null)}
          items={[
            { id: "panel", label: "Open in side panel", onSelect: () => navigation.openInPanel(issue.id) },
            { id: "tab", label: "Open in tab", onSelect: () => navigation.openInTab(issue.id) },
            // The same two as in the menu of the issue view, with the same question about unsaved
            // text. A refusal is shown in the view of the issue, which is opened for it.
            { id: "archive", label: "Archive", onSelect: () => void navigation.sendAway(issue.id, "archive") },
            { id: "trash", label: "Move to trash", onSelect: () => void navigation.sendAway(issue.id, "trash") },
          ]}
        />
      )}
    </li>
  )
})

/** The copy of a card that follows the pointer while it is dragged. */
export function CardPreview(props: CardProps) {
  return (
    <div className={cn(CARD, "cursor-grabbing shadow-lg")}>
      <CardContent {...props} />
    </div>
  )
}
