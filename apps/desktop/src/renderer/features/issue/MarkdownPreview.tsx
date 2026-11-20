import { ImageOff } from "lucide-react"
import type { ComponentProps, KeyboardEvent } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "@/lib/utils"

export interface MarkdownPreviewProps {
  readonly text: string
  /** A link was clicked. The page never follows one itself (spec 14.6). */
  readonly onOpenLink: (url: string) => void
  readonly className?: string
}

/**
 * An image is never loaded in this phase: a remote one must not be fetched (spec 14.4), and files of
 * the workspace are not served to the page yet. What the author wrote stays readable.
 */
function ImageAsText({ alt, src }: ComponentProps<"img">) {
  const address = typeof src === "string" ? src : ""
  return (
    <span className="markdown-image">
      <ImageOff aria-hidden="true" />
      <span>
        Image{alt === undefined || alt === "" ? "" : `: ${alt}`}
        {address === "" ? "" : ` (${address})`}
      </span>
    </span>
  )
}

/**
 * Renders a description (spec 12.6) under the safety rules of spec 14.4 and 14.6: Markdown is untrusted
 * input. Raw HTML in it is shown as the text it is, never as elements; no image is fetched; and a link
 * does nothing but report that it was clicked.
 */
export function MarkdownPreview({ text, onOpenLink, className }: MarkdownPreviewProps) {
  return (
    <div className={cn("markdown", className)}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        // Addresses are kept as written, so that a link napkid will not open can still be read and
        // copied. That is safe because neither element below hands an address to the page.
        urlTransform={(url) => url}
        components={{
          img: ImageAsText,
          a({ href, children }) {
            if (href === undefined || href === "") {
              return <span>{children}</span>
            }
            // A reference inside the description, such as a footnote, moves within the page.
            if (href.startsWith("#")) {
              return <a href={href}>{children}</a>
            }
            const open = (event: { preventDefault(): void }) => {
              event.preventDefault()
              onOpenLink(href)
            }
            // The element carries no address of its own: whatever the scheme, a click can only ask.
            return (
              // biome-ignore lint/a11y/useSemanticElements: an anchor with an address would let the page follow it; this one only reports the click.
              <span
                role="link"
                tabIndex={0}
                title={href}
                onClick={open}
                onAuxClick={open}
                onKeyDown={(event: KeyboardEvent) => {
                  if (event.key === "Enter") {
                    open(event)
                  }
                }}
              >
                {children}
              </span>
            )
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
