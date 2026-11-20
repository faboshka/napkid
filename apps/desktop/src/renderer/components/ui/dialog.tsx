import { type ReactNode, useEffect, useId, useRef } from "react"
import { cn } from "@/lib/utils"

export interface DialogProps {
  readonly title: string
  /** Called when the user dismisses the dialog: Escape, or the form's cancel action. */
  readonly onClose: () => void
  readonly children: ReactNode
  readonly className?: string
}

/**
 * A modal dialog on the platform's own `dialog` element: it keeps the focus inside while it is open,
 * closes on Escape, and gives the focus back to where it was (spec 12.12). It is rendered only while it
 * is open. Nothing is injected into the page for it, which the content policy would refuse.
 */
export function Dialog({ title, onClose, children, className }: DialogProps) {
  const element = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = element.current
    if (dialog !== null && !dialog.open) {
      dialog.showModal()
    }
    return () => {
      if (dialog?.open) {
        dialog.close()
      }
    }
  }, [])

  return (
    <dialog
      ref={element}
      aria-labelledby={titleId}
      className={cn(
        "m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border bg-popover p-6 text-popover-foreground shadow-lg backdrop:bg-foreground/40",
        className,
      )}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <h2 id={titleId} className="mb-4 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  )
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="mt-6 flex justify-end gap-2">{children}</div>
}
