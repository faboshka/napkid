import { createStore, type StoreApi } from "zustand/vanilla"

export interface PromptAction {
  readonly id: string
  readonly label: string
  readonly variant?: "default" | "outline" | "destructive"
}

/** A question only the user can answer, with the buttons that answer it. */
export interface PromptRequest {
  readonly title: string
  readonly message: string
  readonly actions: readonly PromptAction[]
  /** The answer that Escape gives. It must be the one that changes nothing. */
  readonly cancel: string
}

export interface PromptState {
  /** The question that is on screen. Others wait behind it. */
  readonly current: PromptRequest | null
  /** Asks, and resolves with the ID of the chosen action. Code outside React can call it. */
  readonly ask: (request: PromptRequest) => Promise<string>
  readonly answer: (id: string) => void
}

export type PromptStore = StoreApi<PromptState>

export function createPromptStore(): PromptStore {
  const waiting: Array<{ request: PromptRequest; resolve: (id: string) => void }> = []
  return createStore<PromptState>()((set) => ({
    current: null,
    ask(request) {
      return new Promise((resolve) => {
        waiting.push({ request, resolve })
        if (waiting.length === 1) {
          set({ current: request })
        }
      })
    },
    answer(id) {
      const answered = waiting.shift()
      set({ current: waiting[0]?.request ?? null })
      answered?.resolve(id)
    },
  }))
}
