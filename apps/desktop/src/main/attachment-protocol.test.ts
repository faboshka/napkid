import { attachmentUrl } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import {
  type AttachmentRequestTarget,
  createAttachmentProtocolHandler,
  isAttachmentUrl,
  parseAttachmentUrl,
} from "./attachment-protocol"

describe("attachment addresses (spec 14.4)", () => {
  it("names one file of one issue of one workspace", () => {
    const url = attachmentUrl("ws-1", 42, "screen shot (1).png")
    expect(url).toBe("napkid://attachments/ws-1/42/screen%20shot%20(1).png")
    expect(isAttachmentUrl(url)).toBe(true)
    expect(parseAttachmentUrl(url)).toEqual({ workspaceId: "ws-1", issueId: 42, name: "screen shot (1).png" })
  })

  it("is not the app's own origin, and nothing else is an attachment address", () => {
    for (const url of [
      "napkid://app/index.html",
      "napkid://app/attachments/ws/1/a.png",
      "https://attachments/ws/1/a.png",
      "napkid://attachments.example.com/ws/1/a.png",
      "file:///attachments/ws/1/a.png",
      "not a url",
    ]) {
      expect(isAttachmentUrl(url), url).toBe(false)
      expect(parseAttachmentUrl(url), url).toBeNull()
    }
  })

  it("INV-10: refuses every address that could stand for another place", () => {
    for (const path of [
      "",
      "ws",
      "ws/1",
      "ws/1/a.png/extra",
      "ws/1/",
      "ws//a.png",
      "/1/a.png",
      "ws/0/a.png",
      "ws/01/a.png",
      "ws/1.5/a.png",
      "ws/-1/a.png",
      "ws/abc/a.png",
      "ws/1/..",
      "ws/1/.",
      "ws/1/%2e%2e",
      "ws/1/..%2F..%2F000001.md",
      "ws/1/sub%2Fa.png",
      "ws/1/sub%5Ca.png",
      "ws/1/C%3Aa.png",
      "ws/1/a.png%00.txt",
      "ws/1/%E0%A4%A",
      "ws/1/a.png?download=1",
    ]) {
      expect(parseAttachmentUrl(`napkid://attachments/${path}`), path).toBeNull()
    }
    // A normalizing parser removes dot segments before the handler sees them; what is left is too short.
    expect(parseAttachmentUrl("napkid://attachments/ws/1/../../000001.md")).toBeNull()
    expect(parseAttachmentUrl("napkid://user:word@attachments/ws/1/a.png")).toBeNull()
  })
})

describe("attachment protocol handler (spec 14.4)", () => {
  function harness() {
    const asked: AttachmentRequestTarget[] = []
    const handler = createAttachmentProtocolHandler({
      read: async (target) => {
        asked.push(target)
        if (target.name === "broken.png") {
          throw new Error("disk error")
        }
        return target.workspaceId === "ws-1" && target.name === "photo.png"
          ? { data: new TextEncoder().encode("PNG"), contentType: "image/png" }
          : null
      },
    })
    return { asked, handler }
  }

  it("serves an image with its fixed type, with sniffing off, and with a policy that allows it nothing as a page", async () => {
    const { handler, asked } = harness()
    const response = await handler(new Request(attachmentUrl("ws-1", 7, "photo.png")))

    expect(response.status).toBe(200)
    expect(await response.text()).toBe("PNG")
    expect(response.headers.get("Content-Type")).toBe("image/png")
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(response.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox")
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(asked).toEqual([{ workspaceId: "ws-1", issueId: 7, name: "photo.png" }])
  })

  it("answers 404 for what the workspace does not hand out, for a failure, and for a malformed address", async () => {
    const { handler, asked } = harness()
    for (const url of [
      attachmentUrl("ws-1", 7, "page.html"),
      attachmentUrl("another-workspace", 7, "photo.png"),
      attachmentUrl("ws-1", 7, "broken.png"),
      "napkid://attachments/ws-1/7/..%2Fphoto.png",
      "napkid://attachments/ws-1/photo.png",
    ]) {
      const response = await handler(new Request(url))
      expect(response.status, url).toBe(404)
      expect(await response.text(), url).toBe("")
    }
    // A malformed address never reaches the workspace.
    expect(asked).toHaveLength(3)
  })

  it("answers 405 for anything but GET", async () => {
    const { handler, asked } = harness()
    const response = await handler(new Request(attachmentUrl("ws-1", 7, "photo.png"), { method: "POST" }))
    expect(response.status).toBe(405)
    expect(asked).toEqual([])
  })
})
