import type { NapkidApi } from "@napkid/contracts"
import { useEffect, useState } from "react"
import { createAppStore } from "@/stores/app-store"
import { AppShell } from "./AppShell"
import { AppStoreProvider } from "./AppStoreContext"

/** The API is passed in, not read from `window`, so tests can render the app against a fake one. */
export function App({ api }: { api: NapkidApi }) {
  const [store] = useState(() => createAppStore(api))

  useEffect(() => {
    // load() reports failures through the store and never rejects.
    void store.getState().load()
    return api.app.onThemeChanged((event) => store.getState().themeChanged(event.theme))
  }, [api, store])

  return (
    <AppStoreProvider store={store}>
      <AppShell />
    </AppStoreProvider>
  )
}
