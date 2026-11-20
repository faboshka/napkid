import { describe, expect, it } from "vitest"
import { createPromptStore, type PromptRequest } from "./prompt-store"

const question = (title: string): PromptRequest => ({
  title,
  message: "A question.",
  actions: [
    { id: "no", label: "No" },
    { id: "yes", label: "Yes" },
  ],
  cancel: "no",
})

describe("prompts (spec 12.9)", () => {
  it("shows a question and resolves with the chosen answer", async () => {
    const prompts = createPromptStore()
    const asked = prompts.getState().ask(question("First"))
    expect(prompts.getState().current?.title).toBe("First")
    prompts.getState().answer("yes")
    expect(await asked).toBe("yes")
    expect(prompts.getState().current).toBeNull()
  })

  it("asks one question at a time, in the order they came", async () => {
    const prompts = createPromptStore()
    const first = prompts.getState().ask(question("First"))
    const second = prompts.getState().ask(question("Second"))
    expect(prompts.getState().current?.title).toBe("First")
    prompts.getState().answer("no")
    expect(prompts.getState().current?.title).toBe("Second")
    prompts.getState().answer("yes")
    expect(await Promise.all([first, second])).toEqual(["no", "yes"])
    expect(prompts.getState().current).toBeNull()
  })

  it("ignores an answer when nothing was asked", () => {
    const prompts = createPromptStore()
    prompts.getState().answer("yes")
    expect(prompts.getState().current).toBeNull()
  })
})
