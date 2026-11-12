/// <reference types="vite/client" />

import type { NapkidApi } from "@napkid/contracts"

declare global {
  interface Window {
    readonly napkid: NapkidApi
  }
}
