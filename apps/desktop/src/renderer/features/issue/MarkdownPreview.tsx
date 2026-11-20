import { attachmentNameOf, attachmentUrl, inlineImageType } from "@napkid/contracts"
import { ImageOff } from "lucide-react"
import type { ComponentProps, KeyboardEvent, ReactNode } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "@/lib/utils"

/** What the preview needs to know to show the attachments of an issue (spec 8.6, 14.4). */
export interface PreviewAttachments {
  readonly workspaceId: string
  readonly issueId: number
  /** The files that are there. `null` while that is not known yet: then no image is requested. */
  readonly names: ReadonlySet<string> | null
}

export interface MarkdownPreviewProps {
  readonly text: string
  /** A link was clicked. The page never follows one itself (spec 14.6). */
  readonly onOpenLink: (url: string) => void
  readonly attachments?: PreviewAttachments
  /** A link to an attachment of the issue was clicked: it is shown in the file manager (spec 14.4). */
  readonly onOpenAttachment?: (name: string) => void
  readonly className?: string
}

function Placeholder({ alt, address, note }: { alt: string | undefined; address: string; note?: string }) {
  return (
    <span className="markdown-image">
      <ImageOff aria-hidden="true" />
      <span>
        Image{alt === undefined || alt === "" ? "" : `: ${alt}`}
        {address === "" ? "" : ` (${address})`}
        {note === undefined ? "" : ` - ${note}`}
      </span>
    </span>
  )
}

/** An element with the role of a link and no address of its own: whatever it stands for, a click can only report it. */
function Reporting({ title, onActivate, children }: { title: string; onActivate: () => void; children: ReactNode }) {
  const activate = (event: { preventDefault(): void }) => {
    event.preventDefault()
    onActivate()
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: an anchor with an address would let the page follow it; this one only reports the click.
    <span
      role="link"
      tabIndex={0}
      title={title}
      onClick={activate}
      onAuxClick={activate}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Enter") {
          activate(event)
        }
      }}
    >
      {children}
    </span>
  )
}

/**
 * Renders a description or an update (spec 12.6) under the safety rules of spec 14.4 and 14.6: Markdown
 * is untrusted input. Raw HTML in it is shown as the text it is, never as elements. The only image that
 * is ever requested is an attachment of this issue, of a type that is shown inline, from the app's own
 * attachment protocol; every other image is its alternative text and its address. A link does nothing
 * but report that it was clicked.
 */
export function MarkdownPreview({ text, onOpenLink, attachments, onOpenAttachment, className }: MarkdownPreviewProps) {
  const attachmentOf = (address: string): string | null =>
    attachments === undefined ? null : attachmentNameOf(address, attachments.issueId)

  function image({ alt, src }: ComponentProps<"img">) {
    const address = typeof src === "string" ? src : ""
    const name = attachmentOf(address)
    if (attachments === undefined || name === null || inlineImageType(name) === null || attachments.names === null) {
      return <Placeholder alt={alt} address={address} />
    }
    if (!attachments.names.has(name)) {
      return <Placeholder alt={alt} address={address} note="the file is missing" />
    }
    return <img src={attachmentUrl(attachments.workspaceId, attachments.issueId, name)} alt={alt ?? ""} />
  }

  return (
    <div className={cn("markdown", className)}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        // Addresses are kept as written, so that a link napkid will not open can still be read and
        // copied. That is safe because no element below hands an address from the text to the page.
        urlTransform={(url) => url}
        components={{
          img: image,
          a({ href, children }) {
            if (href === undefined || href === "") {
              return <span>{children}</span>
            }
            // A reference inside the text, such as a footnote, moves within the page.
            if (href.startsWith("#")) {
              return <a href={href}>{children}</a>
            }
            const name = attachmentOf(href)
            if (name !== null && onOpenAttachment !== undefined) {
              return (
                <Reporting title={`Show ${name} in the file manager`} onActivate={() => onOpenAttachment(name)}>
                  {children}
                </Reporting>
              )
            }
            return (
              <Reporting title={href} onActivate={() => onOpenLink(href)}>
                {children}
              </Reporting>
            )
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
