import { mkdir, mkdtemp, readdir, readFile, rm, truncate, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Locator, Page } from "@playwright/test"
import { expect, type RunningApp } from "./app"
import { attachmentFolder, issuePath, issueText, openPanel, pageErrors, png } from "./issue-view"
import { createIssue, createWorkspace, test as base } from "./workspace"

// Attachments against real workspaces on disk (spec 8.6, 14.4; spec 21, Phase 4).

const test = base.extend<{ sources: string }>({
  // A folder outside the workspace that the files to attach come from.
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires an object pattern as the first parameter.
  sources: async ({}, use) => {
    const directory = await mkdtemp(join(tmpdir(), "napkid-files-"))
    await use(directory)
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  },
})

const attachmentsOf = (view: Locator): Locator => view.getByRole("region", { name: "Attachments" })
const descriptionOf = (view: Locator): Locator => view.getByRole("region", { name: "Description" })
const rowsOf = (view: Locator): Locator =>
  attachmentsOf(view).getByRole("list", { name: "Attachments" }).getByRole("listitem")
const filesIn = (folder: string): Promise<string[]> =>
  readdir(attachmentFolder(folder)).then(
    (names) => names.sort(),
    () => [],
  )

/** Makes the system's file dialog answer with these files, since a test cannot click in it. */
async function fileDialogReturns(app: RunningApp, paths: readonly string[]): Promise<void> {
  await app.electron.evaluate(
    ({ dialog }, chosen) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: chosen.length === 0, filePaths: chosen })
    },
    [...paths],
  )
}

/** Records what the main process would show in the file manager, and what it asks about large files. */
async function stubSystem(app: RunningApp, largeFileAnswer: "Attach" | "Skip" = "Skip"): Promise<void> {
  await app.electron.evaluate(({ dialog, shell }, answer) => {
    const record = { shown: [] as string[], asked: [] as string[] }
    Object.assign(globalThis, { napkidSystem: record })
    shell.showItemInFolder = (path: string) => {
      record.shown.push(path)
    }
    dialog.showMessageBox = ((...parameters: unknown[]) => {
      const options = parameters.at(-1) as { message: string; detail: string; buttons: string[] }
      record.asked.push(`${options.message} ${options.detail}`)
      return Promise.resolve({ response: options.buttons.indexOf(answer), checkboxChecked: false })
    }) as typeof dialog.showMessageBox
  }, largeFileAnswer)
}

const system = (app: RunningApp): Promise<{ shown: string[]; asked: string[] }> =>
  app.electron.evaluate(
    () => (globalThis as unknown as { napkidSystem: { shown: string[]; asked: string[] } }).napkidSystem,
  )

/**
 * Drops files from disk on the issue view. The files go through a file input of the test's own, which
 * is the one way to hand the page files that have a path, as dropped files do.
 */
async function dropFromDisk(page: Page, view: Locator, paths: readonly string[]): Promise<void> {
  await page.evaluate(() => {
    const input = document.createElement("input")
    input.type = "file"
    input.multiple = true
    input.id = "napkid-test-files"
    input.hidden = true
    document.body.append(input)
  })
  await page.locator("#napkid-test-files").setInputFiles([...paths])
  await view.getByRole("article").evaluate((target) => {
    const input = document.querySelector<HTMLInputElement>("#napkid-test-files")
    const transfer = new DataTransfer()
    for (const file of input?.files ?? []) {
      transfer.items.add(file)
    }
    input?.remove()
    const over = new DragEvent("dragover", { dataTransfer: transfer, bubbles: true, cancelable: true })
    target.dispatchEvent(over)
    if (!over.defaultPrevented) {
      throw new Error("The issue view did not accept the drag.")
    }
    target.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }))
  })
}

/** Pastes image data that has no file behind it, as a screenshot in the clipboard has none. */
async function pasteImage(target: Locator, bytes: Buffer): Promise<void> {
  await target.evaluate(
    (element, data) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(data)], "image.png", { type: "image/png" }))
      // Like a real paste, the event leaves the shadow tree of the editor it happens in.
      const init = { clipboardData: transfer, bubbles: true, cancelable: true, composed: true }
      element.dispatchEvent(new ClipboardEvent("paste", init))
    },
    [...bytes],
  )
}

test("attaches files from the dialog, by drop, and by paste; references are relative and the image comes from the app's own protocol", async ({
  launch,
  folder,
  sources,
}) => {
  const app = await launch()
  const { page } = app
  const errors = pageErrors(page)
  const requests: string[] = []
  page.on("request", (request) => requests.push(request.url()))
  await createWorkspace(app, folder, "Attachments")
  await createIssue(page, "With files", undefined, "The description.")
  await stubSystem(app)
  const image = png()
  await writeFile(join(sources, "photo.png"), image)
  await writeFile(join(sources, "notes on (1).txt"), "Some notes.\n")
  await writeFile(join(sources, "report.pdf"), "%PDF-1.4 not really\n")
  const view = await openPanel(page)
  await expect(attachmentsOf(view).getByText(/^No attachments\./)).toBeVisible()

  // 1. The file dialog. The files are copied at once; the references are unsaved text.
  await fileDialogReturns(app, [join(sources, "photo.png"), join(sources, "notes on (1).txt")])
  await attachmentsOf(view).getByRole("button", { name: "Add files" }).click()
  await expect(rowsOf(view)).toHaveCount(2)
  expect(await filesIn(folder)).toEqual(["notes on (1).txt", "photo.png"])
  expect(await readFile(join(attachmentFolder(folder), "photo.png"))).toEqual(image)
  const editor = descriptionOf(view).getByRole("textbox", { name: "Description" })
  await expect(editor).toContainText("![photo](attachments/000001/photo.png)")
  await expect(editor).toContainText("[notes on (1).txt](attachments/000001/notes%20on%20%281%29.txt)")
  expect(await issueText(folder)).not.toContain("attachments/")

  await descriptionOf(view).getByRole("button", { name: "Save" }).click()
  await expect(descriptionOf(view).getByRole("radio", { name: "Preview" })).toBeChecked()
  const saved = await issueText(folder)
  expect(saved).toContain(
    "The description.\n\n![photo](attachments/000001/photo.png)\n[notes on (1).txt](attachments/000001/notes%20on%20%281%29.txt)\n",
  )
  // Nothing in the file says where the workspace is, or how the app shows the image.
  expect(saved).not.toContain(folder)
  expect(saved).not.toContain(sources)
  expect(saved).not.toContain("napkid://")
  await expect(rowsOf(view).filter({ hasText: "Not referenced" })).toHaveCount(0)

  // The image is shown, served by the app itself. The other file is a link that shows it in the file manager.
  const shown = descriptionOf(view).getByRole("img", { name: "photo" })
  await expect(shown).toBeVisible()
  await expect.poll(() => shown.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1)
  expect(await shown.getAttribute("src")).toMatch(/^napkid:\/\/attachments\/[^/]+\/1\/photo\.png$/)
  await descriptionOf(view).getByRole("link", { name: "notes on (1).txt" }).click()
  await expect.poll(async () => (await system(app)).shown).toEqual([join(attachmentFolder(folder), "notes on (1).txt")])

  // 2. A drop on the issue view. A file with a name that is taken gets a number; nothing is replaced.
  await writeFile(join(sources, "photo.png"), Buffer.concat([image, Buffer.from("another")]))
  await dropFromDisk(page, view, [join(sources, "report.pdf"), join(sources, "photo.png")])
  await expect(rowsOf(view)).toHaveCount(4)
  expect(await filesIn(folder)).toEqual(["notes on (1).txt", "photo-2.png", "photo.png", "report.pdf"])
  expect(await readFile(join(attachmentFolder(folder), "photo.png"))).toEqual(image)
  await expect(editor).toContainText("[report.pdf](attachments/000001/report.pdf)")
  await expect(editor).toContainText("![photo-2](attachments/000001/photo-2.png)")

  // 3. An image pasted into the editor is stored under the time it was pasted at.
  await pasteImage(editor, image)
  await expect(rowsOf(view)).toHaveCount(5)
  const pasted = (await filesIn(folder)).find((name) => name.startsWith("pasted-"))
  expect(pasted).toMatch(/^pasted-\d{8}-\d{6}\.png$/)
  await expect(editor).toContainText(`![${pasted?.replace(".png", "")}](attachments/000001/${pasted})`)
  expect(await readFile(join(attachmentFolder(folder), pasted ?? ""))).toEqual(image)

  await descriptionOf(view).getByRole("button", { name: "Save" }).click()
  await expect(descriptionOf(view).getByRole("img")).toHaveCount(3)
  await expect(rowsOf(view).filter({ hasText: "Not referenced" })).toHaveCount(0)

  // Nothing was asked of any other place, and the content policy had nothing to refuse.
  expect(requests.filter((url) => !url.startsWith("napkid://"))).toEqual([])
  expect(errors).toEqual([])
})

test("asks before it copies a file of more than 100 MB, and copies nothing when the answer is no", async ({
  launch,
  folder,
  sources,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Large files")
  await createIssue(page, "With a large file")
  await stubSystem(app, "Skip")
  // A file of that length that takes no room on disk.
  const large = join(sources, "recording.bin")
  await writeFile(large, "")
  await truncate(large, 100 * 1024 * 1024 + 1)
  await writeFile(join(sources, "small.txt"), "Small.\n")
  const view = await openPanel(page)

  await fileDialogReturns(app, [large, join(sources, "small.txt")])
  await attachmentsOf(view).getByRole("button", { name: "Add files" }).click()

  await expect(rowsOf(view)).toHaveCount(1)
  expect((await system(app)).asked).toEqual([
    'Attach "recording.bin"? The file is 100 MB. It will be copied into the workspace.',
  ])
  expect(await filesIn(folder)).toEqual(["small.txt"])
  const editor = descriptionOf(view).getByRole("textbox", { name: "Description" })
  await expect(editor).toContainText("[small.txt](attachments/000001/small.txt)")
  await expect(editor).not.toContainText("recording")
  await descriptionOf(view).getByRole("button", { name: "Save" }).click()
  // Back in Preview: the app has the answer to the save, not only the file.
  await expect(descriptionOf(view).getByRole("radio", { name: "Preview" })).toBeChecked()
  expect(await issueText(folder)).toContain("[small.txt](attachments/000001/small.txt)\n")
  expect(await issueText(folder)).not.toContain("recording")
})

test("deletes an attachment only after a yes; a reference to a file that is gone is a Warning, here and on the board", async ({
  launch,
  folder,
  sources,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Missing files")
  await createIssue(page, "Loses a file")
  await stubSystem(app)
  await writeFile(join(sources, "photo.png"), png())
  await fileDialogReturns(app, [join(sources, "photo.png")])
  const view = await openPanel(page)
  await attachmentsOf(view).getByRole("button", { name: "Add files" }).click()
  await descriptionOf(view).getByRole("button", { name: "Save" }).click()
  await expect(descriptionOf(view).getByRole("img", { name: "photo" })).toBeVisible()
  const card = page.getByRole("button", { name: /^Issue 1:/ })
  await expect(card).not.toContainText("Warning")
  const saved = await issueText(folder)

  // The file manager is shown the file itself, by a path the page never sees.
  await attachmentsOf(view).getByRole("button", { name: "Show photo.png in the file manager" }).click()
  await expect.poll(async () => (await system(app)).shown).toEqual([join(attachmentFolder(folder), "photo.png")])

  await attachmentsOf(view).getByRole("button", { name: "Delete photo.png" }).click()
  const question = page.getByRole("dialog", { name: "Delete attachment" })
  await expect(question).toContainText("removed from the workspace for good")
  await expect(question).toContainText("The text of the issue still refers to it.")
  await question.getByRole("button", { name: "Cancel" }).click()
  expect(await filesIn(folder)).toEqual(["photo.png"])

  await attachmentsOf(view).getByRole("button", { name: "Delete photo.png" }).click()
  await page.getByRole("dialog", { name: "Delete attachment" }).getByRole("button", { name: "Delete" }).click()

  await expect(attachmentsOf(view).getByText(/^No attachments\./)).toBeVisible()
  expect(await filesIn(folder)).toEqual([])
  // Deleting the file is not an edit of the text.
  expect(await issueText(folder)).toBe(saved)
  await expect(descriptionOf(view).getByRole("img")).toHaveCount(0)
  await expect(descriptionOf(view)).toContainText("the file is missing")
  const warning = 'The text refers to the attachment "photo.png", which is not in the attachment folder.'
  await expect(view.getByRole("list", { name: "Warnings" })).toContainText(warning)
  await expect(card).toContainText("Warning")

  // Another program puts the file back: at the next look the Warning is gone and the image is shown.
  await mkdir(attachmentFolder(folder), { recursive: true })
  await writeFile(join(attachmentFolder(folder), "photo.png"), png())
  await page.getByRole("button", { name: "Refresh" }).click()
  await expect(card).not.toContainText("Warning")
  await expect(descriptionOf(view).getByRole("img", { name: "photo" })).toBeVisible()
  await expect(view.getByRole("list", { name: "Warnings" })).toHaveCount(0)
})

test("INV-11: the attachment protocol serves images of the open workspace and nothing else", async ({
  launch,
  folder,
  sources,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Protocol")
  await createIssue(page, "With an image")
  await writeFile(join(sources, "photo.png"), png())
  await writeFile(join(sources, "page.html"), "<script>window.napkidRan = true</script>")
  await writeFile(join(sources, "drawing.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  await fileDialogReturns(
    app,
    ["photo.png", "page.html", "drawing.svg"].map((name) => join(sources, name)),
  )
  const view = await openPanel(page)
  await attachmentsOf(view).getByRole("button", { name: "Add files" }).click()
  await expect(rowsOf(view)).toHaveCount(3)
  await descriptionOf(view).getByRole("button", { name: "Save" }).click()
  const shown = descriptionOf(view).getByRole("img", { name: "photo" })
  await expect(shown).toBeVisible()
  const address = (await shown.getAttribute("src")) ?? ""
  const base = address.slice(0, address.lastIndexOf("/1/"))
  await writeFile(join(folder, "secret.png"), png())

  // Asked from the main process, where no content policy stands in the way of the request.
  const answers = await app.electron.evaluate(
    async ({ net }, urls) => {
      const results: Array<{ status: number; type: string | null; sniff: string | null; policy: string | null }> = []
      for (const url of urls) {
        const response = await net.fetch(url)
        results.push({
          status: response.status,
          type: response.headers.get("content-type"),
          sniff: response.headers.get("x-content-type-options"),
          policy: response.headers.get("content-security-policy"),
        })
      }
      return results
    },
    [
      address,
      `${base}/1/page.html`,
      `${base}/1/drawing.svg`,
      `${base}/1/missing.png`,
      `${base}/2/photo.png`,
      `${base}/1/..%2F..%2Fsecret.png`,
      `${base}/1/%2e%2e/%2e%2e/secret.png`,
      `${base.replace(/[^/]+$/, "another-workspace")}/1/photo.png`,
      `${address}?download=1`,
    ],
  )

  expect(answers[0]).toEqual({
    status: 200,
    type: "image/png",
    sniff: "nosniff",
    policy: "default-src 'none'; sandbox",
  })
  // A drawing is an image too, and comes with the same policy, which allows it nothing as a page.
  expect(answers[2]).toEqual({
    status: 200,
    type: "image/svg+xml",
    sniff: "nosniff",
    policy: "default-src 'none'; sandbox",
  })
  expect(answers.map((answer) => answer.status)).toEqual([200, 404, 200, 404, 404, 404, 404, 404, 404])
  // The page is a link in the text, never content of the page.
  await expect(descriptionOf(view).getByRole("img")).toHaveCount(2)
  expect(await page.evaluate(() => "napkidRan" in window)).toBe(false)
})

/** A drawing with everything in it that could run, load, or lead somewhere, if anything in a drawing could. */
const HOSTILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"
  onload="top.napkidSvgRan = 'onload'">
  <script>
    globalThis.napkidSvgRan = "script"
    try { top.napkidSvgRan = "script" } catch (error) {}
    fetch("https://napkid.invalid/from-script")
  </script>
  <script href="https://napkid.invalid/remote.js"></script>
  <style>@import url("https://napkid.invalid/remote.css"); .mark { fill: rgb(200, 0, 0) }</style>
  <rect class="mark" width="120" height="80"/>
  <image href="https://napkid.invalid/remote.png" width="20" height="20"/>
  <use href="https://napkid.invalid/remote.svg#shape"/>
  <foreignObject width="120" height="80">
    <body xmlns="http://www.w3.org/1999/xhtml">
      <img src="https://napkid.invalid/in-html.png" onerror="top.napkidSvgRan = 'onerror'"/>
      <script>top.napkidSvgRan = "foreign"</script>
      <iframe src="https://napkid.invalid/frame.html"></iframe>
    </body>
  </foreignObject>
  <a href="javascript:top.napkidSvgRan = 'link'"><rect width="120" height="80" fill-opacity="0"/></a>
  <set attributeName="onclick" to="top.napkidSvgRan = 'set'"/>
</svg>
`

/** One rectangle of one color, written in one of two ways that draw the same picture. */
const rectangle = (color: string, how: "style" | "attribute"): string =>
  how === "style"
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><style>.mark { fill: ${color} }</style><rect class="mark" width="60" height="40"/></svg>\n`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect fill="${color}" width="60" height="40"/></svg>\n`

test("INV-11: an SVG attachment is shown as a picture, and nothing in it runs, loads, or leads anywhere", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Drawings")
  await mkdir(attachmentFolder(folder, 7), { recursive: true })
  await writeFile(join(attachmentFolder(folder, 7), "hostile.svg"), HOSTILE_SVG)
  await writeFile(join(attachmentFolder(folder, 7), "styled.svg"), rectangle("rgb(0, 120, 200)", "style"))
  await writeFile(join(attachmentFolder(folder, 7), "plain.svg"), rectangle("rgb(0, 120, 200)", "attribute"))
  await writeFile(join(attachmentFolder(folder, 7), "other.svg"), rectangle("rgb(200, 120, 0)", "attribute"))
  await writeFile(
    issuePath(folder, 7),
    [
      '---\nid: 7\ntitle: With drawings\nstatus: todo\nrank: "V"\n---\n',
      "![Hostile](attachments/000007/hostile.svg)",
      "![Styled](attachments/000007/styled.svg)",
      "![Plain](attachments/000007/plain.svg)",
      "![Other](attachments/000007/other.svg)\n",
    ].join("\n\n"),
  )
  const errors = pageErrors(page)
  const view = await openPanel(page, 7)
  const picture = (name: string) => descriptionOf(view).getByRole("img", { name })
  const drawn = (name: string) =>
    picture(name).evaluate(
      (image: HTMLImageElement) => `${image.complete} ${image.naturalWidth}x${image.naturalHeight}`,
    )

  // It is an image like a photograph: loaded, of its own size, and no warning about it.
  await expect(picture("Hostile")).toBeVisible()
  await expect.poll(() => drawn("Hostile")).toBe("true 120x80")
  expect(await picture("Hostile").evaluate((image) => image.tagName)).toBe("IMG")
  await expect(page.getByRole("button", { name: /^Issue 7:/ })).not.toContainText("Warning")

  // What it draws with its own style sheet is drawn: the policy that goes with the file does not get
  // in the way of the picture. Two ways to write one rectangle look the same, and another color does not.
  await expect.poll(() => drawn("Styled")).toBe("true 60x40")
  await expect.poll(() => drawn("Other")).toBe("true 60x40")
  // Compared in the middle: the edges of a picture depend on where on the page it happens to sit.
  const middle = async (name: string) => {
    await picture(name).scrollIntoViewIfNeeded()
    const box = await picture(name).boundingBox()
    if (box === null) {
      throw new Error(`${name} is not on the page.`)
    }
    return page.screenshot({ clip: { x: Math.round(box.x) + 22, y: Math.round(box.y) + 12, width: 16, height: 16 } })
  }
  const [styled, plain, other] = [await middle("Styled"), await middle("Plain"), await middle("Other")]
  expect(styled.equals(plain)).toBe(true)
  expect(styled.equals(other)).toBe(false)

  // Nothing in it ran, when it was drawn or when it was clicked where its link is.
  await picture("Hostile").click()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => "napkidSvgRan" in window)).toBe(false)
  expect(await app.electron.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(1)
  // Showing it reported nothing either: the runtime does not even try what the drawing asks for.
  expect(errors).toEqual([])

  // The page cannot have the file as anything but an image: not as a frame, an object, or data to read.
  const address = (await picture("Hostile").getAttribute("src")) ?? ""
  const attempts = await page.evaluate(async (url) => {
    const blocked: string[] = []
    document.addEventListener("securitypolicyviolation", (event) => blocked.push(event.effectiveDirective))
    const frame = document.createElement("iframe")
    frame.src = url
    const object = document.createElement("object")
    object.type = "image/svg+xml"
    object.data = url
    const embed = document.createElement("embed")
    embed.src = url
    document.body.append(frame, object, embed)
    const fetched = await fetch(url).then(
      () => "loaded",
      () => "failed",
    )
    await new Promise((resolve) => setTimeout(resolve, 300))
    return { fetched, blocked: [...new Set(blocked)].sort(), ran: "napkidSvgRan" in window }
  }, address)
  expect(attempts).toEqual({ fetched: "failed", blocked: ["connect-src", "frame-src", "object-src"], ran: false })

  // And if it ever were opened by itself, what comes with it forbids script and everything else.
  const answer = await app.electron.evaluate(async ({ net }, url) => {
    const response = await net.fetch(url)
    return {
      status: response.status,
      type: response.headers.get("content-type"),
      sniff: response.headers.get("x-content-type-options"),
      policy: response.headers.get("content-security-policy"),
    }
  }, address)
  expect(answer).toEqual({
    status: 200,
    type: "image/svg+xml",
    sniff: "nosniff",
    policy: "default-src 'none'; sandbox",
  })

  // The control. Opened as a page of its own, in a session that stops nothing, a drawing does run
  // its script: what was seen above is the image element at work, not a drawing with nothing in it.
  const alone = await app.electron.evaluate(async ({ BrowserWindow }, drawing) => {
    const control = new BrowserWindow({ show: false, webPreferences: { partition: "control", sandbox: true } })
    try {
      await control.loadURL(`data:image/svg+xml;base64,${Buffer.from(drawing).toString("base64")}`)
      const ran: unknown = await control.webContents.executeJavaScript("globalThis.napkidSvgRan ?? null")
      return ran
    } finally {
      control.destroy()
    }
  }, '<svg xmlns="http://www.w3.org/2000/svg"><script>globalThis.napkidSvgRan = "script"</script></svg>')
  expect(alone).toBe("script")

  // Last, because the test driver keeps waiting for a navigation that the app has cancelled.
  const navigation = app.electron.evaluate(
    ({ BrowserWindow }) =>
      new Promise<boolean>((resolve) => {
        BrowserWindow.getAllWindows()[0]?.webContents.once("will-navigate", (event) => resolve(event.defaultPrevented))
      }),
  )
  await page.evaluate((url) => {
    window.location.href = url
  }, address)
  expect(await navigation).toBe(true)
  expect(
    await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getURL()),
  ).toBe("napkid://app/index.html")
})

test("a hand-written issue that refers to a missing attachment gets a Warning when the workspace is opened", async ({
  launch,
  folder,
}) => {
  const app = await launch()
  const { page } = app
  await createWorkspace(app, folder, "Hand-written")
  await mkdir(attachmentFolder(folder, 7), { recursive: true })
  await writeFile(join(attachmentFolder(folder, 7), "there.png"), png())
  await writeFile(
    issuePath(folder, 7),
    "---\nid: 7\ntitle: Written by hand\nstatus: todo\n---\n\n![There](attachments/000007/there.png)\n\n[Gone](attachments/000007/gone.pdf)\n",
  )

  const card = page.getByRole("button", { name: /^Issue 7:/ })
  await expect(card).toContainText("Warning")
  const view = await openPanel(page, 7)
  await expect(view.getByRole("list", { name: "Warnings" })).toContainText(
    'The text refers to the attachment "gone.pdf", which is not in the attachment folder.',
  )
  await expect(descriptionOf(view).getByRole("img", { name: "There" })).toBeVisible()
  await expect(rowsOf(view)).toHaveCount(1)
})
