import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable"
import { useEffect, useMemo, useRef, useState } from "react"
import { useUi, useWorkspace } from "@/app/stores"
import { CardPreview } from "./Card"
import { Column, columnId } from "./Column"
import {
  type BoardColumn,
  type BoardView,
  boardColumns,
  isArranged,
  keepUnchangedLists,
  MANUAL_ORDER,
  neighborsAt,
} from "./model"

type Order = Readonly<Record<string, readonly number[]>>

const UNFILTERED: BoardView = { quickFind: "", priorities: [], tags: [], sort: MANUAL_ORDER }

// Outside the component, so that the sensors are the same from one drawing of the board to the next:
// the drag library hands new sensors on to every card.
// A few pixels of travel before a press becomes a drag, so that a click stays a click.
const POINTER = { activationConstraint: { distance: 4 } }
// Space picks a card up. Enter is left out of the start keys: on a card it opens the issue.
const KEYBOARD = {
  coordinateGetter: sortableKeyboardCoordinates,
  keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
}

/** The board (spec 12.2): the columns in configured order, each with its cards. */
export function Board() {
  const config = useWorkspace((state) => state.workspace?.config)
  const issues = useWorkspace((state) => state.issues)
  const pendingOrder = useWorkspace((state) => state.pendingOrder)
  const moveIssue = useWorkspace((state) => state.moveIssue)
  const quickFind = useUi((state) => state.quickFind)
  const priorities = useUi((state) => state.priorities)
  const tags = useUi((state) => state.tags)
  const sort = useUi((state) => state.sort)
  const collapsed = useUi((state) => state.collapsed)
  const toggleCollapsed = useUi((state) => state.toggleCollapsed)
  const startNewIssue = useUi((state) => state.startNewIssue)
  const [dragging, setDragging] = useState<{ id: number; order: Order } | null>(null)
  // True from the moment the dragged card is put into another column until the board has been
  // drawn with it there.
  const enteredColumn = useRef(false)
  // What the columns were last drawn with.
  const drawn = useRef<readonly BoardColumn[]>([])
  const sensors = useSensors(useSensor(PointerSensor, POINTER), useSensor(KeyboardSensor, KEYBOARD))

  const view = useMemo<BoardView>(() => ({ quickFind, priorities, tags, sort }), [quickFind, priorities, tags, sort])
  const arranged = isArranged(view)
  const byId = useMemo(() => new Map(issues.map((issue) => [issue.id, issue])), [issues])
  const stored = useMemo<Order>(() => {
    if (config === undefined) {
      return {}
    }
    const columns = boardColumns(issues, config, UNFILTERED)
    return Object.fromEntries(columns.map((column) => [column.status.id, column.issues.map((issue) => issue.id)]))
  }, [issues, config])

  useEffect(() => {
    if (dragging === null) {
      return undefined
    }
    // The arrangement changed: once the board is drawn with it, the card may enter the next column.
    const frame = requestAnimationFrame(() => {
      enteredColumn.current = false
    })
    return () => cancelAnimationFrame(frame)
  }, [dragging])

  // While a card is dragged, and until its move is on disk, the board shows the arrangement the user made.
  const order = dragging?.order ?? pendingOrder
  const columns = useMemo<readonly BoardColumn[]>(() => {
    if (config === undefined) {
      return []
    }
    const next =
      order === null || arranged
        ? boardColumns(issues, config, view)
        : config.statuses.options.map((status) => ({
            status,
            issues: (order[status.id] ?? []).flatMap((id) => byId.get(id) ?? []),
          }))
    // A move concerns the columns the card leaves and enters. The others keep their lists, and are
    // not drawn again (docs/_internal/notes/2026-12-03-smoother-dragging-on-a-large-board.md).
    return keepUnchangedLists(drawn.current, next)
  }, [issues, config, view, order, arranged, byId])
  useEffect(() => {
    drawn.current = columns
  }, [columns])

  if (config === undefined) {
    return null
  }

  function statusOf(id: UniqueIdentifier, current: Order): string | undefined {
    if (typeof id === "string") {
      return config?.statuses.options.find((status) => columnId(status.id) === id)?.id
    }
    return Object.keys(current).find((status) => current[status]?.includes(id))
  }

  function onDragStart(event: DragStartEvent) {
    if (typeof event.active.id === "number") {
      enteredColumn.current = false
      setDragging({ id: event.active.id, order: stored })
    }
  }

  function onDragOver(event: DragOverEvent) {
    const { active, over } = event
    if (dragging === null || over === null || typeof active.id !== "number") {
      return
    }
    const id = active.id
    const from = statusOf(id, dragging.order)
    const to = statusOf(over.id, dragging.order)
    // One column at a time: the card enters the next one only when the board has been drawn with it
    // in this one. Right after it was put into a column, what it is "over" can still be the column
    // it left; acting on that at once sends it back, then forth again, without the pointer moving
    // and within one drawing of the board, until React gives up and the board is gone
    // (docs/_internal/notes/2026-12-01-a-dragged-card-blanked-the-window.md).
    if (from === undefined || to === undefined || from === to || enteredColumn.current) {
      return
    }
    enteredColumn.current = true
    // The card enters another column: it takes the place of the card it is over, or goes to the end.
    const target = dragging.order[to] ?? []
    const at = typeof over.id === "number" ? target.indexOf(over.id) : target.length
    setDragging({
      id,
      order: {
        ...dragging.order,
        [from]: (dragging.order[from] ?? []).filter((other) => other !== id),
        [to]: [...target.slice(0, at), id, ...target.slice(at)],
      },
    })
  }

  function onDragEnd(event: DragEndEvent) {
    const current = dragging
    setDragging(null)
    const { active, over } = event
    const issue = typeof active.id === "number" ? byId.get(active.id) : undefined
    if (current === null || over === null || issue === undefined) {
      return
    }
    const status = statusOf(issue.id, current.order)
    if (status === undefined) {
      return
    }
    const column = current.order[status] ?? []
    const from = column.indexOf(issue.id)
    const to = typeof over.id === "number" && column.includes(over.id) ? column.indexOf(over.id) : from
    const moved = arrayMove([...column], from, to)
    const final: Order = { ...current.order, [status]: moved }
    // Dropped where it came from: nothing to ask for.
    if (JSON.stringify(final) === JSON.stringify(stored)) {
      return
    }
    const others = moved.filter((id) => id !== issue.id)
    const target = {
      status,
      ...neighborsAt(others, moved.indexOf(issue.id)),
      seen: { status: issue.status, rank: issue.rank },
    }
    void moveIssue(issue.id, target, final)
  }

  const active = dragging === null ? undefined : byId.get(dragging.id)
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div className="flex h-full items-start gap-3 overflow-x-auto p-3">
        {columns.map((column) => (
          <Column
            key={column.status.id}
            status={column.status}
            issues={column.issues}
            config={config}
            collapsed={collapsed.includes(column.status.id)}
            draggable={!arranged}
            onToggle={toggleCollapsed}
            onAdd={startNewIssue}
          />
        ))}
      </div>
      <DragOverlay>{active === undefined ? null : <CardPreview issue={active} config={config} />}</DragOverlay>
    </DndContext>
  )
}
