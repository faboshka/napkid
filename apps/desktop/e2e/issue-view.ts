import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { crc32, deflateSync } from "node:zlib"
import type { Locator, Page } from "@playwright/test"
import { expect } from "./app"

// What the tests of the issue view share: where things are on screen and on disk.

export const panelOf = (page: Page): Locator => page.getByRole("complementary", { name: "Issue panel" })

const padded = (id: number): string => String(id).padStart(6, "0")
export const issuePath = (folder: string, id = 1): string => join(folder, `${padded(id)}.md`)
export const issueText = (folder: string, id = 1): Promise<string> => readFile(issuePath(folder, id), "utf8")
export const historyFolder = (folder: string, id = 1): string => join(folder, ".napkid", "history", padded(id))
export const attachmentFolder = (folder: string, id = 1): string => join(folder, "attachments", padded(id))
export const draftFiles = (folder: string): Promise<string[]> =>
  readdir(join(folder, ".napkid", "recovery", "drafts")).catch(() => [])

/** How many revisions the history of an issue holds. */
export const revisions = async (folder: string, id = 1): Promise<number> =>
  (await readdir(historyFolder(folder, id))).filter((name) => name.endsWith(".md")).length

export async function openPanel(page: Page, id = 1): Promise<Locator> {
  await page.getByRole("button", { name: new RegExp(`^Issue ${id}:`) }).click()
  const panel = panelOf(page)
  await expect(panel.getByRole("article", { name: `Issue ${id}` })).toBeVisible()
  return panel
}

/** Collects what the page reports as errors, which is where a refusal by the content policy shows up. */
export function pageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text())
    }
  })
  page.on("pageerror", (error) => errors.push(error.message))
  return errors
}

/** A valid PNG image of one pixel. */
export function png(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const check = Buffer.alloc(4)
    check.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1, 0)
  header.writeUInt32BE(1, 4)
  header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 255]))),
    chunk("IEND", Buffer.alloc(0)),
  ])
}
