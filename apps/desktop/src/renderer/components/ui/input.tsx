import { ChevronDown } from "lucide-react"
import type * as React from "react"
import { cn } from "@/lib/utils"

const FIELD =
  "w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive"

function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input data-slot="input" className={cn(FIELD, "h-9", className)} {...props} />
}

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea data-slot="textarea" className={cn(FIELD, "min-h-24 py-2", className)} {...props} />
}

/**
 * The system's own list control: reachable by keyboard and themed with the window (spec 12.11, 12.12).
 *
 * Its arrow is drawn here. The one the system draws for a styled list sits against the edge of the box
 * and takes no notice of the padding. `className` sizes the box; the list fills it.
 */
function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <span data-slot="select-box" className={cn("relative inline-flex h-9 w-full min-w-0", className)}>
      <select data-slot="select" className={cn(FIELD, "h-full appearance-none pr-9")} {...props} />
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-muted-foreground",
          props.disabled === true && "opacity-50",
        )}
      />
    </span>
  )
}

export { Input, Select, Textarea }
