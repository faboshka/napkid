import { Writable } from "node:stream"
import { describe, expect, it } from "vitest"
import { lineWriter } from "./console.ts"

const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

describe("the lines the program writes", () => {
  it("arrive one to a line", async () => {
    const written: string[] = []
    const stream = new Writable({
      write(chunk: Buffer, _encoding, done) {
        written.push(chunk.toString("utf8"))
        done()
      },
    })
    const out = lineWriter(stream)
    out("Reading the project...")
    out("")
    out("Project: Projekt \u00dc")
    await turn()
    expect(written.join("")).toBe("Reading the project...\n\nProject: Projekt \u00dc\n")
  })

  it("are lost, and nothing else happens, when nobody reads them any more", async () => {
    // What a pipe does whose other end is gone.
    const stream = new Writable({
      write(_chunk, _encoding, done) {
        done(Object.assign(new Error("write EPIPE"), { code: "EPIPE" }))
      },
    })
    const out = lineWriter(stream)
    out("Writing workspace...")
    await turn()
    // A stream that failed and has nobody to tell would have ended the process by now.
    out("Validating workspace...")
    await turn()
    expect(stream.listenerCount("error")).toBe(1)
    expect(stream.destroyed).toBe(true)
  })
})
