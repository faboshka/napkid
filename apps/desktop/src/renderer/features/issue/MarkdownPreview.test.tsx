import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { MarkdownPreview } from "./MarkdownPreview"

function renderPreview(text: string) {
  const onOpenLink = vi.fn<(url: string) => void>()
  const view = render(<MarkdownPreview text={text} onOpenLink={onOpenLink} />)
  return { onOpenLink, container: view.container, user: userEvent.setup() }
}

describe("Markdown preview (spec 12.6)", () => {
  it("renders GitHub-flavored Markdown: headings, emphasis, lists, tables, task lists, strikethrough, code", () => {
    const { container } = renderPreview(
      [
        "# Title",
        "",
        "Some *emphasis* and **strong** and ~~struck~~ text with `code`.",
        "",
        "- [x] done",
        "- [ ] open",
        "",
        "| Name | Count |",
        "|:-----|------:|",
        "| a    | 1     |",
        "",
        "```ts",
        "const x = 1",
        "```",
      ].join("\n"),
    )
    expect(screen.getByRole("heading", { level: 1, name: "Title" })).toBeVisible()
    expect(container.querySelector("em")).toHaveTextContent("emphasis")
    expect(container.querySelector("strong")).toHaveTextContent("strong")
    expect(container.querySelector("del")).toHaveTextContent("struck")
    expect(
      screen.getAllByRole("checkbox").map((box) => [(box as HTMLInputElement).checked, box.hasAttribute("disabled")]),
    ).toEqual([
      [true, true],
      [false, true],
    ])
    expect(screen.getByRole("table")).toBeVisible()
    expect(screen.getByRole("cell", { name: "1" })).toHaveStyle({ textAlign: "right" })
    expect(container.querySelector("pre code")).toHaveTextContent("const x = 1")
  })
})

describe("preview safety (spec 14.4, 14.6, 18.6)", () => {
  it("shows raw HTML as the text it is and creates none of its elements", () => {
    const { container } = renderPreview(
      [
        "<script>window.napkidRan = true</script>",
        "",
        '<img src="https://example.com/x.png" onerror="window.napkidRan = true">',
        "",
        '<iframe src="https://example.com/"></iframe>',
        "",
        'Inline <b onclick="window.napkidRan = true">bold</b> and <style>body { display: none }</style>.',
        "",
        '<a href="https://example.com/" onclick="window.napkidRan = true">raw link</a>',
      ].join("\n"),
    )
    expect(container.querySelectorAll("script, img, iframe, b, style, a, [onclick], [onerror]")).toHaveLength(0)
    expect(container).toHaveTextContent("<script>window.napkidRan = true</script>")
    expect(container).toHaveTextContent('<img src="https://example.com/x.png" onerror="window.napkidRan = true">')
    expect("napkidRan" in window).toBe(false)
  })

  it("scenario J: never creates an image element; the alternative text and the address stay readable", () => {
    const { container } = renderPreview(
      [
        "![A chart](https://example.com/chart.png)",
        "",
        "![](http://example.com/untitled.gif)",
        "",
        "![Local](attachments/000001/picture.png)",
        "",
        "![Data](data:image/png;base64,AAAA)",
        "",
        "![ref][pic]",
        "",
        "[pic]: https://example.com/reference.png",
      ].join("\n"),
    )
    expect(container.querySelectorAll("img, picture, source, video, audio, object, embed")).toHaveLength(0)
    expect(container).toHaveTextContent("Image: A chart (https://example.com/chart.png)")
    expect(container).toHaveTextContent("Image (http://example.com/untitled.gif)")
    expect(container).toHaveTextContent("Image: Local (attachments/000001/picture.png)")
    expect(container).toHaveTextContent("Image: Data (data:image/png;base64,AAAA)")
    expect(container).toHaveTextContent("Image: ref (https://example.com/reference.png)")
  })

  it("gives no link an address of its own: a click, a middle click, or Enter only reports it", async () => {
    const { onOpenLink, container, user } = renderPreview(
      "[Docs](https://example.com/docs) and <https://example.com/auto> and www.example.com and [mail](mailto:a@example.com)",
    )
    expect(container.querySelectorAll("a[href], [href]")).toHaveLength(0)
    const docs = screen.getByRole("link", { name: "Docs" })
    expect(docs).toHaveAttribute("title", "https://example.com/docs")

    await user.click(docs)
    fireEvent(docs, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }))
    docs.focus()
    await user.keyboard("{Enter}")
    await user.click(screen.getByRole("link", { name: "https://example.com/auto" }))
    await user.click(screen.getByRole("link", { name: "www.example.com" }))
    await user.click(screen.getByRole("link", { name: "mail" }))

    expect(onOpenLink.mock.calls.map(([url]) => url)).toEqual([
      "https://example.com/docs",
      "https://example.com/docs",
      "https://example.com/docs",
      "https://example.com/auto",
      "http://www.example.com",
      "mailto:a@example.com",
    ])
  })

  it("keeps the address of a link it will not open, so that it can still be read and copied", async () => {
    const { onOpenLink, container, user } = renderPreview(
      "[script](javascript:window.napkidRan=true) [file](file:///etc/hosts) [data](data:text/html,x) [relative](other.md)",
    )
    expect(container.querySelectorAll("a")).toHaveLength(0)
    for (const name of ["script", "file", "data", "relative"]) {
      await user.click(screen.getByRole("link", { name }))
    }
    expect(onOpenLink.mock.calls.map(([url]) => url)).toEqual([
      "javascript:window.napkidRan=true",
      "file:///etc/hosts",
      "data:text/html,x",
      "other.md",
    ])
    expect("napkidRan" in window).toBe(false)
  })

  it("lets a reference inside the description move within the page, and leaves a link without an address as text", () => {
    const { onOpenLink, container } = renderPreview("A note[^1] and [empty]().\n\n[^1]: The footnote.")
    const inside = [...container.querySelectorAll("a")]
    expect(inside.length).toBeGreaterThan(0)
    expect(inside.every((anchor) => anchor.getAttribute("href")?.startsWith("#"))).toBe(true)
    expect(screen.queryByRole("link", { name: "empty" })).not.toBeInTheDocument()
    expect(container).toHaveTextContent("empty")
    expect(onOpenLink).not.toHaveBeenCalled()
  })
})
