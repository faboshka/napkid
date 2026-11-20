import type { AppCommand, ThemePreference } from "@napkid/contracts"
import type { MenuItemConstructorOptions } from "electron"

export interface MenuOptions {
  readonly platform: NodeJS.Platform
  readonly isDevelopment: boolean
  readonly theme: ThemePreference
  readonly onThemeSelected: (theme: ThemePreference) => void
  /** Whether a workspace is open: decides which items make sense. */
  readonly workspaceOpen: boolean
  /** The recent workspaces, newest first, by the key the controller knows them by. */
  readonly recent: ReadonlyArray<{ readonly key: string; readonly label: string }>
  readonly onCommand: (command: AppCommand) => void
  readonly onOpenRecent: (key: string) => void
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
  const command = (id: AppCommand, label: string, enabled = true): MenuItemConstructorOptions => ({
    id,
    label,
    enabled,
    click: () => options.onCommand(id),
  })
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
  const isMac = options.platform === "darwin"
  const fileMenu: MenuItemConstructorOptions = {
    label: "File",
    submenu: [
      command("new-workspace", "New Workspace..."),
      command("open-workspace", "Open Workspace..."),
      {
        id: "open-recent",
        label: "Open Recent",
        enabled: options.recent.length > 0,
        submenu: options.recent.map((entry) => ({
          id: `recent-${entry.key}`,
          label: entry.label,
          click: () => options.onOpenRecent(entry.key),
        })),
      },
      command("close-workspace", "Close Workspace", options.workspaceOpen),
      ...(isMac ? [] : [{ type: "separator" } as const, { role: "quit" } as const]),
    ],
  }
  const applicationMenu: MenuItemConstructorOptions[] = isMac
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
    : []

  return [
    ...applicationMenu,
    fileMenu,
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        themeMenu,
        { type: "separator" },
        command("refresh", "Refresh", options.workspaceOpen),
        ...developmentItems,
      ],
    },
  ]
}
