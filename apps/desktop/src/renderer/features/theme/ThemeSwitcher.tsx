import type { ThemePreference } from "@napkid/contracts"
import { type LucideIcon, Monitor, Moon, Sun } from "lucide-react"
import { useAppStore } from "@/app/AppStoreContext"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

const OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string; Icon: LucideIcon }> = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
]

export function ThemeSwitcher() {
  const theme = useAppStore((state) => state.theme)
  const setTheme = useAppStore((state) => state.setTheme)

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      aria-label="Theme"
      value={theme ?? ""}
      disabled={theme === null}
      onValueChange={(value) => {
        // Pressing the selected option reports an empty value; a theme is always selected, so that is ignored.
        const option = OPTIONS.find((candidate) => candidate.value === value)
        if (option !== undefined) {
          void setTheme(option.value)
        }
      }}
    >
      {OPTIONS.map(({ value, label, Icon }) => (
        <ToggleGroupItem key={value} value={value}>
          <Icon aria-hidden="true" />
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
