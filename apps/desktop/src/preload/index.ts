import type { NapkidApi, ThemeChangedEvent } from "@napkid/contracts"
import { IPC_CHANNELS, IPC_EVENTS } from "@napkid/contracts/channels"
import { contextBridge, type IpcRendererEvent, ipcRenderer } from "electron"

// The whole surface the renderer gets (spec 4.2): named operations only, never ipcRenderer itself.
const api: NapkidApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.appGetInfo),
    getPreferences: () => ipcRenderer.invoke(IPC_CHANNELS.appGetPreferences),
    setPreference: (request) => ipcRenderer.invoke(IPC_CHANNELS.appSetPreference, request),
    onThemeChanged: (listener) => {
      const forward = (_event: IpcRendererEvent, payload: ThemeChangedEvent): void => listener(payload)
      ipcRenderer.on(IPC_EVENTS.appThemeChanged, forward)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.appThemeChanged, forward)
      }
    },
  },
}

contextBridge.exposeInMainWorld("napkid", api)
