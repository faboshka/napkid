import { mkdir, writeFile } from "node:fs/promises"
import { cpus, totalmem } from "node:os"
import { dirname, join } from "node:path"
import type { Page } from "@playwright/test"
import { expect, type RunningApp } from "../e2e/app"
import { createIssue, createWorkspace, test } from "../e2e/workspace"

// The performance smoke test (spec section 15): it generates the reference workspace, measures, and
// reports. The numbers inform decisions. Nothing here fails because something was slow.

const SMALL = 200
const ACTIVE = 2000
const ARCHIVED = 10_000
const STATUSES = ["backlog", "todo", "in-progress", "in-review", "done"] as const

/** About 3.5 KB of plain text, so that an issue file comes to about 4 KB as the spec assumes. */
const PARAGRAPH =
  "The export writes every issue of the workspace with its attachments and its configuration, in the order of the board, and leaves out what is in the trash. "
const DESCRIPTION = Array.from({ length: 22 }, (_unused, index) => `${index + 1}. ${PARAGRAPH}`).join("\n\n")

function issueText(id: number, status: string, lifecycle = ""): string {
  const completed = status === "done" ? 'completed_at: "2026-11-20T09:00:00Z"\n' : ""
  return [
    "---",
    `id: ${id}`,
    `title: "Reference issue ${id}"`,
    `status: ${status}`,
    `rank: "V${id.toString(36).padStart(5, "0")}"`,
    `priority: ${["low", "medium", "high"][id % 3]}`,
    "tags:",
    `  - area-${id % 12}`,
    `  - kind-${id % 5}`,
    'created_at: "2026-11-01T09:00:00Z"',
    'updated_at: "2026-11-20T09:00:00Z"',
    `${completed}${lifecycle}---`,
    "",
    "## Description",
    "",
    "<!-- napkid:description:start -->",
    "",
    DESCRIPTION,
    "",
    "<!-- napkid:description:end -->",
    "",
    "## Updates",
    "",
    "<!-- napkid:updates:start -->",
    "",
    "<!-- napkid:updates:end -->",
    "",
  ].join("\n")
}

const fileName = (id: number): string => `${String(id).padStart(6, "0")}.md`

/** Writes issue files the way another program would, many at a time. */
async function generate(folder: string, active: number, archived: number): Promise<void> {
  const archive = join(folder, ".napkid", "archive")
  await mkdir(archive, { recursive: true })
  const writes: Array<() => Promise<void>> = []
  for (let id = 1; id <= active; id += 1) {
    writes.push(() => writeFile(join(folder, fileName(id)), issueText(id, STATUSES[id % STATUSES.length] ?? "todo")))
  }
  for (let id = active + 1; id <= active + archived; id += 1) {
    writes.push(() =>
      writeFile(join(archive, fileName(id)), issueText(id, "done", 'archived_at: "2026-11-21T09:00:00Z"\n')),
    )
  }
  for (let start = 0; start < writes.length; start += 64) {
    await Promise.all(writes.slice(start, start + 64).map((write) => write()))
  }
}

interface Measure {
  readonly what: string
  readonly milliseconds: number
  /** The target of spec section 15, where it names one. */
  readonly target: number | null
  readonly note: string
}

const measures: Measure[] = []
const record = (what: string, milliseconds: number, target: number | null, note = ""): void => {
  measures.push({ what, milliseconds: Math.round(milliseconds), target, note })
  // Said at once as well: a run that stops half-way has still measured what came before.
  console.log(`${what}: ${Math.round(milliseconds)} ms${note === "" ? "" : ` (${note})`}`)
}

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const highest = (values: readonly number[]): number => Math.max(...values)

/** How many elements a path expression finds. The policy of the page allows this, and no evaluated text. */
const CARDS = 'count(//li[starts-with(@aria-label, "Issue ")])'

/**
 * Times something in the page from a click to the frame that shows a number of elements, with the
 * clock of the page: the delays of the test driver are not in it.
 */
async function fromClickToShown(
  page: Page,
  counting: string,
  wanted: { least: number; most: number },
  click: () => Promise<void>,
): Promise<number> {
  await page.evaluate(
    ({ counting: expression, least, most }) => {
      const marks = { clicked: 0, shown: 0 }
      Object.assign(globalThis, { napkidPerf: marks })
      document.addEventListener(
        "click",
        () => {
          marks.clicked = performance.now()
        },
        { capture: true, once: true },
      )
      const observer = new MutationObserver(() => {
        const found = document.evaluate(expression, document, null, XPathResult.NUMBER_TYPE, null).numberValue
        if (marks.clicked > 0 && found >= least && found <= most) {
          observer.disconnect()
          // The frame after the one that put them into the page: they are on screen then.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              marks.shown = performance.now()
            }),
          )
        }
      })
      observer.observe(document.body, { childList: true, subtree: true, attributes: true })
    },
    { counting, ...wanted },
  )
  await click()
  const read = () =>
    page.evaluate(() => (globalThis as unknown as { napkidPerf: { clicked: number; shown: number } }).napkidPerf)
  await expect.poll(async () => (await read()).shown).toBeGreaterThan(0)
  const marks = await read()
  return marks.shown - marks.clicked
}

async function openFromRecent(app: RunningApp, name: string, cards: number): Promise<number> {
  const entry = app.page.getByRole("navigation", { name: "Recent workspaces" }).getByRole("button", {
    name: new RegExp(`^${name}`),
  })
  return fromClickToShown(app.page, CARDS, { least: cards, most: cards }, () => entry.click())
}

async function closeWorkspace(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Close workspace" }).click()
  await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible()
}

test("measures the reference workspace of spec section 15 and reports the numbers", async ({ launch, folder }) => {
  const app = await launch()
  const { page } = app
  const small = join(folder, "small")
  const reference = join(folder, "reference")
  await mkdir(small)
  await mkdir(reference)

  // 200 active issues.
  await createWorkspace(app, small, "Small")
  await closeWorkspace(page)
  await generate(small, SMALL, 0)
  const smallCold = await openFromRecent(app, "Small", SMALL)
  await closeWorkspace(page)
  const smallAgain = await openFromRecent(app, "Small", SMALL)
  record(`Open a workspace of ${SMALL} active issues, to the board on screen`, smallCold, 500, "first time")
  record(`Open a workspace of ${SMALL} active issues, to the board on screen`, smallAgain, 500, "again")
  await closeWorkspace(page)

  // The reference workspace: 2,000 active and 10,000 archived issues of about 4 KB each.
  await createWorkspace(app, reference, "Reference")
  await closeWorkspace(page)
  const started = Date.now()
  await generate(reference, ACTIVE, ARCHIVED)
  record(
    `Writing the ${ACTIVE + ARCHIVED} files of the reference workspace (the test, not the app)`,
    Date.now() - started,
    null,
  )
  const cold = await openFromRecent(app, "Reference", ACTIVE)
  await closeWorkspace(page)
  const again = await openFromRecent(app, "Reference", ACTIVE)
  record(
    `Open the reference workspace (${ACTIVE} active, ${ARCHIVED} archived), to the board on screen`,
    cold,
    2000,
    "first time",
  )
  record(
    `Open the reference workspace (${ACTIVE} active, ${ARCHIVED} archived), to the board on screen`,
    again,
    2000,
    "again",
  )

  // A field edit and a card move, from the call to the answer that it is on disk.
  const edits = await page.evaluate(async () => {
    const times: number[] = []
    let seen: string | null = "low"
    for (let round = 0; round < 20; round += 1) {
      const value = round % 2 === 0 ? "high" : "low"
      const before = performance.now()
      const result = await window.napkid.issues.applyChange({ id: 3, change: { type: "set-priority", value, seen } })
      times.push(performance.now() - before)
      if (!result.ok) {
        throw new Error(result.error.message)
      }
      seen = value
    }
    return times
  })
  record("Field edit, from the call to the answer that it is on disk (median of 20)", median(edits), 150)
  record("Field edit, the slowest of 20", highest(edits), 150)

  const moves = await page.evaluate(async () => {
    const times: number[] = []
    const columns = ["todo", "in-progress"]
    let status = "in-review"
    for (let round = 0; round < 20; round += 1) {
      const issues = await window.napkid.issues.listActive()
      if (!issues.ok) {
        throw new Error(issues.error.message)
      }
      const moving = issues.data.find((issue) => issue.id === 8)
      const to = columns[round % 2] ?? "todo"
      const first = issues.data.find((issue) => issue.status === to)
      const before = performance.now()
      const result = await window.napkid.issues.move({
        id: 8,
        target: {
          status: to,
          previousId: null,
          nextId: first?.id ?? null,
          seen: { status, rank: moving?.rank ?? null },
        },
      })
      times.push(performance.now() - before)
      if (!result.ok) {
        throw new Error(result.error.message)
      }
      status = to
    }
    return times
  })
  record("Card move to the top of another column, to the answer that it is on disk (median of 20)", median(moves), 150)
  record("Card move, the slowest of 20", highest(moves), 150)

  // Typing in the editor, with the reference workspace open: how long a key takes to show.
  await page.getByRole("button", { name: /^Issue 5:/ }).click()
  const panel = page.getByRole("complementary", { name: "Issue panel" })
  await panel.getByRole("radio", { name: "Write" }).click()
  await panel.getByRole("textbox", { name: "Description" }).click()
  await page.evaluate(() => {
    const durations: number[] = []
    Object.assign(globalThis, { napkidKeys: durations })
    // The threshold is part of the standard for these entries and not yet of the types that come with the compiler.
    const everyKey: PerformanceObserverInit & { durationThreshold: number } = {
      type: "event",
      durationThreshold: 16,
      buffered: false,
    }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "keydown" || entry.name === "input" || entry.name === "beforeinput") {
          durations.push(entry.duration)
        }
      }
    }).observe(everyKey)
  })
  const typed = "Typing never waits for the disk. ".repeat(10)
  const beforeTyping = Date.now()
  await page.keyboard.type(typed, { delay: 10 })
  const typingTook = Date.now() - beforeTyping
  await page.waitForTimeout(500)
  const keys = await page.evaluate(() => (globalThis as unknown as { napkidKeys: number[] }).napkidKeys)
  // Such a time runs from the key to the next picture on screen, so two frames is as good as it gets.
  record(
    `Typing ${typed.length} characters into the description, a key from press to paint (median)`,
    median(keys),
    null,
  )
  record(
    "Typing, the slowest key from press to paint",
    highest(keys),
    null,
    `${keys.filter((duration) => duration > 50).length} of ${keys.length} key events took longer than 50 ms; typing took ${typingTook} ms in all`,
  )
  await panel.getByRole("button", { name: "Cancel" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click()

  // What earlier phases left unmeasured: lists and counts over the whole archive. First the calls by
  // themselves, which is the reading of the files, then what the window makes of them.
  const calls = await page.evaluate(async () => {
    const timed = async (call: () => Promise<{ ok: boolean }>) => {
      const before = performance.now()
      const result = await call()
      if (!result.ok) {
        throw new Error("A call of the measuring failed.")
      }
      return performance.now() - before
    }
    return {
      archive: await timed(() => window.napkid.lifecycle.listArchived()),
      usage: await timed(() => window.napkid.workspace.getConfigUsage()),
      tags: await timed(() => window.napkid.tags.list()),
    }
  })
  record(`Reading the list of the ${ARCHIVED} archived issues (the call alone)`, calls.archive, null)
  record("Counting what carries which status and priority, over board and archive (the call alone)", calls.usage, null)
  record("Listing the tags, over board and archive (the call alone)", calls.tags, null)
  const archive = await fromClickToShown(
    page,
    'count(//section[.//h2[text()="Archive"]]//tbody/tr)',
    { least: 50, most: ARCHIVED },
    () => page.getByRole("button", { name: "Archive", exact: true }).click(),
  )
  record(`Archive tab with ${ARCHIVED} issues, to the list on screen`, archive, null)
  await page.getByRole("tab", { name: "Board" }).click()

  const settingsStarted = Date.now()
  await page.getByRole("button", { name: "Settings" }).click()
  await expect(page.getByText(/\d+ issues, \d+ of them archived/).first()).toBeVisible()
  record(
    "Settings, to the counts of what is in use (the whole archive is read)",
    Date.now() - settingsStarted,
    null,
    "timed by the test, less exact",
  )
  await page.getByRole("tab", { name: "Board" }).click()

  const find = page.getByRole("searchbox", { name: "Quick find" })
  const filtered = await fromClickToShown(page, CARDS, { least: 1, most: 1 }, async () => {
    await find.click()
    await page.keyboard.type("issue 1999")
  })
  record(
    `Quick find over ${ACTIVE} cards, from the first key to the one card left`,
    Math.max(filtered, 0),
    null,
    "includes the typing of 10 characters",
  )
  await find.fill("")

  // One more issue, to see that the workspace is a working one and not only a picture of one.
  await createIssue(page, "Made after the measuring")
  await expect(page.getByRole("button", { name: /^Issue 12001:/ })).toBeVisible()

  const machine = `${cpus()[0]?.model ?? "unknown processor"}, ${cpus().length} cores, ${Math.round(totalmem() / 2 ** 30)} GB, ${process.platform} ${process.arch}`
  const rows = measures.map(
    (measure) =>
      `| ${measure.what} | ${measure.milliseconds} ms | ${measure.target === null ? "-" : `${measure.target} ms`} | ${
        measure.target === null ? "-" : measure.milliseconds <= measure.target ? "within" : "OVER"
      } | ${measure.note} |`,
  )
  const report = [
    "# Performance smoke test",
    "",
    `Measured on: ${machine}.`,
    "",
    "| Measure | Measured | Target (spec 15) | | Note |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n")
  const reportPath = process.env.NAPKID_PERF_REPORT ?? join("test-results", "perf-report.md")
  await mkdir(dirname(reportPath), { recursive: true })
  await writeFile(reportPath, report)
  console.log(`\n${report}`)
})
