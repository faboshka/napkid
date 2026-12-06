import type { UpdatesOrder } from "@napkid/contracts"
import { useAppStore } from "@/app/AppStoreContext"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { UPDATES_ORDER_NAMES } from "@/features/issue/Updates"

const ORDERS: readonly UpdatesOrder[] = ["oldest-first", "newest-first"]

/** The order an issue view starts with (spec 12.5, 12.13): an application preference, like the theme. */
export function UpdatesOrderSwitcher() {
  const order = useAppStore((state) => state.updatesOrder)
  const setOrder = useAppStore((state) => state.setUpdatesOrder)

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      aria-label="Order of updates"
      value={order}
      onValueChange={(value) => {
        // Pressing the selected option reports an empty value; an order is always selected, so that is ignored.
        const chosen = ORDERS.find((candidate) => candidate === value)
        if (chosen !== undefined) {
          void setOrder(chosen)
        }
      }}
    >
      {ORDERS.map((value) => (
        <ToggleGroupItem key={value} value={value}>
          {UPDATES_ORDER_NAMES[value]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
