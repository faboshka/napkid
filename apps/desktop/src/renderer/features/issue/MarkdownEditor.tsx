import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { markdown } from "@codemirror/lang-markdown"
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import { Annotation, EditorState, Prec, type Range } from "@codemirror/state"
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  keymap,
  placeholder,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view"
import { tags } from "@lezer/highlight"
import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"

export interface MarkdownEditorProps {
  /** The text to show. The editor follows it when it changes from outside, for example in another view. */
  readonly value: string
  readonly onChange: (text: string) => void
  /** Ctrl/Cmd+S and Ctrl/Cmd+Enter inside the editor (spec 12.10). */
  readonly onSave: () => void
  /** Where the cursor is, whenever it moves: a reference to an attachment is put there (spec 8.6). */
  readonly onCursor?: (position: number) => void
  /** The accessible name of the text box. */
  readonly label: string
  readonly autoFocus?: boolean
  readonly className?: string
}

// Every color is a theme token (spec 12.11). The tokens are custom properties of the page, and those are
// inherited into the shadow tree the editor lives in.
export const editorTheme = EditorView.theme({
  "&": {
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
    border: "1px solid var(--input)",
    borderRadius: "calc(var(--radius) - 2px)",
    fontSize: "0.875rem",
    height: "100%",
  },
  "&.cm-focused": { outline: "3px solid color-mix(in srgb, var(--ring) 50%, transparent)", borderColor: "var(--ring)" },
  ".cm-scroller": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
    lineHeight: "1.5",
    overflow: "auto",
  },
  ".cm-content": { padding: "0.5rem 0", caretColor: "var(--foreground)", minHeight: "8rem" },
  ".cm-line": { padding: "0 0.75rem" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--accent)",
  },
  ".cm-placeholder": { color: "var(--muted-foreground)" },
})

const highlighting = HighlightStyle.define([
  { tag: tags.heading, fontWeight: "700" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], textDecoration: "underline" },
  { tag: [tags.monospace, tags.processingInstruction, tags.meta, tags.quote], color: "var(--muted-foreground)" },
])

/** Marks a change that puts text from outside into the editor, as opposed to one the user made in it. */
const fromOutside = Annotation.define<boolean>()

/**
 * The smallest replacement that turns one text into another: what differs between their common start
 * and their common end. Text that arrives from outside is applied this way, so that the cursor and the
 * undo history stay with the text around the change.
 */
export function minimalChange(current: string, next: string): { from: number; to: number; insert: string } {
  const limit = Math.min(current.length, next.length)
  let start = 0
  while (start < limit && current.charCodeAt(start) === next.charCodeAt(start)) {
    start += 1
  }
  let currentEnd = current.length
  let nextEnd = next.length
  while (currentEnd > start && nextEnd > start && current.charCodeAt(currentEnd - 1) === next.charCodeAt(nextEnd - 1)) {
    currentEnd -= 1
    nextEnd -= 1
  }
  return { from: start, to: currentEnd, insert: next.slice(start, nextEnd) }
}

// Each line takes its direction from its own text, so left-to-right and right-to-left lines can be
// mixed in one description (spec 12.12).
const autoDirection = Decoration.line({ attributes: { dir: "auto" } })
const lineDirections = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = this.build(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = this.build(update.view)
      }
    }
    build(view: EditorView): DecorationSet {
      const lines: Range<Decoration>[] = []
      for (const { from, to } of view.visibleRanges) {
        for (let position = from; position <= to; ) {
          const line = view.state.doc.lineAt(position)
          lines.push(autoDirection.range(line.from))
          position = line.to + 1
        }
      }
      return Decoration.set(lines)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

/**
 * The Markdown editor (spec 12.6): CodeMirror with highlighting, undo and redo, and the platform's own
 * keyboard and clipboard behavior.
 *
 * It lives in a shadow tree. CodeMirror adds its styles to the place it is mounted in: in the page
 * that is a style element, which the content policy refuses; in a shadow tree it is a style sheet
 * object, which the policy has no objection to (ADR 0015).
 */
export function MarkdownEditor({
  value,
  onChange,
  onSave,
  onCursor,
  label,
  autoFocus,
  className,
}: MarkdownEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  // The editor is created once; it reaches the handlers of the latest render through this.
  const handlers = useRef({ onChange, onSave, onCursor })
  handlers.current = { onChange, onSave, onCursor }
  const initial = useRef({ value, label, autoFocus })

  useEffect(() => {
    const element = host.current
    if (element === null) {
      return
    }
    const root = element.shadowRoot ?? element.attachShadow({ mode: "open" })
    const save = () => {
      handlers.current.onSave()
      return true
    }
    const created = new EditorView({
      root,
      parent: root,
      state: EditorState.create({
        doc: initial.current.value,
        extensions: [
          history(),
          drawSelection(),
          EditorView.lineWrapping,
          EditorView.perLineTextDirection.of(true),
          lineDirections,
          placeholder("Write in Markdown"),
          // Before the standard keys, where Ctrl/Cmd+Enter would insert a line.
          Prec.high(
            keymap.of([
              { key: "Mod-s", run: save },
              { key: "Mod-Enter", run: save },
              {
                // Escape leaves the field (spec 12.10); the page decides what a second Escape does.
                key: "Escape",
                run: (target) => {
                  target.contentDOM.blur()
                  return true
                },
              },
            ]),
          ),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown(),
          syntaxHighlighting(highlighting),
          editorTheme,
          // No spellcheck: its dictionaries would be downloaded (spec 14.5).
          EditorView.contentAttributes.of({ "aria-label": initial.current.label, spellcheck: "false" }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.annotation(fromOutside))) {
              handlers.current.onChange(update.state.doc.toString())
            }
            if (update.selectionSet || update.docChanged || update.focusChanged) {
              handlers.current.onCursor?.(update.state.selection.main.head)
            }
          }),
        ],
      }),
    })
    view.current = created
    if (initial.current.autoFocus === true) {
      created.focus()
    }
    return () => {
      created.destroy()
      view.current = null
    }
  }, [])

  useEffect(() => {
    const current = view.current
    // Text that arrives from outside replaces what the editor holds; text it reported itself is already there.
    const held = current?.state.doc.toString()
    if (current !== null && held !== undefined && held !== value) {
      const change = minimalChange(held, value)
      const head = current.state.selection.main.head
      // Text that is put exactly where the cursor stands, such as a reference, leaves the cursor behind it.
      const atCursor = change.from === change.to && change.from === head
      current.dispatch({
        changes: change,
        ...(atCursor ? { selection: { anchor: head + change.insert.length } } : {}),
        annotations: fromOutside.of(true),
      })
    }
  }, [value])

  return <div ref={host} data-slot="markdown-editor" className={cn("min-h-40", className)} />
}
