import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, sep } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createAppProtocolHandler, resolveAppFilePath } from "./app-protocol"

const POLICY = "default-src 'none'"

let base: string
let rendererDir: string

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "napkid-protocol-"))
  rendererDir = join(base, "renderer")
  await mkdir(join(rendererDir, "assets"), { recursive: true })
  await writeFile(join(rendererDir, "index.html"), "<!doctype html><title>napkid</title>")
  await writeFile(join(rendererDir, "assets", "index.js"), "console.log(1)")
  await writeFile(join(rendererDir, "notes.txt"), "not a served type")
  await writeFile(join(base, "secret.html"), "outside the renderer directory")
})

afterEach(async () => {
  await rm(base, { recursive: true, force: true })
})

describe("resolveAppFilePath", () => {
  it("maps a path on the app origin to a file inside the renderer directory", () => {
    expect(resolveAppFilePath("napkid://app/index.html", rendererDir)).toBe(join(rendererDir, "index.html"))
    expect(resolveAppFilePath("napkid://app/assets/index.js", rendererDir)).toBe(
      join(rendererDir, "assets", "index.js"),
    )
  })

  it("ignores the query and the fragment", () => {
    expect(resolveAppFilePath("napkid://app/index.html?x=1#top", rendererDir)).toBe(join(rendererDir, "index.html"))
  })

  it("refuses other origins and the bare root", () => {
    for (const url of [
      "napkid://other/index.html",
      "https://app/index.html",
      "file:///index.html",
      "napkid://app/",
      "x",
    ]) {
      expect(resolveAppFilePath(url, rendererDir)).toBeNull()
    }
  })

  it("INV-10: refuses every form of traversal out of the renderer directory", () => {
    for (const url of [
      "napkid://app/%2e%2e/secret.html",
      "napkid://app/assets/%2e%2e/%2e%2e/secret.html",
      "napkid://app/%2e%2e%2fsecret.html",
      "napkid://app/..%2fsecret.html",
      "napkid://app/assets%2f..%2f..%2fsecret.html",
      "napkid://app/..%5csecret.html",
      "napkid://app/assets/..\\..\\secret.html",
      "napkid://app/C:/Windows/win.ini",
      "napkid://app/C%3A%5CWindows%5Cwin.ini",
      "napkid://app/index.html%00.png",
      "napkid://app/index.html:stream",
      "napkid://app/%E0%A4%A",
    ]) {
      const resolved = resolveAppFilePath(url, rendererDir)
      // The URL parser folds some dot segments away before the check sees them. That is fine:
      // what matters is that the result, if there is one, lies inside the renderer directory.
      expect(resolved === null || resolved.startsWith(rendererDir + sep)).toBe(true)
    }
  })
})

describe("app protocol handler", () => {
  const handlerFor = () => createAppProtocolHandler({ rendererDir, contentSecurityPolicy: POLICY })

  it("serves a file with its content type and the security headers", async () => {
    const response = await handlerFor()(new Request("napkid://app/index.html"))
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8")
    expect(response.headers.get("Content-Security-Policy")).toBe(POLICY)
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(await response.text()).toContain("<title>napkid</title>")
  })

  it("serves scripts as JavaScript", async () => {
    const response = await handlerFor()(new Request("napkid://app/assets/index.js"))
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8")
  })

  it("answers 404 for a missing file, a directory, a file type it does not serve, and anything outside", async () => {
    for (const url of [
      "napkid://app/missing.js",
      "napkid://app/assets",
      "napkid://app/notes.txt",
      "napkid://app/%2e%2e/secret.html",
      "napkid://app/..%2fsecret.html",
      "napkid://other/index.html",
    ]) {
      const response = await handlerFor()(new Request(url))
      expect(response.status).toBe(404)
      expect(await response.text()).toBe("")
    }
  })

  it("answers 405 for anything but GET", async () => {
    const response = await handlerFor()(new Request("napkid://app/index.html", { method: "POST", body: "x" }))
    expect(response.status).toBe(405)
  })
})
