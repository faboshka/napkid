import { ThemeSwitcher } from "@/features/theme/ThemeSwitcher"
import { WelcomeScreen } from "@/features/workspace/WelcomeScreen"
import { useAppStore } from "./AppStoreContext"

export function AppShell() {
  const error = useAppStore((state) => state.error)

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <span className="text-sm font-semibold">napkid</span>
        <ThemeSwitcher />
      </header>
      {error !== null && (
        <p role="alert" className="border-b border-destructive px-4 py-2 text-sm text-destructive">
          {error.message}
        </p>
      )}
      <main className="min-h-0 flex-1 overflow-auto">
        <WelcomeScreen />
      </main>
    </div>
  )
}
