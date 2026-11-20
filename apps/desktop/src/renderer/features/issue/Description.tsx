import type { IssueEntry } from "@/stores/issue-store"
import { MarkdownRegion, type MarkdownRegionProps } from "./MarkdownRegion"

type Shared = Pick<MarkdownRegionProps, "attachments" | "onOpenLink" | "onOpenAttachment">

/** The description of an issue (spec 12.5): rendered in Preview, edited in Write. */
export function Description({ id, entry, ...shared }: { id: number; entry: IssueEntry } & Shared) {
  if (entry.detail === null) {
    return null
  }
  return (
    <section aria-labelledby={`description-title-${id}`}>
      <MarkdownRegion
        id={id}
        region="description"
        entry={entry}
        saved={entry.detail.description.text}
        label="Description"
        switcher="always"
        emptyText="No description."
        title={
          <h3 id={`description-title-${id}`} className="text-sm font-semibold">
            Description
          </h3>
        }
        {...shared}
      />
    </section>
  )
}
