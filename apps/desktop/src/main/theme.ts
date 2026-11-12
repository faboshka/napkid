/**
 * The window background painted before the page draws. The values must equal the `--background`
 * theme token of each scheme; a test compares them with the stylesheet.
 */
export const WINDOW_BACKGROUND = {
  light: "#ffffff",
  dark: "#0f1115",
} as const

export function windowBackground(useDarkColors: boolean): string {
  return useDarkColors ? WINDOW_BACKGROUND.dark : WINDOW_BACKGROUND.light
}
