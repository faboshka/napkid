import { type Fence, fenceAfter } from "../migration/text.ts"

// The uploads of GitHub in a description or a comment (migrator spec 20.6): which addresses are
// one, in which ways a text refers to one, and how such a reference is rewritten. Nothing else in a
// text is touched: other links, code, and what is inside a code fence stay as they are.

/** The forms the address of an upload has. They were seen against GitHub in M1; the last one was not. */
export type UploadForm =
  | "github.com/user-attachments/assets"
  | "github.com/user-attachments/files"
  | "github.com/OWNER/REPO/assets"
  | "user-images.githubusercontent.com"
  | "github.com/OWNER/REPO/files"

const SEGMENT = "[A-Za-z0-9._~%-]+"
const FORMS: readonly [UploadForm, RegExp][] = [
  ["github.com/user-attachments/assets", new RegExp(`^https://github\\.com/user-attachments/assets/${SEGMENT}$`)],
  ["github.com/user-attachments/files", new RegExp(`^https://github\\.com/user-attachments/files/\\d+/${SEGMENT}$`)],
  ["github.com/OWNER/REPO/assets", new RegExp(`^https://github\\.com/${SEGMENT}/${SEGMENT}/assets/\\d+/${SEGMENT}$`)],
  ["github.com/OWNER/REPO/files", new RegExp(`^https://github\\.com/${SEGMENT}/${SEGMENT}/files/\\d+/${SEGMENT}$`)],
  ["user-images.githubusercontent.com", new RegExp(`^https://user-images\\.githubusercontent\\.com/\\d+/${SEGMENT}$`)],
]

/**
 * The form of an address that is an upload of GitHub, or null for every other address. An address
 * with a query or a fragment is none: a signed address expires, and nothing else has one.
 */
export function uploadForm(url: string): UploadForm | null {
  return FORMS.find(([, pattern]) => pattern.test(url))?.[0] ?? null
}

/** A reference to an upload, as it stands in a text. */
export type Reference =
  /** `![alt](address)`, or an `<img>` element. */
  | { readonly kind: "image"; readonly url: string; readonly label: string }
  /** `[text](address)`. */
  | { readonly kind: "link"; readonly url: string; readonly label: string }
  /** `[![alt](address)](address)`: an image that links to an upload, usually to itself. */
  | { readonly kind: "linked image"; readonly url: string; readonly label: string; readonly target: string }
  /** `[label]: address`, the definition that a reference-style link points to. */
  | { readonly kind: "definition"; readonly url: string }
  /** The address in an attribute of another element, or where a link could not be read as one. */
  | { readonly kind: "address"; readonly url: string }
  /** The address by itself, or between angle brackets. */
  | { readonly kind: "bare"; readonly url: string }

/** What becomes of an upload: its reference stays, points to a local file, or goes. */
export type Resolution =
  | { readonly kind: "keep" }
  /** `path` is the destination napkid uses; `reference` the whole Markdown for an address that stood by itself. */
  | { readonly kind: "local"; readonly path: string; readonly reference: string; readonly image: boolean }
  | { readonly kind: "remove" }

// One alternative for each way a reference is written, tried in this order at every place of a
// line. A code span comes first, so that nothing inside one is ever taken for a reference.
const ADDRESS = "https://(?:github\\.com|user-images\\.githubusercontent\\.com)/[^\\s()<>\"'\\]\\\\`]+"
/** `(address)` or `(address "title")`, with the address under a name. */
const destination = (name: string) => `\\(\\s*<?(?<${name}>${ADDRESS})>?(?:\\s+"[^"]*")?\\s*\\)`
const SCANNER = new RegExp(
  [
    "(?<code>(?<ticks>`+)[^`]*\\k<ticks>)",
    "(?<img><img\\b[^>]*>)",
    `(?<linked>\\[!\\[(?<linkedAlt>[^\\]]*)\\]${destination("linkedImage")}\\]${destination("linkedTarget")})`,
    `(?<image>!\\[(?<imageAlt>[^\\]]*)\\]${destination("imageUrl")})`,
    `(?<link>\\[(?<linkText>[^\\[\\]]*)\\]${destination("linkUrl")})`,
    `(?<attribute>(?<attributeStart>\\b(?:href|src)=(?<quote>["']))(?<attributeUrl>${ADDRESS})\\k<quote>)`,
    `(?<destination>(?<destinationStart>\\]\\(\\s*<?)(?<destinationUrl>${ADDRESS}))`,
    `(?<autolink><(?<autolinkUrl>${ADDRESS})>)`,
    `(?<bare>${ADDRESS})`,
  ].join("|"),
  "gi",
)
const DEFINITION = new RegExp(`^( {0,3}\\[[^\\]]+\\]:\\s*)<?(${ADDRESS})>?(.*)$`)

function attribute(tag: string, name: string): string | null {
  const found = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)
  return found === null ? null : (found[1] ?? found[2] ?? "")
}

/** A label that says something: not empty, and not the word GitHub puts there by itself. */
export function useful(label: string): string {
  const text = label.trim()
  return /^(?:image|img)$/i.test(text) ? "" : text
}

const escaped = (label: string) => label.replace(/[[\]\\]/g, "\\$&")

function rewritten(reference: Reference, resolve: (reference: Reference) => Resolution, source: string): string {
  const resolution = resolve(reference)
  if (resolution.kind === "keep") {
    return source
  }
  if (resolution.kind === "remove") {
    // What a reader would miss stays: the text of a link, the description of an image (spec 20.4).
    return "label" in reference ? useful(reference.label) : ""
  }
  switch (reference.kind) {
    case "image":
      // A file that napkid does not show inline is linked, whatever it was written as.
      return `${resolution.image ? "!" : ""}[${escaped(reference.label)}](${resolution.path})`
    case "link":
      return `[${reference.label}](${resolution.path})`
    case "linked image": {
      const target = resolve({ kind: "address", url: reference.target })
      const image = `${resolution.image ? "!" : ""}[${escaped(reference.label)}](${resolution.path})`
      return target.kind === "local" && target.path !== resolution.path ? `[${image}](${target.path})` : image
    }
    case "definition":
    case "address":
      return resolution.path
    case "bare":
      return resolution.reference
  }
}

/** The punctuation that ends a sentence, where it follows an address written by itself: no part of the address. */
function withoutSentenceEnd(url: string): [string, string] {
  const end = /[.,;:!?]+$/.exec(url)?.[0] ?? ""
  return [url.slice(0, url.length - end.length), end]
}

function rewriteLine(line: string, resolve: (reference: Reference) => Resolution): string | null {
  const definition = DEFINITION.exec(line)
  if (definition !== null && uploadForm(definition[2] ?? "") !== null) {
    const resolution = resolve({ kind: "definition", url: definition[2] ?? "" })
    if (resolution.kind === "remove") {
      return null
    }
    return resolution.kind === "keep" ? line : `${definition[1]}${resolution.path}${definition[3]}`
  }
  return line.replace(SCANNER, (source: string, ...rest: unknown[]) => {
    const groups = rest.at(-1) as Record<string, string | undefined>
    const known = (url: string | undefined): url is string => url !== undefined && uploadForm(url) !== null
    if (groups.img !== undefined) {
      const url = attribute(source, "src")
      return known(url ?? undefined)
        ? rewritten({ kind: "image", url: url ?? "", label: attribute(source, "alt") ?? "" }, resolve, source)
        : source
    }
    if (groups.linked !== undefined) {
      if (!known(groups.linkedImage)) {
        return source
      }
      const target = known(groups.linkedTarget) ? groups.linkedTarget : groups.linkedImage
      return rewritten(
        { kind: "linked image", url: groups.linkedImage, label: groups.linkedAlt ?? "", target },
        resolve,
        source,
      )
    }
    if (groups.image !== undefined) {
      return known(groups.imageUrl)
        ? rewritten({ kind: "image", url: groups.imageUrl, label: groups.imageAlt ?? "" }, resolve, source)
        : source
    }
    if (groups.link !== undefined) {
      return known(groups.linkUrl)
        ? rewritten({ kind: "link", url: groups.linkUrl, label: groups.linkText ?? "" }, resolve, source)
        : source
    }
    if (groups.attribute !== undefined) {
      const quote = groups.quote ?? '"'
      return known(groups.attributeUrl)
        ? `${groups.attributeStart}${rewritten({ kind: "address", url: groups.attributeUrl }, resolve, groups.attributeUrl)}${quote}`
        : source
    }
    if (groups.destination !== undefined) {
      return known(groups.destinationUrl)
        ? `${groups.destinationStart}${rewritten({ kind: "address", url: groups.destinationUrl }, resolve, groups.destinationUrl)}`
        : source
    }
    if (groups.autolink !== undefined) {
      return known(groups.autolinkUrl) ? rewritten({ kind: "bare", url: groups.autolinkUrl }, resolve, source) : source
    }
    // What is left is an address by itself, or a code span, which is matched whole so that nothing
    // inside it is looked at, and which is no address.
    const [url, end] = withoutSentenceEnd(source)
    return known(url) ? `${rewritten({ kind: "bare", url }, resolve, url)}${end}` : source
  })
}

/**
 * A text with every reference to an upload rewritten as `resolve` decides. A reference inside a
 * code fence or a code span is text and is not asked about. Where a reference is removed, the line
 * it stood on stays, without space at its end; the definition of a reference-style link goes whole.
 */
export function rewriteReferences(text: string, resolve: (reference: Reference) => Resolution): string {
  let open: Fence | null = null
  const lines: string[] = []
  for (const line of text.split("\n")) {
    const wasOpen = open !== null
    open = fenceAfter(open, line)
    if (wasOpen || open !== null) {
      lines.push(line)
      continue
    }
    const changed = rewriteLine(line, resolve)
    if (changed !== null) {
      lines.push(changed === line ? line : changed.trimEnd())
    }
  }
  return lines.join("\n")
}

/** Every reference to an upload in a text, in the order they stand. */
export function referencesIn(text: string): Reference[] {
  const found: Reference[] = []
  rewriteReferences(text, (reference) => {
    found.push(reference)
    return { kind: "keep" }
  })
  return found
}
