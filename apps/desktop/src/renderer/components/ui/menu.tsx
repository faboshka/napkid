import { type KeyboardEvent, type SyntheticEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/utils"

export interface MenuItem {
  readonly id: string
  readonly label: string
  readonly onSelect: () => void
}

export interface MenuProps {
  /** What the menu is about, for assistive technology. */
  readonly label: string
  readonly items: readonly MenuItem[]
  /** Where the menu opens, in window coordinates. It moves as far as needed to stay inside the window. */
  readonly position: { readonly x: number; readonly y: number }
  readonly onClose: () => void
}

/**
 * A small menu that opens at a point: a context menu, or the menu of a button. Arrow keys move through
 * it, Escape and a click elsewhere close it, and the focus returns to where it was (spec 12.12). It is
 * plain elements placed through style properties, which the content policy allows.
 *
 * It is rendered at the end of the page, so that no transformed ancestor moves it, and it keeps its
 * events to itself: whatever opened it, a card for example, must not take a click in the menu for a
 * click on itself.
 */
export function Menu({ label, items, position, onClose }: MenuProps) {
  const element = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState(position)

  useLayoutEffect(() => {
    const box = element.current?.getBoundingClientRect()
    if (box !== undefined) {
      setPlace({
        x: Math.max(0, Math.min(position.x, window.innerWidth - box.width)),
        y: Math.max(0, Math.min(position.y, window.innerHeight - box.height)),
      })
    }
  }, [position])

  useEffect(() => {
    const before = document.activeElement
    element.current?.querySelector("button")?.focus()
    return () => {
      if (before instanceof HTMLElement) {
        before.focus()
      }
    }
  }, [])

  function onKeyDown(event: KeyboardEvent) {
    const buttons = [...(element.current?.querySelectorAll("button") ?? [])]
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const move = (to: number) => {
      event.preventDefault()
      buttons[(to + buttons.length) % buttons.length]?.focus()
    }
    if (event.key === "ArrowDown") {
      move(current + 1)
    } else if (event.key === "ArrowUp") {
      move(current - 1)
    } else if (event.key === "Home") {
      move(0)
    } else if (event.key === "End") {
      move(buttons.length - 1)
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault()
      onClose()
    }
  }

  // The menu keeps its events to itself: they stop at its two elements.
  const contain = (event: SyntheticEvent) => event.stopPropagation()

  return createPortal(
    <>
      {/* Catches the click that closes the menu, so that it does not also act on what is under it. */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-40"
        onClick={contain}
        onMouseDown={contain}
        onAuxClick={contain}
        onPointerDown={(event) => {
          event.stopPropagation()
          onClose()
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }}
      />
      <div
        ref={element}
        role="menu"
        aria-label={label}
        className="fixed z-50 min-w-44 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
        style={{ left: place.x, top: place.y }}
        onClick={contain}
        onMouseDown={contain}
        onAuxClick={contain}
        onPointerDown={contain}
        onContextMenu={contain}
        onKeyDown={(event) => {
          event.stopPropagation()
          onKeyDown(event)
        }}
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className={cn(
              "flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm outline-none",
              "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground",
            )}
            onClick={() => {
              onClose()
              item.onSelect()
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </>,
    document.body,
  )
}
