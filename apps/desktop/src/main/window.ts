import { BrowserWindow } from "electron"
import { windowBackground } from "./theme"

export interface MainWindowOptions {
  readonly preloadPath: string
  readonly isDevelopment: boolean
  readonly useDarkColors: boolean
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 480,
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
  window.once("ready-to-show", () => window.show())
  return window
}
