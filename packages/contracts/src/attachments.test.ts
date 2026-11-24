import { describe, expect, it } from "vitest"
import {
  ATTACHMENT_CONFIRM_BYTES,
  AttachmentRequestSchema,
  AttachmentSchema,
  AttachmentsChangedEventSchema,
  attachmentDirectory,
  attachmentNameOf,
  attachmentUrl,
  ImportAttachmentsRequestSchema,
  inlineImageType,
} from "./attachments"
import { attachmentCalls } from "./calls"

describe("attachments (spec 8.6, 14.4)", () => {
  it("names the attachment folder of an issue relative to its file, with forward slashes", () => {
    expect(attachmentDirectory(42)).toBe("attachments/000042")
    expect(attachmentDirectory(1234567)).toBe("attachments/1234567")
  })

  it("shows images inline by their extension, in any case, and nothing that is not an image", () => {
    expect(inlineImageType("shot.png")).toBe("image/png")
    expect(inlineImageType("photo.JPG")).toBe("image/jpeg")
    expect(inlineImageType("photo.jpeg")).toBe("image/jpeg")
    expect(inlineImageType("moving.gif")).toBe("image/gif")
    expect(inlineImageType("small.webp")).toBe("image/webp")
    expect(inlineImageType("archive.tar.png")).toBe("image/png")
    // An SVG is a picture like the others: as an image, what it carries beside the picture has no effect.
    expect(inlineImageType("drawing.svg")).toBe("image/svg+xml")
    expect(inlineImageType("Drawing.SVG")).toBe("image/svg+xml")
    // The last extension decides, so a page is not shown because its name has an image in it.
    expect(inlineImageType("drawing.svg.html")).toBeNull()
    expect(inlineImageType("page.html")).toBeNull()
    expect(inlineImageType("page.xhtml")).toBeNull()
    expect(inlineImageType("drawing.svgz")).toBeNull()
    expect(inlineImageType("notes.txt")).toBeNull()
    expect(inlineImageType("png")).toBeNull()
    expect(inlineImageType(".png")).toBeNull()
    expect(inlineImageType("page.html")).toBeNull()
  })

  it("recognizes a reference to a file directly in the attachment folder of the issue", () => {
    expect(attachmentNameOf("attachments/000042/shot.png", 42)).toBe("shot.png")
    expect(attachmentNameOf("./attachments/000042/shot.png", 42)).toBe("shot.png")
    expect(attachmentNameOf("attachments/000042/my%20shot%20%281%29.png", 42)).toBe("my shot (1).png")
    expect(attachmentNameOf("attachments/000042/shot.png#top", 42)).toBe("shot.png")
    expect(attachmentNameOf("attachments/000042/shot.png?size=2", 42)).toBe("shot.png")
    // Percent signs that encode nothing are taken as written.
    expect(attachmentNameOf("attachments/000042/100%.png", 42)).toBe("100%.png")
  })

  it("INV-11: takes nothing else for an attachment: other issues, other folders, paths that climb", () => {
    for (const destination of [
      "attachments/000043/shot.png",
      "attachments/42/shot.png",
      "attachments/000042/",
      "attachments/000042",
      "attachments/000042/.",
      "attachments/000042/..",
      "attachments/000042/../000043/shot.png",
      "attachments/000042/sub/shot.png",
      "attachments/000042/sub%2Fshot.png",
      "attachments/000042/sub%5Cshot.png",
      "attachments/000042/..%2F..%2F000042.md",
      "../attachments/000042/shot.png",
      "/attachments/000042/shot.png",
      "https://example.com/attachments/000042/shot.png",
      "napkid://attachments/w/42/shot.png",
      "",
    ]) {
      expect(attachmentNameOf(destination, 42), destination).toBeNull()
    }
  })

  it("addresses an attachment image by workspace, issue, and name, with nothing left unescaped", () => {
    expect(attachmentUrl("w-1", 42, "shot.png")).toBe("napkid://attachments/w-1/42/shot.png")
    expect(attachmentUrl("a/b", 42, "my shot #1?.png")).toBe("napkid://attachments/a%2Fb/42/my%20shot%20%231%3F.png")
    const parsed = new URL(attachmentUrl("w-1", 42, "../000043/x.png"))
    expect(parsed.pathname.split("/")).toHaveLength(4)
  })

  it("describes a file without any path, and asks before importing more than 100 MB", () => {
    const attachment = {
      name: "shot.png",
      size: 12,
      image: true,
      referenced: false,
      reference: "![shot](attachments/000042/shot.png)",
    }
    expect(AttachmentSchema.parse(attachment)).toEqual(attachment)
    expect(AttachmentSchema.safeParse({ ...attachment, path: "/somewhere/shot.png" }).success).toBe(false)
    expect(AttachmentSchema.safeParse({ ...attachment, size: -1 }).success).toBe(false)
    expect(ATTACHMENT_CONFIRM_BYTES).toBe(100 * 1024 * 1024)
  })

  it("validates the attachment calls and the event", () => {
    expect(AttachmentRequestSchema.safeParse({ id: 42, name: "shot.png" }).success).toBe(true)
    expect(AttachmentRequestSchema.safeParse({ id: 42, name: "" }).success).toBe(false)
    expect(AttachmentRequestSchema.safeParse({ id: 0, name: "shot.png" }).success).toBe(false)
    expect(AttachmentRequestSchema.safeParse({ id: 42, name: "shot.png", path: "x" }).success).toBe(false)

    const request = { id: 42, paths: ["picked.pdf"], data: [{ name: "", type: "image/png", bytes: new Uint8Array(2) }] }
    expect(ImportAttachmentsRequestSchema.safeParse(request).success).toBe(true)
    expect(ImportAttachmentsRequestSchema.safeParse({ id: 42, paths: [], data: [] }).success).toBe(true)
    expect(ImportAttachmentsRequestSchema.safeParse({ ...request, paths: [""] }).success).toBe(false)
    expect(
      ImportAttachmentsRequestSchema.safeParse({ ...request, data: [{ name: "a", type: "image/png", bytes: [1, 2] }] })
        .success,
    ).toBe(false)
    expect(ImportAttachmentsRequestSchema.safeParse({ ...request, target: "attachments" }).success).toBe(false)

    expect(AttachmentsChangedEventSchema.parse({ id: 42 })).toEqual({ id: 42 })
    expect(AttachmentsChangedEventSchema.safeParse({ id: 42, names: ["shot.png"] }).success).toBe(false)

    expect(attachmentCalls.list.request.safeParse({ id: 42 }).success).toBe(true)
    expect(attachmentCalls.choose.request.safeParse({ id: 42 }).success).toBe(true)
    expect(attachmentCalls.delete.response.safeParse(null).success).toBe(true)
    expect(attachmentCalls.reveal.request.safeParse({ id: 42, name: "shot.png" }).success).toBe(true)
  })
})
