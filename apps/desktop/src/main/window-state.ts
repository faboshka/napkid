import type { WindowState } from "./preferences-store"

/** A rectangle on the desktop, in the system's pixels: a screen, or the part of one that windows may use. */
export interface Area {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const DEFAULT_WINDOW_SIZE = { width: 1280, height: 800 } as const
export const MIN_WINDOW_SIZE = { width: 720, height: 480 } as const

/** This much of a window has to be on a screen for the user to get hold of it. */
const REACHABLE = { width: 160, height: 60 } as const

export interface WindowPlacement {
  readonly width: number
  readonly height: number
  /** Left out when the system is to choose the place. */
  readonly x?: number
  readonly y?: number
  readonly maximized: boolean
}

function overlap(a: Area, b: Area): { width: number; height: number } {
  return {
    width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  }
}

const between = (value: number, least: number, most: number): number => Math.min(Math.max(value, least), most)

/**
 * Where the window opens and how large (spec 12.13): as it was left, as far as that still fits the
 * screens there are now. A window that was on a screen which is gone, or which was stored with
 * values that make no sense, opens where the system puts it, never out of reach.
 */
export function placeWindow(saved: WindowState | null, screens: readonly Area[]): WindowPlacement {
  if (saved === null) {
    return { ...DEFAULT_WINDOW_SIZE, maximized: false }
  }
  const { x, y } = saved
  const wanted = x === null || y === null ? null : { x, y, width: saved.width, height: saved.height }
  // The screen that holds enough of the window to get hold of it; the first one otherwise.
  const home =
    wanted === null
      ? undefined
      : screens.find((screen) => {
          const shared = overlap(wanted, screen)
          return shared.width >= REACHABLE.width && shared.height >= REACHABLE.height
        })
  const limit = home ?? screens[0]
  const size = {
    width: between(saved.width, MIN_WINDOW_SIZE.width, Math.max(MIN_WINDOW_SIZE.width, limit?.width ?? saved.width)),
    height: between(
      saved.height,
      MIN_WINDOW_SIZE.height,
      Math.max(MIN_WINDOW_SIZE.height, limit?.height ?? saved.height),
    ),
  }
  return wanted === null || home === undefined
    ? { ...size, maximized: saved.maximized }
    : { ...size, x: wanted.x, y: wanted.y, maximized: saved.maximized }
}
