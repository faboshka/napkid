import { describe, expect, it } from "vitest"
import { DEFAULT_WINDOW_SIZE, MIN_WINDOW_SIZE, placeWindow } from "./window-state"

const LAPTOP = { x: 0, y: 25, width: 1512, height: 920 }
const MONITOR = { x: 1512, y: 0, width: 2560, height: 1400 }

describe("where the window opens (spec 12.13)", () => {
  it("opens at the default size, where the system puts it, when nothing is known", () => {
    expect(placeWindow(null, [LAPTOP])).toEqual({ ...DEFAULT_WINDOW_SIZE, maximized: false })
    expect(placeWindow(null, [])).toEqual({ width: 1280, height: 800, maximized: false })
  })

  it("opens where it was left and as large, on whichever screen that is", () => {
    const left = { width: 1100, height: 700, x: 200, y: 120, maximized: false }
    expect(placeWindow(left, [LAPTOP, MONITOR])).toEqual(left)
    const onTheMonitor = { width: 1800, height: 1200, x: 1900, y: 80, maximized: false }
    expect(placeWindow(onTheMonitor, [LAPTOP, MONITOR])).toEqual(onTheMonitor)
    // Maximized comes back maximized, over the size it has when it is not.
    expect(placeWindow({ ...left, maximized: true }, [LAPTOP]).maximized).toBe(true)
  })

  it("lets the system choose the place when the window would be out of reach, and keeps the size", () => {
    const onTheMonitor = { width: 1300, height: 800, x: 1900, y: 80, maximized: false }
    // The monitor was unplugged.
    expect(placeWindow(onTheMonitor, [LAPTOP])).toEqual({ width: 1300, height: 800, maximized: false })
    // Only a sliver is on a screen: too little to get hold of.
    for (const [x, y] of [
      [-1250, 100],
      [1412, 100],
      [200, 900],
      [200, -780],
    ] as const) {
      const placed = placeWindow({ ...onTheMonitor, x, y }, [LAPTOP])
      expect(placed, `${x},${y}`).toEqual({ width: 1300, height: 800, maximized: false })
    }
    // Partly off a screen, with enough of it left on, is where the user put it.
    expect(placeWindow({ ...onTheMonitor, x: -1000, y: 100 }, [LAPTOP])).toMatchObject({ x: -1000, y: 100 })
    // A place that was never stored is none.
    expect(placeWindow({ ...onTheMonitor, x: null, y: null }, [LAPTOP, MONITOR])).toEqual({
      width: 1300,
      height: 800,
      maximized: false,
    })
    expect(placeWindow({ ...onTheMonitor, x: 100, y: null }, [LAPTOP])).not.toHaveProperty("x")
  })

  it("is never larger than its screen and never smaller than the app allows", () => {
    const huge = { width: 5000, height: 3000, x: 100, y: 100, maximized: false }
    expect(placeWindow(huge, [LAPTOP])).toMatchObject({ width: LAPTOP.width, height: LAPTOP.height })
    // Out of reach as well: the first screen is the measure.
    expect(placeWindow({ ...huge, x: 9000, y: 9000 }, [LAPTOP, MONITOR])).toEqual({
      width: LAPTOP.width,
      height: LAPTOP.height,
      maximized: false,
    })
    expect(placeWindow({ ...huge, width: 10, height: 10 }, [LAPTOP])).toMatchObject(MIN_WINDOW_SIZE)
    // A screen smaller than the smallest window does not make the window smaller still.
    expect(placeWindow(huge, [{ x: 0, y: 0, width: 640, height: 400 }])).toMatchObject(MIN_WINDOW_SIZE)
    // No screen is known at all: the size is taken as it is.
    expect(placeWindow(huge, [])).toEqual({ width: 5000, height: 3000, maximized: false })
  })
})
