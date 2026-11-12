import type { ThemePreference } from "@napkid/contracts"
import type { MenuItemConstructorOptions } from "electron"

export interface MenuOptions {
  readonly platform: NodeJS.Platform
  readonly isDevelopment: boolean
  readonly theme: ThemePreference
  readonly onThemeSelected: (theme: ThemePreference) => void
}

const THEME_LABELS: ReadonlyArray<readonly [ThemePreference, string]> = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["system", "System"],
]

/**
 * The application menu (spec 12.13). It is set explicitly because the runtime's default menu contains
 * links that open web pages and developer tools in every build.
 */
export function buildMenuTemplate(options: MenuOptions): MenuItemConstructorOptions[] {
  const themeMenu: MenuItemConstructorOptions = {
    label: "Theme",
    submenu: THEME_LABELS.map(([theme, label]) => ({
      id: `theme-${theme}`,
      label,
      type: "radio",
      checked: options.theme === theme,
      click: () => options.onThemeSelected(theme),
    })),
  }
  const developmentItems: MenuItemConstructorOptions[] = options.isDevelopment
    ? [{ type: "separator" }, { role: "reload" }, { role: "forceReload" }, { role: "toggleDevTools" }]
    : []
  const applicationMenu: MenuItemConstructorOptions[] =
    options.platform === "darwin"
      ? [
          {
            role: "appMenu",
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : [{ label: "File", submenu: [{ role: "quit" }] }]

  return [...applicationMenu, { role: "editMenu" }, { label: "View", submenu: [themeMenu, ...developmentItems] }]
}
