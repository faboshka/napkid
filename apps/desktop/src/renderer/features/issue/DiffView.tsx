import { unifiedMergeView } from "@codemirror/merge"
import { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"
import { editorTheme } from "./MarkdownEditor"

export interface DiffViewProps {
  /** The older text. */
  readonly before: string
  /** The newer text. */
  readonly after: string
  /** The accessible name of the view. */
  readonly label: string
  readonly className?: string
}

// The colors of the difference, from the theme tokens (spec 12.11). The package's own are fixed values.
const diffTheme = EditorView.theme({
  "&.cm-merge-b .cm-changedLine, .cm-inlineChangedLine": { backgroundColor: "var(--diff-added)" },
  ".cm-deletedChunk": { backgroundColor: "var(--diff-removed)" },
  "&.cm-merge-b .cm-changedText": { background: "none", backgroundColor: "var(--diff-added-strong)" },
  ".cm-deletedChunk .cm-deletedText, &.cm-merge-b .cm-deletedText": {
    background: "none",
    backgroundColor: "var(--diff-removed-strong)",
  },
  "&.cm-merge-b .cm-changedLineGutter": { background: "var(--diff-added-strong)" },
  ".cm-deletedLineGutter": { background: "var(--diff-removed-strong)" },
  ".cm-inlineChangedLineGutter": { background: "var(--ring)" },
  ".cm-gutters": { backgroundColor: "var(--background)", border: "none" },
  ".cm-collapsedLines": { color: "var(--muted-foreground)", background: "var(--muted)" },
})

/**
 * The difference between two versions of a text (spec 9.5, P7): the newer one, with what the older one
 * had instead shown above each change. Read-only. Like the editor it lives in a shadow tree, where
 * CodeMirror's styles are no matter for the content policy (ADR 0015).
 */
export function DiffView({ before, after, label, className }: DiffViewProps) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = host.current
    if (element === null) {
      return
    }
    const root = element.shadowRoot ?? element.attachShadow({ mode: "open" })
    const view = new EditorView({
      root,
      parent: root,
      state: EditorState.create({
        doc: after,
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.lineWrapping,
          unifiedMergeView({
            original: before,
            mergeControls: false,
            // Deleted lines are fragments; coloring them as Markdown misleads more than it helps.
            syntaxHighlightDeletions: false,
            collapseUnchanged: { margin: 3, minSize: 6 },
          }),
          editorTheme,
          diffTheme,
          EditorView.contentAttributes.of({ "aria-label": label, tabindex: "0" }),
        ],
      }),
    })
    return () => view.destroy()
  }, [before, after, label])

  return <div ref={host} data-slot="diff-view" className={cn("min-h-24", className)} />
}
