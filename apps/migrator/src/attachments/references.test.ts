import { describe, expect, it } from "vitest"
import { type Reference, type Resolution, referencesIn, rewriteReferences, uploadForm } from "./references.ts"

const ASSET = "https://github.com/user-attachments/assets/0f8fad5b-d9cb-469f-a165-70867728950e"
const FILE = "https://github.com/user-attachments/files/123/notes.md"
const OLD_ASSET = "https://github.com/some-org/app/assets/42/7c9e6679-7425-40de-944b-e07fc1f90ae7"
const OLD_FILE = "https://github.com/some-org/app/files/9/report.pdf"
const USER_IMAGE = "https://user-images.githubusercontent.com/42/123456-abc.png"

/** Every upload becomes a local file named after the last part of its address. */
const local = (reference: Reference): Resolution => {
  const name = reference.url.split("/").at(-1) ?? ""
  const image = /\.(png|gif)$/.test(name) || !name.includes(".")
  const path = `attachments/000007/${name}`
  return { kind: "local", path, reference: `${image ? "!" : ""}[${name}](${path})`, image }
}
const remove = (): Resolution => ({ kind: "remove" })
const keep = (): Resolution => ({ kind: "keep" })

describe("what an upload of GitHub is (spec 20.6)", () => {
  it("knows the five forms of its address", () => {
    expect(uploadForm(ASSET)).toBe("github.com/user-attachments/assets")
    expect(uploadForm(FILE)).toBe("github.com/user-attachments/files")
    expect(uploadForm(OLD_ASSET)).toBe("github.com/OWNER/REPO/assets")
    expect(uploadForm(OLD_FILE)).toBe("github.com/OWNER/REPO/files")
    expect(uploadForm(USER_IMAGE)).toBe("user-images.githubusercontent.com")
    expect(uploadForm("https://github.com/user-attachments/files/123/My%20notes%20(1).md".replace(/[()]/g, ""))).toBe(
      "github.com/user-attachments/files",
    )
  })

  it("takes no other address for one: there is no general downloader", () => {
    const others = [
      "https://example.com/image.png",
      "https://raw.githubusercontent.com/some-org/app/main/logo.png",
      "https://camo.githubusercontent.com/abc/68747470",
      "https://private-user-images.githubusercontent.com/42/1-2.png?jwt=abc",
      "https://github.com/some-org/app/issues/12",
      "https://github.com/some-org/app/blob/main/README.md",
      "https://github.com/some-org/app/assets/not-a-number/x",
      "https://github.com/user-attachments/assets",
      "https://github.com/user-attachments/assets/a/b",
      "https://github.com/user-attachments/files/notes.md",
      "http://github.com/user-attachments/assets/abc",
      `${ASSET}?raw=true`,
      `${ASSET}#fragment`,
      "https://github.com.example.com/user-attachments/assets/abc",
      "https://notgithub.com/user-attachments/assets/abc",
      "https://github.com@example.com/user-attachments/assets/abc",
      "https://GitHub.com/user-attachments/assets/abc",
      "https://user-images.githubusercontent.com/42/a/b.png",
      "file:///etc/passwd",
      "",
    ]
    for (const url of others) {
      expect(uploadForm(url), url).toBeNull()
    }
  })
})

describe("the references to uploads in a text", () => {
  it("finds every way a reference is written, in the order they stand", () => {
    const text = [
      `![A shot](${ASSET})`,
      `<img width="400" alt="Wide" src="${USER_IMAGE}">`,
      `<IMG SRC='${OLD_ASSET}'>`,
      `See [the notes](${FILE} "a title") and ${OLD_FILE}.`,
      `[![thumb](${USER_IMAGE})](${ASSET})`,
      `<${FILE}>`,
      `<a href="${OLD_FILE}">report</a> and <video src='${ASSET}' controls></video>`,
      `[ref]: ${FILE}`,
      `[![badge](https://example.com/b.svg) text](${OLD_FILE})`,
    ].join("\n")
    expect(referencesIn(text)).toEqual([
      { kind: "image", url: ASSET, label: "A shot" },
      { kind: "image", url: USER_IMAGE, label: "Wide" },
      { kind: "image", url: OLD_ASSET, label: "" },
      { kind: "link", url: FILE, label: "the notes" },
      { kind: "bare", url: OLD_FILE },
      { kind: "linked image", url: USER_IMAGE, label: "thumb", target: ASSET },
      { kind: "bare", url: FILE },
      { kind: "address", url: OLD_FILE },
      { kind: "address", url: ASSET },
      { kind: "definition", url: FILE },
      { kind: "address", url: OLD_FILE },
    ])
  })

  it("finds none in code, in other links, and in addresses that only look alike", () => {
    const text = [
      `\`![shot](${ASSET})\` and \`\`${FILE}\`\``,
      "```",
      `![shot](${ASSET})`,
      "```",
      "~~~md",
      FILE,
      "~~~",
      "![logo](https://example.com/logo.png) [docs](https://github.com/some-org/app/wiki)",
      `<img src="https://camo.githubusercontent.com/abc">`,
      `${ASSET}?jwt=signed`,
      "[ref]: https://example.com/elsewhere",
      "plain text",
    ].join("\n")
    expect(referencesIn(text)).toEqual([])
    expect(rewriteReferences(text, remove)).toBe(text)
    expect(rewriteReferences(text, local)).toBe(text)
  })

  it("leaves a text exactly as it is when every reference is kept (spec 20.3)", () => {
    const text = `![A shot](${ASSET})  \n\n<img alt="x" src="${USER_IMAGE}">\r\ntrailing space \n[ref]: ${FILE}\n`
    expect(rewriteReferences(text, keep)).toBe(text)
  })

  it("asks about the same upload each time it is referred to", () => {
    const asked: string[] = []
    rewriteReferences(`![a](${ASSET}) and ![b](${ASSET})`, (reference) => {
      asked.push(reference.kind === "image" ? reference.label : "")
      return { kind: "keep" }
    })
    expect(asked).toEqual(["a", "b"])
  })
})

describe("a reference to an upload that was downloaded (spec 20.2)", () => {
  it("points to the local file, in the form it was written in", () => {
    const rewrite = (text: string) => rewriteReferences(text, local)
    // Brackets in the description of an image: the address is found all the same, and the rest stays as written.
    expect(rewrite(`![A [shot]](${USER_IMAGE})`)).toBe("![A [shot]](attachments/000007/123456-abc.png)")
    expect(rewrite(`See [the notes](${FILE} "a title").`)).toBe("See [the notes](attachments/000007/notes.md).")
    expect(rewrite(`[ref]: ${FILE} "title"`)).toBe('[ref]: attachments/000007/notes.md "title"')
    expect(rewrite(`<a href="${OLD_FILE}">report</a>`)).toBe('<a href="attachments/000007/report.pdf">report</a>')
    expect(rewrite(`[![badge](https://example.com/b.svg) text](${OLD_FILE})`)).toBe(
      "[![badge](https://example.com/b.svg) text](attachments/000007/report.pdf)",
    )
  })

  it("makes a Markdown image of an <img> element, because napkid shows HTML as text", () => {
    const text = `Before <img width="400" alt="Wide" src="${USER_IMAGE}"> after`
    expect(rewriteReferences(text, local)).toBe("Before ![Wide](attachments/000007/123456-abc.png) after")
    expect(rewriteReferences(`<img src='${USER_IMAGE}'/>`, local)).toBe("![](attachments/000007/123456-abc.png)")
    // What would end the description early in Markdown is escaped.
    expect(rewriteReferences(`<img alt="a]b" src="${USER_IMAGE}">`, local)).toBe(
      "![a\\]b](attachments/000007/123456-abc.png)",
    )
  })

  it("writes an address that stood by itself as the core refers to an attachment, and keeps the end of the sentence", () => {
    expect(rewriteReferences(`Look: ${USER_IMAGE}.`, local)).toBe(
      "Look: ![123456-abc.png](attachments/000007/123456-abc.png).",
    )
    expect(rewriteReferences(`(see <${FILE}>)`, local)).toBe("(see [notes.md](attachments/000007/notes.md))")
    expect(rewriteReferences(`${FILE}, ${OLD_FILE}; done!`, local)).toBe(
      "[notes.md](attachments/000007/notes.md), [report.pdf](attachments/000007/report.pdf); done!",
    )
  })

  it("links a file that napkid does not show as an image, also where it was written as one", () => {
    expect(rewriteReferences(`![The report](${OLD_FILE})`, local)).toBe("[The report](attachments/000007/report.pdf)")
  })

  it("keeps an image that links to an upload a linked image, and one that links to itself a plain one", () => {
    expect(rewriteReferences(`[![thumb](${USER_IMAGE})](${FILE})`, local)).toBe(
      "[![thumb](attachments/000007/123456-abc.png)](attachments/000007/notes.md)",
    )
    expect(rewriteReferences(`[![thumb](${USER_IMAGE})](${USER_IMAGE})`, local)).toBe(
      "![thumb](attachments/000007/123456-abc.png)",
    )
    // The target could not be had: the image is local, and nothing points at what is not there.
    const half = (reference: Reference) => (reference.url === FILE ? keep() : local(reference))
    expect(rewriteReferences(`[![thumb](${USER_IMAGE})](${FILE})`, half)).toBe(
      "![thumb](attachments/000007/123456-abc.png)",
    )
  })

  it("rewrites the ones that were downloaded and leaves the others as they are (spec 20.5)", () => {
    const some = (reference: Reference) => (reference.url === ASSET ? keep() : local(reference))
    expect(rewriteReferences(`![failed](${ASSET}) ![worked](${USER_IMAGE})`, some)).toBe(
      `![failed](${ASSET}) ![worked](attachments/000007/123456-abc.png)`,
    )
  })
})

describe("a reference to an upload that is skipped (spec 20.4)", () => {
  const skip = (text: string) => rewriteReferences(text, remove)

  it("goes, and what a reader would miss stays: the text of a link, the description of an image", () => {
    expect(skip(`See [the notes](${FILE}) for more.`)).toBe("See the notes for more.")
    expect(skip(`Here: ![The login page](${ASSET}) as built.`)).toBe("Here: The login page as built.")
    expect(skip(`<img width="400" alt="Wide shot" src="${USER_IMAGE}">`)).toBe("Wide shot")
    expect(skip(`[![The chart](${USER_IMAGE})](${ASSET})`)).toBe("The chart")
  })

  it("leaves nothing of an image that had no description of its own", () => {
    expect(skip(`Before ![image](${ASSET}) after`)).toBe("Before  after")
    expect(skip(`![Image](${ASSET})`)).toBe("")
    expect(skip(`<img src="${USER_IMAGE}">`)).toBe("")
    expect(skip(`![](${ASSET})`)).toBe("")
  })

  it("leaves nothing of an address that stood by itself, and keeps the sentence around it", () => {
    expect(skip(`The video: ${ASSET}.`)).toBe("The video: .")
    expect(skip(`<${FILE}>`)).toBe("")
    expect(skip(`<a href="${OLD_FILE}">report</a>`)).toBe('<a href="">report</a>')
  })

  it("keeps the paragraph, the other links, and the lines around what it removes", () => {
    const text = [
      "# Title",
      "",
      `![image](${ASSET})`,
      "",
      `A paragraph with [docs](https://example.com/docs) and ![shot](${USER_IMAGE}).  `,
      `- ![image](${ASSET})`,
      `[ref]: ${FILE}`,
      "last line",
    ].join("\n")
    expect(skip(text)).toBe(
      ["# Title", "", "", "", "A paragraph with [docs](https://example.com/docs) and shot.", "-", "last line"].join(
        "\n",
      ),
    )
  })
})
