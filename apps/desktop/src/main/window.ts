import { BrowserWindow } from "electron"
import { windowBackground } from "./theme"
import { MIN_WINDOW_SIZE, type WindowPlacement } from "./window-state"

export interface MainWindowOptions {
  readonly preloadPath: string
  readonly isDevelopment: boolean
  readonly useDarkColors: boolean
  /** Where the window opens and how large: as it was left, or the defaults. */
  readonly placement: WindowPlacement
  /** The picture file for the window's icon, where the system takes it from the window and not from the app. */
  readonly iconPath: string | null
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const { placement } = options
  const window = new BrowserWindow({
    width: placement.width,
    height: placement.height,
    ...(placement.x === undefined || placement.y === undefined ? {} : { x: placement.x, y: placement.y }),
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    ...(options.iconPath === null ? {} : { icon: options.iconPath }),
    // Shown once the first frame is ready, over a background of the right theme: no flash (spec 12.11).
    show: false,
    backgroundColor: windowBackground(options.useDarkColors),
    webPreferences: {
      preload: options.preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: options.isDevelopment,
    },
  })
  if (placement.maximized) {
    window.maximize()
  }
  window.once("ready-to-show", () => window.show())
  return window
}
