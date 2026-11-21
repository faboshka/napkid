import type { WorkspaceConfig, WorkspaceInfo } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { createFakeApi, issue } from "@/test/fake-api"
import { createSettingsStore, hasUnsavedSettings } from "./settings-store"

async function setup() {
  const fake = createFakeApi({
    workspace: {
      issues: [
        issue(1, { status: "todo", priority: "high", tags: ["a", "b"] }),
        issue(2, { status: "todo" }),
        issue(3, { status: "done", completedAt: "2026-11-02T00:00:00Z" }),
      ],
      archived: [issue(5, { status: "todo", tags: ["a"] })],
      trashed: [issue(9, { status: "todo", tags: ["a"] })],
    },
  })
  const store = createSettingsStore(fake.api)
  const workspace = async (): Promise<WorkspaceInfo> => {
    const state = await fake.api.workspace.getState()
    if (!state.ok || state.data.workspace === null) {
      throw new Error("No workspace")
    }
    return state.data.workspace
  }
  /** Takes a change to the configuration in effect into the form. */
  const edit = async (change: (config: WorkspaceConfig) => void): Promise<void> => {
    const current = await workspace()
    const next = structuredClone(store.getState().draft ?? current.config)
    change(next)
    store.getState().change(current, next)
  }
  return { fake, store, workspace, edit }
}

const without = (config: WorkspaceConfig, kind: "statuses" | "priorities", id: string): void => {
  if (kind === "statuses") {
    config.statuses.options = config.statuses.options.filter((option) => option.id !== id)
  } else {
    config.priorities.options = config.priorities.options.filter((option) => option.id !== id)
  }
}

describe("settings store", () => {
  it("asks for the counts, the tags, and the versions together, and shows what cannot be had", async () => {
    const { fake, store } = await setup()
    expect(store.getState()).toMatchObject({ usage: null, tags: null, revisions: null })
    await store.getState().load()
    expect(store.getState().usage).toEqual({
      statuses: { todo: { active: 2, archived: 1 }, done: { active: 1, archived: 0 } },
      priorities: { high: { active: 1, archived: 0 } },
    })
    // The trash is not counted.
    expect(store.getState().tags).toEqual([
      { tag: "a", active: 1, archived: 1 },
      { tag: "b", active: 1, archived: 0 },
    ])
    expect(store.getState().revisions?.map((entry) => [entry.revision, entry.current])).toEqual([[1, true]])

    fake.failNext("listTags", { code: "INTERNAL_ERROR", message: "The tags could not be read." })
    await store.getState().load()
    expect(store.getState().error).toBe("The tags could not be read.")
    expect(store.getState().tags).toHaveLength(2)
  })

  it("drops an answer that a newer question has overtaken", async () => {
    const { fake, store } = await setup()
    const release = fake.holdNext("getConfigUsage")
    const first = store.getState().load()
    fake.changeIssues((issues) => issues.filter((entry) => entry.id !== 3))
    await store.getState().load()
    expect(store.getState().usage?.statuses.done).toBeUndefined()
    release()
    await first
    expect(store.getState().usage?.statuses.done).toBeUndefined()
  })

  it("holds a draft from the first change on, and none when the form is back where it started", async () => {
    const { store, workspace, edit } = await setup()
    expect(hasUnsavedSettings(store.getState())).toBe(false)
    await edit((config) => {
      config.workspace.name = "Renamed"
    })
    expect(hasUnsavedSettings(store.getState())).toBe(true)
    expect(store.getState().draft?.workspace.name).toBe("Renamed")
    expect(store.getState().base).toBe((await workspace()).configVersion)

    await edit((config) => {
      config.workspace.name = "started"
    })
    expect(store.getState().draft).toBeNull()
    expect(store.getState().base).toBeNull()

    await edit((config) => {
      config.workspace.name = "Again"
    })
    store.getState().discard()
    expect(store.getState()).toMatchObject({ draft: null, base: null, error: null })
  })

  it("keeps a replacement only while it answers a question", async () => {
    const { store, edit } = await setup()
    await edit((config) => without(config, "statuses", "todo"))
    store.getState().replaceStatus("todo", "backlog")
    await edit((config) => without(config, "priorities", "high"))
    store.getState().replacePriority("high", null)
    expect(store.getState().statusReplacements).toEqual({ todo: "backlog" })
    expect(store.getState().priorityReplacements).toEqual({ high: null })

    // The status that the issues were to get is deleted too: the answer no longer holds.
    await edit((config) => without(config, "statuses", "backlog"))
    expect(store.getState().statusReplacements).toEqual({})
    expect(store.getState().priorityReplacements).toEqual({ high: null })
    store.getState().discard()
    expect(store.getState().priorityReplacements).toEqual({})
  })

  it("saves the draft from the version it was started from, with the replacements and the unsaved issues", async () => {
    const { fake, store, workspace, edit } = await setup()
    const version = (await workspace()).configVersion
    await edit((config) => without(config, "statuses", "todo"))
    store.getState().replaceStatus("todo", "backlog")

    expect(await store.getState().save([3])).toBe(true)

    expect(fake.settingsRequests).toEqual([
      {
        call: "updateConfig",
        request: {
          config: fake.config(),
          seen: version,
          statusReplacements: { todo: "backlog" },
          priorityReplacements: {},
          unsaved: [3],
        },
      },
    ])
    expect(fake.issues().map((entry) => [entry.id, entry.status])).toEqual([
      [1, "backlog"],
      [2, "backlog"],
      [3, "done"],
    ])
    expect(store.getState()).toMatchObject({
      draft: null,
      base: null,
      statusReplacements: {},
      busy: false,
      error: null,
      notice: "Saved. 3 issues were rewritten.",
    })
    // The counts are asked for again.
    await expect.poll(() => store.getState().usage?.statuses.todo).toBeUndefined()
    // With no draft there is nothing to save, and nothing is asked.
    expect(await store.getState().save([])).toBe(true)
    expect(fake.settingsRequests).toHaveLength(1)
  })

  it("keeps the draft and says why when a save is refused (INV-13)", async () => {
    const { fake, store, edit } = await setup()
    await edit((config) => {
      config.workspace.name = "Renamed"
    })
    fake.changeConfigOutside((config) => {
      config.workspace.name = "Changed outside"
    })

    expect(await store.getState().save([])).toBe(false)

    expect(store.getState().error).toBe("The configuration was changed in the meantime. Nothing was saved.")
    expect(store.getState().draft?.workspace.name).toBe("Renamed")
    expect(store.getState().notice).toBeNull()
    expect(fake.config().workspace.name).toBe("Changed outside")
    store.getState().dismissError()
    expect(store.getState().error).toBeNull()
  })

  it("starts nothing while a change is being written, and shows its progress only then", async () => {
    const { fake, store, edit } = await setup()
    store.getState().progressed({ done: 1, total: 4 })
    expect(store.getState().progress).toBeNull()

    await edit((config) => {
      config.workspace.name = "Renamed"
    })
    const release = fake.holdNext("updateConfig")
    const saving = store.getState().save([])
    expect(store.getState().busy).toBe(true)
    store.getState().progressed({ done: 1, total: 4 })
    expect(store.getState().progress).toEqual({ done: 1, total: 4 })
    expect(await store.getState().renameTag("a", "area", [])).toBe(false)
    expect(fake.settingsRequests.map((entry) => entry.call)).toEqual(["updateConfig"])

    release()
    expect(await saving).toBe(true)
    expect(store.getState()).toMatchObject({ busy: false, progress: null })
  })

  it("renames and merges tags at once, and says what was rewritten", async () => {
    const { fake, store } = await setup()
    expect(await store.getState().renameTag("a", "area", [2])).toBe(true)
    expect(store.getState().notice).toBe("Saved. 2 issues were rewritten.")
    expect(fake.settingsRequests.at(-1)).toEqual({
      call: "renameTag",
      request: { from: "a", to: "area", unsaved: [2] },
    })

    expect(await store.getState().renameTag("area", "b", [])).toBe(false)
    expect(store.getState().error).toContain("merge")

    expect(await store.getState().mergeTags(["area", "b"], "zone", [])).toBe(true)
    expect(fake.settingsRequests.at(-1)).toEqual({
      call: "mergeTags",
      request: { from: ["area", "b"], into: "zone", unsaved: [] },
    })
    expect(fake.issues()[0]?.tags).toEqual(["zone"])
    await expect.poll(() => store.getState().tags?.map((entry) => entry.tag)).toEqual(["zone"])
  })

  it("shows a version in full, restores it, and keeps it on screen when the restore is refused", async () => {
    const { fake, store, workspace, edit } = await setup()
    await edit((config) => {
      config.statuses.options.push({ id: "blocked", name: "Blocked", category: "active", color: "#D35D5D" })
    })
    await store.getState().save([])
    fake.changeIssue(2, { fields: { status: "blocked" } })

    await store.getState().showRevision(1)
    expect(store.getState().preview).toMatchObject({ revision: 1, current: false })
    const seen = (await workspace()).configVersion
    expect(await store.getState().restore(1, seen, [])).toBe(false)
    expect(store.getState().error).toContain('issues carry the status "blocked"')
    expect(store.getState().preview?.revision).toBe(1)

    fake.changeIssue(2, { fields: { status: "todo" } })
    expect(await store.getState().restore(1, seen, [4])).toBe(true)
    expect(fake.settingsRequests.at(-1)).toEqual({
      call: "restoreConfig",
      request: { revision: 1, seen, unsaved: [4] },
    })
    expect(store.getState().preview).toBeNull()
    expect(fake.config().statuses.options.map((option) => option.id)).not.toContain("blocked")

    await store.getState().showRevision(42)
    expect(store.getState().error).toBe("The configuration has no version 42.")
    store.getState().closePreview()
    store.getState().dismissNotice()
    expect(store.getState()).toMatchObject({ preview: null, notice: null })
  })

  it("lets go of a draft when the configuration in effect is the one the form holds", async () => {
    const { fake, store, workspace, edit } = await setup()
    await edit((config) => {
      config.workspace.name = "Renamed"
    })
    // The save had to wait for a file and answered with a failure; the form keeps its changes.
    fake.failNext("updateConfig", {
      code: "OPERATION_PENDING",
      message: "The change is recorded but could not be completed.",
    })
    expect(await store.getState().save([])).toBe(false)
    expect(store.getState().draft?.workspace.name).toBe("Renamed")

    // Another configuration than the form's comes into effect: the changes are still unsaved.
    fake.changeConfigOutside((config) => {
      config.workspace.name = "Something else"
    })
    store.getState().configChanged(await workspace())
    expect(store.getState().draft?.workspace.name).toBe("Renamed")

    // The change is finished after all: what the form holds is in effect, and nothing is left to save.
    fake.changeConfigOutside((config) => {
      config.workspace.name = "Renamed"
    })
    store.getState().configChanged(await workspace())
    expect(store.getState()).toMatchObject({ draft: null, base: null, error: null })
  })

  it("forgets everything when the workspace is another one", async () => {
    const { fake, store, edit } = await setup()
    await store.getState().load()
    await edit((config) => {
      config.workspace.name = "Renamed"
    })
    const release = fake.holdNext("listTags")
    const loading = store.getState().load()
    store.getState().reset()
    release()
    await loading
    expect(store.getState()).toMatchObject({ draft: null, usage: null, tags: null, revisions: null, error: null })
  })
})
