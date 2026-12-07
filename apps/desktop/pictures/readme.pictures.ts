import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { expect } from "@playwright/test"
import { openPanel } from "../e2e/issue-view"
import { createWorkspace, test } from "../e2e/workspace"

// The two pictures of the README (spec 20.1): the board of a made-up workspace with one issue open
// beside it, in the light and in the dark theme. `pnpm pictures` runs this. It tests nothing.

const PICTURES = join(import.meta.dirname, "..", "..", "..", ".github", "images")

// GitHub lays the README out narrower than this, so the text of the picture stays readable there.
const WIDTH = 1240
// Ends under the description of the open issue, before the next part of it begins.
const HEIGHT = 690
const OPEN_ISSUE = 4

interface Sample {
  readonly title: string
  readonly status: string
  readonly priority?: string
  readonly tags?: readonly string[]
  readonly due?: string
  readonly description?: string
}

const PRICING = [
  "Three plans in one table, and an answer to the five questions that support hears most.",
  "",
  "- [x] Collect the questions from support",
  "- [x] Draft the table",
  "- [ ] Legal reads the small print",
  "- [ ] Translate",
  "",
  "The draft is in `content/pricing.md`.",
].join("\n")

/** In the order of their numbers: the fourth is the one that is opened. */
const SAMPLES: readonly Sample[] = [
  { title: "Collect customer quotes for the home page", status: "backlog", priority: "low", tags: ["content"] },
  { title: "Newsletter signup form", status: "backlog", tags: ["feature"] },
  { title: "Dark mode", status: "backlog", priority: "low", tags: ["design"] },
  {
    title: "Write the pricing page",
    status: "todo",
    priority: "high",
    tags: ["content"],
    due: "2026-12-18",
    description: PRICING,
  },
  { title: "Redirects from the old addresses", status: "todo", priority: "medium", tags: ["infrastructure"] },
  { title: "New navigation and footer", status: "in-progress", priority: "high", tags: ["design", "accessibility"] },
  { title: "Move the images to the new host", status: "in-progress", priority: "medium", tags: ["infrastructure"] },
  { title: "Accessibility pass on the forms", status: "in-review", priority: "medium", tags: ["accessibility"] },
  { title: "Pick a static site generator", status: "done", tags: ["infrastructure"] },
  { title: "Set up the staging site", status: "done", tags: ["infrastructure"] },
  { title: "Content inventory", status: "done", tags: ["content"] },
]

/** The times are fixed, so that a picture changes only when the app looks different. */
function issueText(id: number, sample: Sample): string {
  const lines = [
    "---",
    `id: ${id}`,
    `title: "${sample.title}"`,
    `status: ${sample.status}`,
    `rank: "V${id.toString(36).padStart(5, "0")}"`,
  ]
  if (sample.priority !== undefined) {
    lines.push(`priority: ${sample.priority}`)
  }
  if (sample.due !== undefined) {
    lines.push(`due_date: ${sample.due}`)
  }
  if (sample.tags !== undefined) {
    lines.push("tags:", ...sample.tags.map((tag) => `  - ${tag}`))
  }
  lines.push('created_at: "2026-12-01T09:00:00Z"', 'updated_at: "2026-12-04T09:00:00Z"')
  if (sample.status === "done") {
    lines.push('completed_at: "2026-12-04T09:00:00Z"')
  }
  lines.push(
    "---",
    "",
    "## Description",
    "",
    "<!-- napkid:description:start -->",
    "",
    sample.description ?? "",
    "",
    "<!-- napkid:description:end -->",
    "",
    "## Updates",
    "",
    "<!-- napkid:updates:start -->",
    "",
    "<!-- napkid:updates:end -->",
    "",
  )
  return lines.join("\n")
}

test("takes the pictures of the README", async ({ launch, folder }) => {
  // The app shows a time in the zone of the machine, which moves by an hour between summer and
  // winter. The app that is started here takes the zone from this process.
  process.env.TZ = "UTC"
  const app = await launch()
  const { page } = app
  const workspace = join(folder, "website-relaunch")
  await mkdir(workspace)
  await createWorkspace(app, workspace, "Website relaunch")
  await page.getByRole("button", { name: "Close workspace" }).click()
  await expect(page.getByRole("button", { name: "Create workspace" })).toBeVisible()

  // Written as another program would write them, while the workspace is closed.
  await Promise.all(
    SAMPLES.map((sample, index) =>
      writeFile(join(workspace, `${String(index + 1).padStart(6, "0")}.md`), issueText(index + 1, sample)),
    ),
  )
  await page
    .getByRole("navigation", { name: "Recent workspaces" })
    .getByRole("button", { name: /^Website relaunch/ })
    .click()
  await expect(page.getByRole("button", { name: /^Issue \d+:/ })).toHaveCount(SAMPLES.length)

  await app.electron.evaluate(
    ({ BrowserWindow }, size) => {
      const [window] = BrowserWindow.getAllWindows()
      window?.setContentSize(size.width, size.height)
    },
    { width: WIDTH, height: HEIGHT },
  )
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([WIDTH, HEIGHT])
  expect(
    await page.evaluate(() => devicePixelRatio),
    "The pictures are taken at two pixels for each point, which this display does not have.",
  ).toBe(2)

  await openPanel(page, OPEN_ISSUE)
  // Nothing is under the pointer or has the focus, so that no card or button is marked.
  await page.mouse.move(2, 2)
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  })

  await mkdir(PICTURES, { recursive: true })
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await expect
      .poll(() => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches))
      .toBe(scheme === "dark")
    await page.screenshot({ path: join(PICTURES, `board-${scheme}.png`), animations: "disabled", caret: "hide" })
  }
})
