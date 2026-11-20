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
import type { IssueSummary } from "@napkid/contracts"
import { useMemo, useState } from "react"
import { useUi, useWorkspace } from "@/app/stores"
import { CardPreview } from "./Card"
import { Column, columnId } from "./Column"
import { type BoardView, boardColumns, isArranged, MANUAL_ORDER, neighborsAt } from "./model"

type Order = Readonly<Record<string, readonly number[]>>

const UNFILTERED: BoardView = { quickFind: "", priorities: [], tags: [], sort: MANUAL_ORDER }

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
  const sensors = useSensors(
    // A few pixels of travel before a press becomes a drag, so that a click stays a click.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    // Space picks a card up. Enter is left out of the start keys: on a card it opens the issue.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  )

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

  if (config === undefined) {
    return null
  }

  // While a card is dragged, and until its move is on disk, the board shows the arrangement the user made.
  const order = dragging?.order ?? pendingOrder
  const columns =
    order === null || arranged
      ? boardColumns(issues, config, view)
      : config.statuses.options.map((status) => ({
          status,
          issues: (order[status.id] ?? []).flatMap((id) => byId.get(id) ?? []),
        }))

  function statusOf(id: UniqueIdentifier, current: Order): string | undefined {
    if (typeof id === "string") {
      return config?.statuses.options.find((status) => columnId(status.id) === id)?.id
    }
    return Object.keys(current).find((status) => current[status]?.includes(id))
  }

  function onDragStart(event: DragStartEvent) {
    if (typeof event.active.id === "number") {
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
    if (from === undefined || to === undefined || from === to) {
      return
    }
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
            issues={column.issues as readonly IssueSummary[]}
            config={config}
            collapsed={collapsed.includes(column.status.id)}
            draggable={!arranged}
            onToggle={() => toggleCollapsed(column.status.id)}
            onAdd={() => startNewIssue(column.status.id)}
          />
        ))}
      </div>
      <DragOverlay>{active === undefined ? null : <CardPreview issue={active} config={config} />}</DragOverlay>
    </DndContext>
  )
}
