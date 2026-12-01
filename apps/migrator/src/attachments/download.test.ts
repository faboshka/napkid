import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { rejectionOf } from "../test-support/failures.ts"
import { removeFolders, workFolder } from "../test-support/migration.ts"
import { DOWNLOAD_LIMITS, type DownloadLimits, downloadUpload, suggestedName } from "./download.ts"

afterEach(removeFolders)

const ASSET = "https://github.com/user-attachments/assets/0f8fad5b-d9cb-469f-a165-70867728950e"
const FILE = "https://github.com/user-attachments/files/123/notes.md"
const USER_IMAGE = "https://user-images.githubusercontent.com/42/123456-abc.png"
const STORAGE = "https://github-production-user-asset-6210df.s3.amazonaws.com/42/abc?X-Amz-Signature=made-up"
const OBJECTS = "https://objects.githubusercontent.com/github-production-repository-file/notes.md?se=made-up"

type Answer = (url: string, init: RequestInit | undefined) => Response | Promise<Response>

const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } })
const image = (content = "PNG", headers: Record<string, string> = {}) =>
  new Response(content, { status: 200, headers: { "content-type": "image/png", ...headers } })

async function fetched(
  answers: Readonly<Record<string, Answer | Response>>,
  address: string,
  more: Partial<DownloadLimits> = {},
) {
  const folder = await workFolder()
  const destination = join(folder, "download")
  const asked: { url: string; init: RequestInit | undefined }[] = []
  const controller = new AbortController()
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input)
    asked.push({ url, init })
    const answer = answers[url]
    if (answer === undefined) {
      throw new Error(`The test did not expect a request for ${url}`)
    }
    return typeof answer === "function" ? answer(url, init) : answer
  }
  const result = await downloadUpload(address, destination, {
    fetch: fetcher,
    signal: controller.signal,
    limits: { ...DOWNLOAD_LIMITS, ...more },
  })
  const files = await readdir(folder)
  return { result, asked, files, read: () => readFile(destination, "utf8") }
}

describe("the download of an upload (spec 20)", () => {
  it("fetches an upload that answers by itself, into the file it is given", async () => {
    const { result, asked, files, read } = await fetched({ [USER_IMAGE]: image("the picture") }, USER_IMAGE)
    expect(result).toEqual({ ok: true, bytes: 11, contentType: "image/png", fileName: null })
    expect(files).toEqual(["download"])
    expect(await read()).toBe("the picture")
    expect(asked.map((one) => one.url)).toEqual([USER_IMAGE])
  })

  it("follows GitHub to its storage, and takes the type and the file name the answer gives", async () => {
    const stored = new Response("# Notes", {
      status: 200,
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": "attachment; filename=notes.md; filename*=UTF-8''My%20notes.md",
      },
    })
    const viaObjects = await fetched({ [FILE]: redirect(OBJECTS), [OBJECTS]: stored }, FILE)
    expect(viaObjects.result).toEqual({ ok: true, bytes: 7, contentType: "text/markdown", fileName: "My notes.md" })
    expect(viaObjects.asked.map((one) => one.url)).toEqual([FILE, OBJECTS])

    const viaStorage = await fetched({ [ASSET]: redirect(STORAGE, 301), [STORAGE]: image() }, ASSET)
    expect(viaStorage.result).toMatchObject({ ok: true, contentType: "image/png", fileName: null })
  })

  it("sends no credentials and follows no redirect that it has not looked at (spec 20.7, 20.8)", async () => {
    const { asked } = await fetched({ [ASSET]: redirect(STORAGE), [STORAGE]: image() }, ASSET)
    expect(asked).toHaveLength(2)
    for (const { init } of asked) {
      expect(init?.redirect).toBe("manual")
      expect(init?.credentials).toBe("omit")
      expect(init?.headers).toEqual({ accept: "*/*" })
      expect(init?.method).toBeUndefined()
      expect(init?.body).toBeUndefined()
    }
  })

  it("asks for nothing that is not an upload of GitHub: it is no general downloader (spec 20.6)", async () => {
    for (const address of [
      "https://example.com/image.png",
      "https://raw.githubusercontent.com/some-org/app/main/logo.png",
      "http://github.com/user-attachments/assets/abc",
      `${ASSET}?jwt=signed`,
      "file:///etc/hosts",
    ]) {
      const { result, asked, files } = await fetched({}, address)
      expect(result, address).toEqual({ ok: false, reason: "it is not an upload of GitHub" })
      expect(asked).toEqual([])
      expect(files).toEqual([])
    }
  })

  it("ends at a redirect to a host that is not on its list, to another scheme, to a port, and to the local machine (spec 20.8)", async () => {
    const cases: [string, string][] = [
      ["https://example.com/a.png", "it led to example.com, which is not one of the hosts GitHub keeps uploads on"],
      [
        "https://evil.s3.amazonaws.com/a.png",
        "it led to evil.s3.amazonaws.com, which is not one of the hosts GitHub keeps uploads on",
      ],
      [
        "https://objects.githubusercontent.com.example.com/a",
        "it led to objects.githubusercontent.com.example.com, which is not one of the hosts GitHub keeps uploads on",
      ],
      ["https://localhost/a.png", "it led to localhost, which is not one of the hosts GitHub keeps uploads on"],
      ["https://127.0.0.1/a.png", "it led to 127.0.0.1, which is not one of the hosts GitHub keeps uploads on"],
      ["https://[::1]/a.png", "it led to [::1], which is not one of the hosts GitHub keeps uploads on"],
      [
        "https://169.254.169.254/latest/meta-data",
        "it led to 169.254.169.254, which is not one of the hosts GitHub keeps uploads on",
      ],
      [
        "https://objects.githubusercontent.com:8443/a",
        "it led to objects.githubusercontent.com, which is not one of the hosts GitHub keeps uploads on",
      ],
      [
        "https://user@objects.githubusercontent.com/a",
        "it led to objects.githubusercontent.com, which is not one of the hosts GitHub keeps uploads on",
      ],
      ["http://objects.githubusercontent.com/a", "it led to an address that is not https"],
      ["file:///etc/hosts", "it led to an address that is not https"],
      ["//example.com/a.png", "it led to example.com, which is not one of the hosts GitHub keeps uploads on"],
    ]
    for (const [location, reason] of cases) {
      const { result, asked, files } = await fetched({ [ASSET]: redirect(location) }, ASSET)
      expect(result, location).toEqual({ ok: false, reason })
      // The address it was sent to is never asked.
      expect(
        asked.map((one) => one.url),
        location,
      ).toEqual([ASSET])
      expect(files).toEqual([])
    }
  })

  it("follows a redirect that names only a path, on the host that sent it", async () => {
    const moved = "https://github.com/user-attachments/assets/moved"
    const { result, asked } = await fetched(
      { [ASSET]: redirect("/user-attachments/assets/moved"), [moved]: image() },
      ASSET,
    )
    expect(result).toMatchObject({ ok: true })
    expect(asked.map((one) => one.url)).toEqual([ASSET, moved])
  })

  it("follows three redirects and no more, and one without an address not at all (spec 20.9)", async () => {
    const hop = (number: number) => `https://objects.githubusercontent.com/hop/${number}`
    const chain = (length: number) =>
      Object.fromEntries([
        [ASSET, redirect(hop(1))],
        ...Array.from({ length }, (_unused, index) => [
          hop(index + 1),
          index + 1 === length ? image() : redirect(hop(index + 2)),
        ]),
      ])
    expect((await fetched(chain(3), ASSET)).result).toMatchObject({ ok: true })
    const four = await fetched(chain(4), ASSET)
    expect(four.result).toEqual({ ok: false, reason: "it was sent on more than 3 times" })
    expect(four.asked).toHaveLength(4)
    const nowhere = await fetched({ [ASSET]: new Response(null, { status: 302 }) }, ASSET)
    expect(nowhere.result).toEqual({ ok: false, reason: "GitHub sent it elsewhere without saying where" })
  })

  it("MIG-G: gives the reason when GitHub does not hand the upload out, and leaves no file (spec 20.5)", async () => {
    const cases: [Response, string][] = [
      [
        new Response("Not Found", { status: 404, headers: { "content-type": "text/plain" } }),
        "GitHub answered 404: the upload is gone, or it is one that cannot be read without signing in",
      ],
      [
        new Response(null, { status: 403 }),
        "GitHub answered 403: the upload is not open to a request without credentials",
      ],
      [
        new Response(null, { status: 401 }),
        "GitHub answered 401: the upload is not open to a request without credentials",
      ],
      [new Response(null, { status: 500 }), "GitHub answered 500"],
      [new Response(null, { status: 429 }), "GitHub answered 429"],
      [
        new Response("<html>Sign in</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }),
        "the answer was a page, not a file",
      ],
    ]
    for (const [response, reason] of cases) {
      const { result, files } = await fetched({ [ASSET]: response }, ASSET)
      expect(result).toEqual({ ok: false, reason })
      expect(files).toEqual([])
    }
  })

  it("takes no file that is larger than the limit, whether its length is announced or not (spec 20.9)", async () => {
    const announced = await fetched({ [ASSET]: image("x".repeat(20), { "content-length": "20" }) }, ASSET, {
      maxBytes: 10,
    })
    expect(announced.result).toEqual({ ok: false, reason: "it is larger than 0 MB" })
    expect(announced.files).toEqual([])
    // A file that says it is too large is not begun: nothing of it is read.
    let pulled = 0
    const unread = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled += 1
          controller.enqueue(new TextEncoder().encode("x".repeat(20)))
          controller.close()
        },
      },
      { highWaterMark: 0 },
    )
    const headers = { "content-type": "image/png", "content-length": "20" }
    const refused = await fetched({ [ASSET]: new Response(unread, { status: 200, headers }) }, ASSET, { maxBytes: 10 })
    expect(refused.result).toEqual({ ok: false, reason: "it is larger than 0 MB" })
    expect(pulled).toBe(0)

    const pieces = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let piece = 0; piece < 5; piece += 1) {
          controller.enqueue(new TextEncoder().encode("12345"))
        }
        controller.close()
      },
    })
    const silent = await fetched(
      { [ASSET]: new Response(pieces, { status: 200, headers: { "content-type": "image/png" } }) },
      ASSET,
      {
        maxBytes: 12,
      },
    )
    expect(silent.result).toEqual({ ok: false, reason: "it is larger than 0 MB" })
    // What was begun is removed.
    expect(silent.files).toEqual([])
    const exact = await fetched({ [ASSET]: image("x".repeat(10)) }, ASSET, { maxBytes: 10 })
    expect(exact.result).toMatchObject({ ok: true, bytes: 10 })
    expect(DOWNLOAD_LIMITS).toEqual({ maxBytes: 100 * 1024 * 1024, timeoutMs: 60_000, maxRedirects: 3 })
  })

  it("gives up on an upload that does not arrive in time, also in the middle of it", async () => {
    const never: Answer = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")))
      })
    const silent = await fetched({ [ASSET]: never }, ASSET, { timeoutMs: 20 })
    expect(silent.result).toEqual({ ok: false, reason: "it did not arrive within 0.02 seconds" })

    const stalling: Answer = (_url, init) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("the beginning"))
            init?.signal?.addEventListener("abort", () =>
              controller.error(new DOMException("timed out", "TimeoutError")),
            )
          },
        }),
        { status: 200, headers: { "content-type": "image/png" } },
      )
    const half = await fetched({ [ASSET]: stalling }, ASSET, { timeoutMs: 20 })
    expect(half.result).toEqual({ ok: false, reason: "it did not arrive within 0.02 seconds" })
    expect(half.files).toEqual([])
  })

  it("gives the reason when the connection fails", async () => {
    const broken: Answer = () => {
      throw new TypeError("fetch failed")
    }
    const { result, files } = await fetched({ [ASSET]: broken }, ASSET)
    expect(result).toEqual({ ok: false, reason: "the connection failed" })
    expect(files).toEqual([])
  })

  it("stores an upload without content as an empty file", async () => {
    const { result, read } = await fetched(
      { [ASSET]: new Response(null, { status: 200, headers: { "content-type": "text/plain" } }) },
      ASSET,
    )
    expect(result).toEqual({ ok: true, bytes: 0, contentType: "text/plain", fileName: null })
    expect(await read()).toBe("")
  })

  it("ends the migration, and leaves no file, when the user ends the run", async () => {
    const folder = await workFolder()
    const controller = new AbortController()
    const interrupted: typeof fetch = async (_input, init) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(stream) {
            stream.enqueue(new TextEncoder().encode("the beginning"))
            init?.signal?.addEventListener("abort", () => stream.error(new DOMException("aborted", "AbortError")))
            controller.abort()
          },
        }),
        { status: 200, headers: { "content-type": "image/png" } },
      )
    const failure = await rejectionOf(
      downloadUpload(ASSET, join(folder, "download"), {
        fetch: interrupted,
        signal: controller.signal,
        limits: DOWNLOAD_LIMITS,
      }),
    )
    expect(failure.code).toBe("CANCELLED")
    expect(await readdir(folder)).toEqual([])
  })
})

describe("the name of a downloaded upload", () => {
  const answer = (contentType: string | null, fileName: string | null = null) => ({ contentType, fileName })

  it("is the one the answer gives, else the last part of the address when that is a file name", () => {
    expect(suggestedName(FILE, "the notes", answer("text/markdown", "My notes.md"))).toBe("My notes.md")
    expect(suggestedName(FILE, "the notes", answer("text/markdown"))).toBe("notes.md")
    expect(suggestedName(USER_IMAGE, "A shot", answer("image/png"))).toBe("123456-abc.png")
    expect(suggestedName("https://github.com/user-attachments/files/1/My%20report.pdf", "", answer(null))).toBe(
      "My report.pdf",
    )
    expect(suggestedName("https://github.com/user-attachments/files/1/bad%ZZname.txt", "", answer(null))).toBe(
      "bad%ZZname.txt",
    )
  })

  it("is what the reference called an upload that has only an identifier, with the ending of its type", () => {
    expect(suggestedName(ASSET, "The login page", answer("image/png"))).toBe("The login page.png")
    expect(suggestedName(ASSET, "Screenshot 2026-01-02 at 10.11.12", answer("image/jpeg"))).toBe(
      "Screenshot 2026-01-02 at 10.11.12.jpg",
    )
    expect(suggestedName(ASSET, "demo", answer("video/quicktime"))).toBe("demo.mov")
    // The word GitHub puts there by itself says nothing: the file is an attachment like any other.
    expect(suggestedName(ASSET, "image", answer("image/png"))).toBe("attachment.png")
    expect(suggestedName(ASSET, "", answer("application/pdf"))).toBe("attachment.pdf")
    expect(suggestedName(ASSET, "", answer("application/x-unknown"))).toBe("attachment")
    expect(suggestedName(ASSET, "notes", answer(null))).toBe("notes")
  })
})
