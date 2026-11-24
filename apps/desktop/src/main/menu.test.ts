import type { ThemePreference } from "@napkid/contracts"
import type { MenuItemConstructorOptions } from "electron"
import { describe, expect, it, vi } from "vitest"
import { buildMenuTemplate, type MenuOptions } from "./menu"

const base: MenuOptions = {
  platform: "win32",
  isDevelopment: false,
  theme: "system",
  onThemeSelected: () => undefined,
  workspaceOpen: false,
  recent: [],
  onCommand: () => undefined,
  onOpenRecent: () => undefined,
  onOpenLogFolder: () => undefined,
  onOpenReleases: () => undefined,
}

function submenuOf(item: MenuItemConstructorOptions | undefined): MenuItemConstructorOptions[] {
  return Array.isArray(item?.submenu) ? item.submenu : []
}

function allItems(items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return items.flatMap((item) => [item, ...allItems(submenuOf(item))])
}

function themeItems(template: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  const view = template.find((item) => item.label === "View")
  return submenuOf(submenuOf(view).find((item) => item.label === "Theme"))
}

describe("application menu", () => {
  it("offers Light, Dark, and System under View > Theme, with the current one checked", () => {
    for (const theme of ["light", "dark", "system"] satisfies ThemePreference[]) {
      const items = themeItems(buildMenuTemplate({ ...base, theme }))
      expect(items.map((item) => item.label)).toEqual(["Light", "Dark", "System"])
      expect(items.every((item) => item.type === "radio")).toBe(true)
      expect(items.filter((item) => item.checked).map((item) => item.id)).toEqual([`theme-${theme}`])
    }
  })

  it("reports the chosen theme", () => {
    const onThemeSelected = vi.fn<(theme: ThemePreference) => void>()
    const dark = themeItems(buildMenuTemplate({ ...base, onThemeSelected })).find((item) => item.id === "theme-dark")
    // The menu passes arguments the callback does not use.
    ;(dark?.click as (() => void) | undefined)?.()
    expect(onThemeSelected).toHaveBeenCalledExactlyOnceWith("dark")
  })

  it("has developer tools and reload only in a development build", () => {
    const roles = (isDevelopment: boolean) =>
      allItems(buildMenuTemplate({ ...base, isDevelopment })).map((item) => item.role)
    expect(roles(true)).toEqual(expect.arrayContaining(["toggleDevTools", "reload", "forceReload"]))
    for (const role of ["toggleDevTools", "reload", "forceReload"]) {
      expect(roles(false)).not.toContain(role)
    }
  })

  it("has a Help menu with About, the log folder, and the releases page, and About where the system has it", () => {
    const help = (platform: NodeJS.Platform) =>
      submenuOf(buildMenuTemplate({ ...base, platform }).find((item) => item.role === "help"))
    for (const platform of ["win32", "linux"] satisfies NodeJS.Platform[]) {
      expect(help(platform).map((item) => item.role ?? item.type ?? item.id)).toEqual([
        "about",
        "separator",
        "open-log-folder",
        "open-releases",
      ])
    }
    // On macOS About is in the application menu, with the version, and not a second time under Help.
    expect(help("darwin").map((item) => item.id)).toEqual(["open-log-folder", "open-releases"])
    const mac = buildMenuTemplate({ ...base, platform: "darwin" })
    expect(submenuOf(mac[0]).some((item) => item.role === "about")).toBe(true)
  })

  it("INV-11 opens no web page by itself: the releases item only asks for the question that a link gets", () => {
    const onOpenLogFolder = vi.fn<() => void>()
    const onOpenReleases = vi.fn<() => void>()
    for (const platform of ["win32", "darwin", "linux"] satisfies NodeJS.Platform[]) {
      const items = allItems(buildMenuTemplate({ ...base, platform, onOpenLogFolder, onOpenReleases }))
      // Nothing in the menu carries an address: where the page is, is known to the main process only.
      expect(JSON.stringify(items)).not.toMatch(/https?:/)
      const click = (id: string) => (items.find((item) => item.id === id)?.click as (() => void) | undefined)?.()
      click("open-releases")
      click("open-log-folder")
    }
    expect(onOpenReleases).toHaveBeenCalledTimes(3)
    expect(onOpenLogFolder).toHaveBeenCalledTimes(3)
  })

  it("puts Quit in the application menu on macOS and in File elsewhere", () => {
    const mac = buildMenuTemplate({ ...base, platform: "darwin" })
    expect(mac[0]?.role).toBe("appMenu")
    expect(submenuOf(mac[0]).some((item) => item.role === "quit")).toBe(true)

    for (const platform of ["win32", "linux"] satisfies NodeJS.Platform[]) {
      const template = buildMenuTemplate({ ...base, platform })
      expect(template[0]?.label).toBe("File")
      expect(submenuOf(template[0]).at(-1)?.role).toBe("quit")
    }
    const macFile = submenuOf(mac.find((item) => item.label === "File"))
    expect(macFile.some((item) => item.role === "quit")).toBe(false)
  })

  it("offers the workspace commands of spec 12.13 under File and Refresh under View", () => {
    const onCommand = vi.fn<MenuOptions["onCommand"]>()
    const template = buildMenuTemplate({ ...base, onCommand })
    const file = submenuOf(template.find((item) => item.label === "File"))
    expect(file.map((item) => item.label ?? item.role ?? item.type)).toEqual([
      "New Workspace...",
      "Open Workspace...",
      "Open Recent",
      "Close Workspace",
      "separator",
      "quit",
    ])
    for (const id of ["new-workspace", "open-workspace", "close-workspace", "refresh"]) {
      const item = allItems(template).find((candidate) => candidate.id === id)
      ;(item?.click as (() => void) | undefined)?.()
    }
    expect(onCommand.mock.calls.map(([command]) => command)).toEqual([
      "new-workspace",
      "open-workspace",
      "close-workspace",
      "refresh",
    ])
  })

  it("enables Close Workspace and Refresh only while a workspace is open", () => {
    const enabled = (workspaceOpen: boolean) =>
      Object.fromEntries(
        allItems(buildMenuTemplate({ ...base, workspaceOpen }))
          .filter((item) => item.id === "close-workspace" || item.id === "refresh" || item.id === "new-workspace")
          .map((item) => [item.id, item.enabled]),
      )
    expect(enabled(false)).toEqual({ "new-workspace": true, "close-workspace": false, refresh: false })
    expect(enabled(true)).toEqual({ "new-workspace": true, "close-workspace": true, refresh: true })
  })

  it("lists the recent workspaces under Open Recent and reports the one that is chosen", () => {
    const onOpenRecent = vi.fn<MenuOptions["onOpenRecent"]>()
    const recent = [
      { key: "k1", label: "Alpha (Projects/alpha)" },
      { key: "k2", label: "Beta" },
    ]
    const find = (template: MenuItemConstructorOptions[]) =>
      allItems(template).find((item) => item.id === "open-recent")
    const menu = find(buildMenuTemplate({ ...base, recent, onOpenRecent }))
    expect(menu?.enabled).toBe(true)
    expect(submenuOf(menu).map((item) => item.label)).toEqual(["Alpha (Projects/alpha)", "Beta"])
    ;(submenuOf(menu)[1]?.click as (() => void) | undefined)?.()
    expect(onOpenRecent).toHaveBeenCalledExactlyOnceWith("k2")
    expect(find(buildMenuTemplate(base))?.enabled).toBe(false)
  })
})
