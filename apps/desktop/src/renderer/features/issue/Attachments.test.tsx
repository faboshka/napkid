import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { editorText, editorView } from "@/test/editor"
import { createFakeApi, type FakeWorkspace, issue, update } from "@/test/fake-api"
import { formatSize } from "./Attachments"

const DESCRIPTION = "See ![the shot](attachments/000001/shot.png) and [the notes](attachments/000001/notes.txt)."

const WORKSPACE: FakeWorkspace = {
  issues: [issue(1, { title: "First" }), issue(2, { title: "Second" })],
  descriptions: { 1: DESCRIPTION, 2: "Nothing attached." },
  updates: { 1: [update("u-a", "The first update.")] },
  attachments: { 1: ["shot.png", "notes.txt", "unused.pdf"] },
}

function renderApp(workspace: FakeWorkspace = WORKSPACE) {
  const fake = createFakeApi({ workspace })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

const panel = () => screen.getByRole("complementary", { name: "Issue panel" })
const article = () => within(panel()).getByRole("article")
const section = () => within(panel()).getByRole("region", { name: "Attachments" })
const description = () => within(panel()).getByRole("region", { name: "Description" })
const rows = () => within(within(section()).getByRole("list", { name: "Attachments" })).getAllByRole("listitem")
const names = () => rows().map((row) => row.querySelector("span")?.textContent)
const question = (name: string) => screen.findByRole("dialog", { name })

/** Opens an issue in the side panel and waits until its files are listed. */
async function openPanel(user: ReturnType<typeof userEvent.setup>, id = 1) {
  await user.click(await screen.findByRole("button", { name: new RegExp(`^Issue ${id}:`) }))
  await within(panel()).findByRole("region", { name: "Attachments" })
  if (id === 1) {
    await within(section()).findByRole("list", { name: "Attachments" })
  }
}

describe("attachments of an issue (spec 8.6)", () => {
  it("lists the files of the issue with their size, and marks the ones the text does not refer to", async () => {
    const { user } = renderApp()
    await openPanel(user)

    expect(names()).toEqual(["notes.txt", "shot.png", "unused.pdf"])
    expect(rows()[0]).toHaveTextContent("9 B")
    expect(rows()[0]).not.toHaveTextContent("Not referenced")
    expect(rows()[1]).not.toHaveTextContent("Not referenced")
    expect(rows()[2]).toHaveTextContent("Not referenced")
  })

  it("says how files get in when there are none", async () => {
    const { user } = renderApp()
    await openPanel(user, 2)

    expect(
      await within(section()).findByText("No attachments. Add files here, drop them on the issue, or paste them."),
    ).toBeVisible()
  })

  it("attaches the files picked in the dialog and puts their references into the text, unsaved", async () => {
    const { fake, user } = renderApp()
    await openPanel(user, 2)

    await user.click(within(section()).getByRole("button", { name: "Add files" }))
    expect(panel().querySelector('[data-slot="markdown-editor"]')).toBeNull()

    fake.chooseFilesNext(["plan.pdf", "photo.jpg"])
    await user.click(within(section()).getByRole("button", { name: "Add files" }))

    // With no editor open the description goes into Write mode, and the references end it.
    await waitFor(() =>
      expect(editorText(description())).toBe(
        "Nothing attached.\n\n![photo](attachments/000002/photo.jpg)\n[plan.pdf](attachments/000002/plan.pdf)",
      ),
    )
    expect(names()).toEqual(["photo.jpg", "plan.pdf"])
    expect(within(description()).getByText("Unsaved changes")).toBeVisible()
    expect(fake.applyRequests).toEqual([])
    expect(fake.description(2)).toBe("Nothing attached.")
  })

  it("puts a reference into the editor the user is in", async () => {
    const { user } = renderApp()
    await openPanel(user)
    const updates = within(panel()).getByRole("region", { name: "Updates" })
    await user.click(within(updates).getByRole("button", { name: "Edit" }))
    const view = editorView(updates)
    view.dispatch({ selection: { anchor: "The first".length } })

    await user.click(within(section()).getByRole("button", { name: "Insert a reference to unused.pdf" }))

    expect(editorText(updates)).toBe("The first[unused.pdf](attachments/000001/unused.pdf) update.")
    // The cursor follows the text that was put in.
    expect(view.state.selection.main.head).toBe("The first[unused.pdf](attachments/000001/unused.pdf)".length)
    expect(description().querySelector('[data-slot="markdown-editor"]')).toBeNull()
  })

  it("attaches files that are dropped on the issue, and lets the drop happen", async () => {
    const { fake, user } = renderApp()
    await openPanel(user, 2)
    const dropped = [new File(["a"], "dropped.txt"), new File(["b"], "second.png", { type: "image/png" })]

    expect(fireEvent.dragOver(article(), { dataTransfer: { types: ["Files"], files: [] } })).toBe(false)
    // Dragged text is none of the issue view's business.
    expect(fireEvent.dragOver(article(), { dataTransfer: { types: ["text/plain"], files: [] } })).toBe(true)
    fireEvent.drop(article(), { dataTransfer: { types: ["Files"], files: dropped } })

    await waitFor(() =>
      expect(editorText(description())).toBe(
        "Nothing attached.\n\n[dropped.txt](attachments/000002/dropped.txt)\n![second](attachments/000002/second.png)",
      ),
    )
    expect(names()).toEqual(["dropped.txt", "second.png"])
    expect(fake.importRequests).toEqual([{ id: 2, names: ["dropped.txt", "second.png"] }])
  })

  it("attaches an image that is pasted, under a name of its own, and leaves pasted text to the editor", async () => {
    const { fake, user } = renderApp()
    await openPanel(user, 2)
    await user.click(within(description()).getByRole("radio", { name: "Write" }))

    expect(fireEvent.paste(article(), { clipboardData: { files: [] } })).toBe(true)
    expect(fake.importRequests).toEqual([])

    const pasted = new File(["a"], "image.png", { type: "image/png" })
    expect(fireEvent.paste(article(), { clipboardData: { files: [pasted] } })).toBe(false)

    await waitFor(() =>
      expect(editorText(description())).toContain(
        "![pasted-20261112-100000](attachments/000002/pasted-20261112-100000.png)",
      ),
    )
    expect(names()).toEqual(["pasted-20261112-100000.png"])
  })

  it("INV-4: shows why a file could not be attached, and changes no text", async () => {
    const { fake, user } = renderApp()
    await openPanel(user, 2)
    fake.failNext("importFiles", { code: "VALIDATION_ERROR", message: '"huge.bin" was not added.' })

    fireEvent.drop(article(), { dataTransfer: { types: ["Files"], files: [new File(["a"], "huge.bin")] } })

    expect(await within(panel()).findByText('"huge.bin" was not added.')).toBeVisible()
    expect(panel().querySelector('[data-slot="markdown-editor"]')).toBeNull()
  })

  it("attaches nothing to an issue that cannot be changed", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)
    fake.breakIssue(1, "The front matter is not valid.")
    await waitFor(() => expect(within(section()).getByRole("button", { name: "Add files" })).toBeDisabled())

    fireEvent.drop(article(), { dataTransfer: { types: ["Files"], files: [new File(["a"], "dropped.txt")] } })
    fireEvent.paste(article(), { clipboardData: { files: [new File(["a"], "image.png")] } })

    expect(fake.importRequests).toEqual([])
    expect(within(section()).getByRole("button", { name: "Delete shot.png" })).toBeDisabled()
    expect(within(section()).getByRole("button", { name: "Insert a reference to shot.png" })).toBeDisabled()
    // Looking at a file changes nothing, so it stays possible.
    expect(within(section()).getByRole("button", { name: "Show shot.png in the file manager" })).toBeEnabled()
  })

  it("deletes a file only after a yes that says it is final, and shows the image as missing afterwards", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)
    expect(await within(description()).findByRole("img", { name: "the shot" })).toBeVisible()

    await user.click(within(section()).getByRole("button", { name: "Delete shot.png" }))
    const dialog = await question("Delete attachment")
    expect(dialog).toHaveTextContent('"shot.png" is removed from the workspace for good: attachments have no history.')
    expect(dialog).toHaveTextContent("The text of the issue still refers to it.")
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(fake.deleteAttachmentRequests).toEqual([])

    await user.click(within(section()).getByRole("button", { name: "Delete shot.png" }))
    await user.click(within(await question("Delete attachment")).getByRole("button", { name: "Delete" }))

    await waitFor(() => expect(names()).toEqual(["notes.txt", "unused.pdf"]))
    expect(fake.deleteAttachmentRequests).toEqual([{ id: 1, name: "shot.png" }])
    expect(within(description()).queryByRole("img")).not.toBeInTheDocument()
    expect(description()).toHaveTextContent("the file is missing")
    // The text is the user's: the reference stays as it was written.
    expect(fake.description(1)).toBe(DESCRIPTION)
  })

  it("does not mention the text when it deletes a file nothing refers to", async () => {
    const { user } = renderApp()
    await openPanel(user)

    await user.click(within(section()).getByRole("button", { name: "Delete unused.pdf" }))

    const dialog = await question("Delete attachment")
    expect(dialog).toHaveTextContent('"unused.pdf" is removed from the workspace for good')
    expect(dialog).not.toHaveTextContent("still refers")
  })

  it("shows a file in the file manager through the main process", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)

    await user.click(within(section()).getByRole("button", { name: "Show notes.txt in the file manager" }))

    await waitFor(() => expect(fake.revealAttachmentRequests).toEqual([{ id: 1, name: "notes.txt" }]))
  })
})

describe("sizes of attachments", () => {
  it("shows a size in the unit that fits it", () => {
    expect(formatSize(0)).toBe("0 B")
    expect(formatSize(1023)).toBe("1023 B")
    expect(formatSize(1024)).toBe("1.0 KB")
    expect(formatSize(1536)).toBe("1.5 KB")
    expect(formatSize(10 * 1024)).toBe("10 KB")
    expect(formatSize(5.5 * 1024 * 1024)).toBe("5.5 MB")
    expect(formatSize(100 * 1024 * 1024 + 1)).toBe("100 MB")
    expect(formatSize(3 * 1024 ** 3)).toBe("3.0 GB")
    expect(formatSize(5000 * 1024 ** 3)).toBe("5000 GB")
  })
})

describe("attachments in the preview (spec 8.6, 14.4)", () => {
  it("requests an attached image from the app's own protocol, and nothing before the files are known", async () => {
    const { fake, user } = renderApp()
    const release = fake.holdNext("listAttachments")
    await user.click(await screen.findByRole("button", { name: /^Issue 1:/ }))
    await within(panel()).findByRole("region", { name: "Description" })
    expect(within(description()).queryByRole("img")).not.toBeInTheDocument()

    release()

    const image = await within(description()).findByRole("img", { name: "the shot" })
    expect(image).toHaveAttribute("src", "napkid://attachments/id-started/1/shot.png")
  })

  it("shows a link to an attachment in the file manager and never hands it to the browser", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)

    const link = within(description()).getByRole("link", { name: "the notes" })
    expect(link).not.toHaveAttribute("href")
    await user.click(link)

    await waitFor(() => expect(fake.revealAttachmentRequests).toEqual([{ id: 1, name: "notes.txt" }]))
    expect(fake.linkRequests).toEqual([])
  })

  it("creates no image for a file that is missing, of another issue, or of a type that is not shown inline", async () => {
    const { user } = renderApp({
      ...WORKSPACE,
      descriptions: {
        1: [
          "![gone](attachments/000001/gone.png)",
          "![other](attachments/000002/shot.png)",
          "![page](attachments/000001/page.html)",
          "![up](attachments/000001/../000002/shot.png)",
        ].join("\n\n"),
      },
      attachments: { 1: ["page.html", "shot.png"], 2: ["shot.png"] },
    })
    await openPanel(user)

    expect(await within(description()).findByText(/the file is missing/)).toHaveTextContent(
      "Image: gone (attachments/000001/gone.png) - the file is missing",
    )
    expect(within(description()).queryByRole("img")).not.toBeInTheDocument()
    expect(panel().querySelector("img")).toBeNull()
    expect(description()).toHaveTextContent("Image: other (attachments/000002/shot.png)")
    expect(description()).toHaveTextContent("Image: page (attachments/000001/page.html)")
    expect(description()).toHaveTextContent("Image: up (attachments/000001/../000002/shot.png)")
  })

  it("INV-11 shows an SVG attachment as an image element with the address of the attachment, and in no other way", async () => {
    const { user } = renderApp({
      ...WORKSPACE,
      descriptions: { 1: "![Drawing](attachments/000001/drawing.svg)" },
      attachments: { 1: ["drawing.svg"] },
    })
    await openPanel(user)

    const image = await within(description()).findByRole("img", { name: "Drawing" })
    expect(image.tagName).toBe("IMG")
    expect(image.getAttribute("src")).toMatch(/^napkid:\/\/attachments\/[^/]+\/1\/drawing\.svg$/)
    // Nothing that would make a document of the file, and nothing of the file in the page itself.
    expect(panel().querySelectorAll("object, embed, iframe, svg:not(.lucide)")).toHaveLength(0)
  })
})
