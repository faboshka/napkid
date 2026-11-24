import { type NapkidApi, PANEL_WIDTH_MAX } from "@napkid/contracts"
import { settle } from "@/lib/settle"
import type { UiStore } from "@/stores/ui-store"

/** How long the width has to keep still before it is written down: a drag is many widths. */
export const PANEL_WIDTH_DELAY_MS = 500

/**
 * Keeps the width of the side panel from one run to the next (spec 12.13). The width the user last
 * gave it is put in place once, and each new one is handed to the main process a moment after they
 * stopped changing it. Returns what ends it.
 *
 * A width that cannot be stored costs nothing but the width: nothing is said about it.
 */
export function rememberPanelWidth(api: NapkidApi, ui: UiStore, delayMs = PANEL_WIDTH_DELAY_MS): () => void {
  /** The width the main process has, as far as this window knows. */
  let stored: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let ended = false

  void settle(api.app.getPreferences()).then((result) => {
    if (!ended && result.ok && result.data.panelWidth !== null) {
      stored = result.data.panelWidth
      ui.getState().setPanelWidth(stored)
    }
  })

  const unsubscribe = ui.subscribe((state) => {
    const width = Math.min(state.panelWidth, PANEL_WIDTH_MAX)
    clearTimeout(timer)
    if (width === stored) {
      return
    }
    timer = setTimeout(() => {
      stored = width
      void settle(api.app.setPreference({ key: "panelWidth", value: width }))
    }, delayMs)
  })

  return () => {
    ended = true
    clearTimeout(timer)
    unsubscribe()
  }
}
