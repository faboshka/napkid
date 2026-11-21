import type { IssueDetail, WorkspaceConfig } from "@napkid/contracts"
import { TriangleAlert, X } from "lucide-react"
import { type KeyboardEvent, useId, useRef, useState } from "react"
import { caseTwin } from "@/features/settings/model"
import { useIssues, useWorkspace } from "@/app/stores"
import { Input, Select } from "@/components/ui/input"

export interface FieldProps {
  readonly id: number
  readonly detail: IssueDetail
  readonly config: WorkspaceConfig
  readonly disabled: boolean
}

/**
 * The title (spec 8.3): saved on Enter or when the focus leaves the field; Escape puts the saved title
 * back. A title that could not be saved stays in the field, next to the reason.
 */
export function TitleField({ id, detail, disabled }: Omit<FieldProps, "config">) {
  const applyChange = useIssues((state) => state.applyChange)
  // What the user has typed and the title it replaces, while the two differ.
  const [draft, setDraft] = useState<{ text: string; seen: string } | null>(null)
  const latestTitle = useRef(detail.title)
  latestTitle.current = detail.title
  const reverted = useRef(false)
  /** The text of the last attempt that was refused. */
  const refused = useRef<string | null>(null)

  async function commit(by: "enter" | "blur") {
    if (reverted.current) {
      reverted.current = false
      return
    }
    // Leaving the field does not repeat an attempt that was just refused: the reason is on screen, and
    // dismissing it with the mouse would otherwise bring it straight back.
    if (draft === null || (by === "blur" && refused.current === draft.text)) {
      return
    }
    if (draft.text.trim() === detail.title) {
      setDraft(null)
      return
    }
    const saved = await applyChange(id, { type: "set-title", value: draft.text, seen: draft.seen })
    refused.current = saved ? null : draft.text
    // After a refusal the text stays, based on the title as it is now, so the next attempt is a decision.
    setDraft(saved ? null : { text: draft.text, seen: latestTitle.current })
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault()
      void commit("enter")
    } else if (event.key === "Escape") {
      // Handled here, so that this Escape does not also close the panel.
      event.stopPropagation()
      reverted.current = draft !== null
      refused.current = null
      setDraft(null)
      event.currentTarget.blur()
      reverted.current = false
    }
  }

  return (
    <Input
      dir="auto"
      aria-label="Title"
      className="h-9 flex-1 text-base font-semibold"
      value={draft?.text ?? detail.title}
      disabled={disabled}
      maxLength={400}
      onChange={(event) => setDraft({ text: event.target.value, seen: draft?.seen ?? detail.title })}
      onBlur={() => void commit("blur")}
      onKeyDown={onKeyDown}
    />
  )
}

export function StatusField({ id, detail, config, disabled }: FieldProps) {
  const applyChange = useIssues((state) => state.applyChange)
  return (
    <Select
      aria-label="Status"
      className="w-auto"
      value={detail.status}
      disabled={disabled}
      onChange={(event) => void applyChange(id, { type: "set-status", value: event.target.value, seen: detail.status })}
    >
      {config.statuses.options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </Select>
  )
}

function TagsField({ id, detail, disabled }: Omit<FieldProps, "config">) {
  const applyChange = useIssues((state) => state.applyChange)
  const known = useWorkspace((state) => state.issues)
  const [text, setText] = useState("")
  const listId = useId()
  const all = [...new Set(known.flatMap((issue) => issue.tags))]
  const suggestions = all.filter((tag) => !detail.tags.includes(tag)).sort((a, b) => a.localeCompare(b))
  // Tags are told apart by case. One that differs from an existing tag only by case is allowed and pointed out (spec 7.6).
  const twin = text.trim() === "" ? null : caseTwin(text, all)

  async function add() {
    const tag = text.trim()
    if (tag === "" || detail.tags.includes(tag)) {
      setText("")
      return
    }
    if (await applyChange(id, { type: "set-tags", value: [...detail.tags, tag], seen: detail.tags })) {
      setText("")
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {detail.tags.length > 0 && (
        <ul aria-label="Tags of this issue" className="flex flex-wrap gap-1">
          {detail.tags.map((tag) => (
            <li key={tag} className="inline-flex items-center gap-1 rounded-sm border py-0.5 pr-0.5 pl-2 text-xs">
              <span dir="auto">{tag}</span>
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                disabled={disabled}
                className="rounded-sm p-0.5 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
                onClick={() =>
                  void applyChange(id, {
                    type: "set-tags",
                    value: detail.tags.filter((other) => other !== tag),
                    seen: detail.tags,
                  })
                }
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Input
        dir="auto"
        aria-label="Add a tag"
        placeholder="Add a tag"
        list={listId}
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // A comma ends a tag, as in the dialog for a new issue: a tag cannot contain one.
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault()
            void add()
          }
        }}
      />
      <datalist id={listId}>
        {suggestions.map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
      {twin !== null && (
        <p className="text-xs text-muted-foreground">
          The tag &quot;{twin}&quot; differs from this one only by case. The two would be two tags.
        </p>
      )}
    </div>
  )
}

function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

/** The fields beside the description (spec 12.5), as the configuration has them: a field that is off is not shown. */
export function Metadata({ id, detail, config, disabled }: FieldProps) {
  const applyChange = useIssues((state) => state.applyChange)
  const { fields } = config
  const priorityKnown = config.priorities.options.some((option) => option.id === detail.priority)
  const label = "text-xs font-medium text-muted-foreground"
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {fields.priority.mode !== "off" && (
        <label className={`flex flex-col gap-1 ${label}`}>
          Priority
          <Select
            value={detail.priority ?? ""}
            disabled={disabled}
            onChange={(event) =>
              void applyChange(id, {
                type: "set-priority",
                value: event.target.value === "" ? null : event.target.value,
                seen: detail.priority,
              })
            }
          >
            {(fields.priority.mode !== "required" || detail.priority === null) && <option value="">No priority</option>}
            {detail.priority !== null && !priorityKnown && (
              <option value={detail.priority}>{detail.priority} (not in the configuration)</option>
            )}
            {config.priorities.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      {fields.due_date.mode !== "off" && (
        <label className={`flex flex-col gap-1 ${label}`}>
          Due date
          <Input
            type="date"
            value={detail.dueDate ?? ""}
            disabled={disabled}
            required={fields.due_date.mode === "required"}
            onChange={(event) =>
              void applyChange(id, {
                type: "set-due-date",
                value: event.target.value === "" ? null : event.target.value,
                seen: detail.dueDate,
              })
            }
          />
        </label>
      )}
      {fields.tags.mode !== "off" && (
        <div className={`flex flex-col gap-1 ${label}`}>
          Tags
          <TagsField id={id} detail={detail} disabled={disabled} />
        </div>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Created</dt>
        <dd>{formatTime(detail.createdAt)}</dd>
        <dt className="text-muted-foreground">Updated</dt>
        <dd>{formatTime(detail.updatedAt)}</dd>
        {detail.completedAt !== null && (
          <>
            <dt className="text-muted-foreground">Completed</dt>
            <dd>{formatTime(detail.completedAt)}</dd>
          </>
        )}
        {detail.unarchivedAt !== null && (
          <>
            <dt className="text-muted-foreground">Unarchived</dt>
            <dd>{formatTime(detail.unarchivedAt)}</dd>
          </>
        )}
        {detail.restoredAt !== null && (
          <>
            <dt className="text-muted-foreground">Restored from trash</dt>
            <dd>{formatTime(detail.restoredAt)}</dd>
          </>
        )}
      </dl>
      {detail.warnings.length > 0 && (
        <ul aria-label="Warnings" className="flex flex-col gap-1 text-xs text-destructive">
          {detail.warnings.map((warning) => (
            <li key={`${warning.code}:${warning.field ?? ""}`} className="flex gap-1.5">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              {warning.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
