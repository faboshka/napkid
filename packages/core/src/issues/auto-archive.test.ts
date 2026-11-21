import { defaultWorkspaceConfig, formatTimestamp, type WorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { archiveDueAt, isDueForArchive } from "./auto-archive"

const DAY = 24 * 60 * 60 * 1000
const DONE_AT = Date.UTC(2026, 9, 1, 12, 0, 0)

const config = defaultWorkspaceConfig("Test")

function configWith(automatic: Partial<WorkspaceConfig["archiving"]["automatic"]>): WorkspaceConfig {
  return { ...config, archiving: { automatic: { ...config.archiving.automatic, ...automatic } } }
}

function fields(overrides: Partial<Parameters<typeof archiveDueAt>[0]> = {}) {
  return { status: "done", completedAt: formatTimestamp(DONE_AT), unarchivedAt: null, restoredAt: null, ...overrides }
}

describe("when a completed issue is archived automatically (spec 8.9)", () => {
  it("is due once the threshold has passed since it was completed, to the second", () => {
    expect(archiveDueAt(fields(), config)).toBe(DONE_AT + 30 * DAY)
    expect(isDueForArchive(fields(), config, DONE_AT + 30 * DAY - 1000)).toBe(false)
    expect(isDueForArchive(fields(), config, DONE_AT + 30 * DAY)).toBe(true)
    expect(isDueForArchive(fields(), config, DONE_AT + 400 * DAY)).toBe(true)
  })

  it("follows the configured number of days", () => {
    expect(archiveDueAt(fields(), configWith({ after_days: 1 }))).toBe(DONE_AT + DAY)
    expect(isDueForArchive(fields(), configWith({ after_days: 3650 }), DONE_AT + 3649 * DAY)).toBe(false)
  })

  it("is never due while automatic archiving is switched off", () => {
    expect(archiveDueAt(fields(), configWith({ enabled: false }))).toBeNull()
    expect(isDueForArchive(fields(), configWith({ enabled: false }), DONE_AT + 400 * DAY)).toBe(false)
  })

  it("needs a completed status and a completion time, both", () => {
    expect(archiveDueAt(fields({ status: "todo" }), config)).toBeNull()
    expect(archiveDueAt(fields({ completedAt: null }), config)).toBeNull()
    // A status the configuration does not have is not a completed one.
    expect(archiveDueAt(fields({ status: "shipped" }), config)).toBeNull()
  })

  it("scenario E: unarchiving or restoring starts the waiting period again, from that moment", () => {
    const unarchived = fields({ unarchivedAt: formatTimestamp(DONE_AT + 40 * DAY) })
    expect(archiveDueAt(unarchived, config)).toBe(DONE_AT + 70 * DAY)
    expect(isDueForArchive(unarchived, config, DONE_AT + 41 * DAY)).toBe(false)
    expect(isDueForArchive(unarchived, config, DONE_AT + 70 * DAY)).toBe(true)

    const restored = fields({ restoredAt: formatTimestamp(DONE_AT + 50 * DAY) })
    expect(archiveDueAt(restored, config)).toBe(DONE_AT + 80 * DAY)

    // The latest of the three counts, whichever it is.
    const both = fields({
      unarchivedAt: formatTimestamp(DONE_AT + 60 * DAY),
      restoredAt: formatTimestamp(DONE_AT + 50 * DAY),
    })
    expect(archiveDueAt(both, config)).toBe(DONE_AT + 90 * DAY)
    // An issue that was completed again after it came back waits from the completion.
    const completedLater = fields({ unarchivedAt: formatTimestamp(DONE_AT - 5 * DAY) })
    expect(archiveDueAt(completedLater, config)).toBe(DONE_AT + 30 * DAY)
  })
})
