import type { IssueDetail, WorkspaceConfig } from "@napkid/contracts"
import { TriangleAlert, X } from "lucide-react"
import { Fragment, type KeyboardEvent, useId, useRef, useState } from "react"
import { caseTwin } from "@/features/settings/model"
import { useIssues, useWorkspace } from "@/app/stores"
import { Input, Select } from "@/components/ui/input"

export interface FieldProps {
  readonly id: number
  readonly detail: IssueDetail
  readonly config: WorkspaceConfig
  readonly disabled: boolean
}

const TITLE =
  "field-sizing-content min-w-0 flex-1 resize-none rounded-md border border-transparent bg-transparent px-2 py-1 text-lg leading-snug font-semibold outline-none transition-colors " +
  "hover:border-input focus-visible:border-ring focus-visible:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:hover:border-transparent"

/** A title is one line. Text that is pasted with line breaks in it becomes one. */
const oneLine = (text: string): string => text.replaceAll(/\s*[\r\n]+\s*/g, " ")

/**
 * The title (spec 8.3, 12.5): saved on Enter or when the focus leaves the field; Escape puts the saved
 * title back. A title that could not be saved stays in the field, next to the reason.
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

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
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
    // A field that reads as the heading of the issue: it has no box until the pointer is over it or
    // it is being edited, and it grows with its text, so that a long title is shown whole.
    <textarea
      dir="auto"
      aria-label="Title"
      rows={1}
      className={TITLE}
      value={draft?.text ?? detail.title}
      disabled={disabled}
      maxLength={400}
      onChange={(event) => setDraft({ text: oneLine(event.target.value), seen: draft?.seen ?? detail.title })}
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
      className="h-8"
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
    <div className="flex min-w-0 flex-col gap-1">
      {/* One box for the tags and the field that adds one: it looks and takes the focus as one field. */}
      <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-input bg-background p-1 text-foreground focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        {detail.tags.length > 0 && (
          <ul aria-label="Tags of this issue" className="contents">
            {detail.tags.map((tag) => (
              <li
                key={tag}
                className="inline-flex max-w-full items-center gap-0.5 rounded-sm bg-muted py-0.5 pr-0.5 pl-1.5 text-xs font-normal"
              >
                <span dir="auto" className="truncate">
                  {tag}
                </span>
                <button
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  disabled={disabled}
                  className="rounded-sm p-0.5 text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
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
        <input
          dir="auto"
          aria-label="Add a tag"
          placeholder="Add a tag"
          list={listId}
          value={text}
          disabled={disabled}
          className="h-6 min-w-20 flex-1 bg-transparent px-1.5 text-sm font-normal outline-none placeholder:text-muted-foreground disabled:opacity-50"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // A comma ends a tag, as in the dialog for a new issue: a tag cannot contain one.
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault()
              void add()
            }
          }}
        />
      </div>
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

/** A row of the fields: its name on the left, its control or its value on the right. */
function Row(props: { label: string; htmlFor?: string; children: React.ReactNode }) {
  const name = "py-1.5 text-xs text-muted-foreground"
  return (
    <>
      {props.htmlFor === undefined ? (
        <span className={name}>{props.label}</span>
      ) : (
        <label htmlFor={props.htmlFor} className={name}>
          {props.label}
        </label>
      )}
      <div className="min-w-0">{props.children}</div>
    </>
  )
}

/**
 * The fields of an issue (spec 12.5), as the configuration has them: a field that is off is not shown.
 * One row for each, the status first, and the times under them.
 */
export function Metadata({ id, detail, config, disabled }: FieldProps) {
  const applyChange = useIssues((state) => state.applyChange)
  const priorityId = useId()
  const dueDateId = useId()
  const { fields } = config
  const priorityKnown = config.priorities.options.some((option) => option.id === detail.priority)
  const times: ReadonlyArray<readonly [string, string | null]> = [
    ["Created", detail.createdAt],
    ["Updated", detail.updatedAt],
    ["Completed", detail.completedAt],
    ["Unarchived", detail.unarchivedAt],
    ["Restored from trash", detail.restoredAt],
  ]
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5">
        <Row label="Status">
          <StatusField id={id} detail={detail} config={config} disabled={disabled} />
        </Row>
        {fields.priority.mode !== "off" && (
          <Row label="Priority" htmlFor={priorityId}>
            <Select
              id={priorityId}
              className="h-8"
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
              {(fields.priority.mode !== "required" || detail.priority === null) && (
                <option value="">No priority</option>
              )}
              {detail.priority !== null && !priorityKnown && (
                <option value={detail.priority}>{detail.priority} (not in the configuration)</option>
              )}
              {config.priorities.options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Row>
        )}
        {fields.due_date.mode !== "off" && (
          <Row label="Due date" htmlFor={dueDateId}>
            <Input
              id={dueDateId}
              type="date"
              className="h-8"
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
          </Row>
        )}
        {fields.tags.mode !== "off" && (
          <Row label="Tags">
            <TagsField id={id} detail={detail} disabled={disabled} />
          </Row>
        )}
      </div>
      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        {times.map(
          ([label, time]) =>
            time !== null && (
              <Fragment key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{formatTime(time)}</dd>
              </Fragment>
            ),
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
