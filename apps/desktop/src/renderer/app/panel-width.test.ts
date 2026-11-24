import { PANEL_WIDTH_MAX } from "@napkid/contracts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createUiStore, PANEL_DEFAULT_WIDTH } from "@/stores/ui-store"
import { createFakeApi } from "@/test/fake-api"
import { PANEL_WIDTH_DELAY_MS, rememberPanelWidth } from "./panel-width"

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

/** Lets the answers of the fake main process arrive. */
const settled = () => vi.advanceTimersByTimeAsync(0)
const widths = (fake: ReturnType<typeof createFakeApi>) =>
  fake.setPreferenceRequests.flatMap((request) => (request.key === "panelWidth" ? [request.value] : []))

describe("the width of the side panel across runs (spec 12.13)", () => {
  it("puts the width of the last run in place, and writes nothing for that", async () => {
    const fake = createFakeApi({ panelWidth: 640 })
    const ui = createUiStore()
    expect(ui.getState().panelWidth).toBe(PANEL_DEFAULT_WIDTH)
    const end = rememberPanelWidth(fake.api, ui)
    await settled()
    expect(ui.getState().panelWidth).toBe(640)
    await vi.advanceTimersByTimeAsync(PANEL_WIDTH_DELAY_MS * 2)
    expect(widths(fake)).toEqual([])
    end()
  })

  it("leaves the default in place when the user never gave the panel a width", async () => {
    const fake = createFakeApi()
    const ui = createUiStore()
    const end = rememberPanelWidth(fake.api, ui)
    await settled()
    await vi.advanceTimersByTimeAsync(PANEL_WIDTH_DELAY_MS * 2)
    expect(ui.getState().panelWidth).toBe(PANEL_DEFAULT_WIDTH)
    expect(widths(fake)).toEqual([])
    end()
  })

  it("writes a new width once, a moment after the user stopped changing it", async () => {
    const fake = createFakeApi({ panelWidth: 640 })
    const ui = createUiStore()
    const end = rememberPanelWidth(fake.api, ui)
    await settled()

    // A drag is many widths. Only the one it ends on is written.
    for (const width of [650, 700, 760, 800]) {
      ui.getState().setPanelWidth(width)
      await vi.advanceTimersByTimeAsync(PANEL_WIDTH_DELAY_MS - 100)
    }
    expect(widths(fake)).toEqual([])
    await vi.advanceTimersByTimeAsync(100)
    expect(widths(fake)).toEqual([800])

    // Something else in that store changes: the width is not written again.
    ui.getState().openPanel(1)
    await vi.advanceTimersByTimeAsync(PANEL_WIDTH_DELAY_MS * 2)
    expect(widths(fake)).toEqual([800])

    // Back to what is stored before the moment is over: nothing to write.
    ui.getState().setPanelWidth(900)
    ui.getState().setPanelWidth(800)
    await vi.advanceTimersByTimeAsync(PANEL_WIDTH_DELAY_MS * 2)
    expect(widths(fake)).toEqual([800])
    end()
  })

  it("never asks for a width that the main process would refuse", async () => {
    const fake = createFakeApi()
    const ui = createUiStore()
    const end = rememberPanelWidth(fake.api, ui)
    await settled()
    ui.getState().setPanelWidth(PANEL_WIDTH_MAX + 500)
    await vi.advanceTimersByTimeAsync(PANEL_WIDTH_DELAY_MS)
    expect(widths(fake)).toEqual([PANEL_WIDTH_MAX])
    end()
  })

  it("writes nothing after it was ended, and does not move the panel for an answer that comes late", async () => {
    const fake = createFakeApi({ panelWidth: 640 })
    const ui = createUiStore()
    const end = rememberPanelWidth(fake.api, ui)
    end()
    await settled()
    expect(ui.getState().panelWidth).toBe(PANEL_DEFAULT_WIDTH)

    const again = rememberPanelWidth(fake.api, ui)
    await settled()
    ui.getState().setPanelWidth(700)
    again()
    await vi.advanceTimersByTimeAsync(PANEL_WIDTH_DELAY_MS * 2)
    expect(widths(fake)).toEqual([])
  })
})
