import type { PriorityOption, StatusOption, UsageCount, WorkspaceConfig } from "@napkid/contracts"
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react"
import { type FormEvent, useState } from "react"
import { useSettings } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Dialog, DialogActions } from "@/components/ui/dialog"
import { Input, Select } from "@/components/ui/input"
import { moved, optionId, usageText, usedBy } from "./model"

const NO_PRIORITY = ""
const NEW_COLOR = "#64748B"

type Kind = "statuses" | "priorities"
type Option = StatusOption | PriorityOption

interface ListProps {
  /** The configuration as the form has it. */
  readonly config: WorkspaceConfig
  /** The configuration in effect: what the counts are about. */
  readonly saved: WorkspaceConfig
  readonly onChange: (change: (config: WorkspaceConfig) => void) => void
}

const TEXTS = {
  statuses: {
    one: "status",
    Add: "Add status",
    name: "Name of the new status",
    fallback: "status",
    question: "Which status do they get instead?",
    action: "Delete status",
  },
  priorities: {
    one: "priority",
    Add: "Add priority",
    name: "Name of the new priority",
    fallback: "priority",
    question: "Which priority do they get instead?",
    action: "Delete priority",
  },
} as const

function carriers(count: UsageCount): string {
  const total = count.active + count.archived
  const issues = total === 1 ? "1 issue carries" : `${total} issues carry`
  if (count.archived === 0) {
    return `${issues} it, on the board.`
  }
  return count.active === 0
    ? `${issues} it, in the archive.`
    : `${issues} it: ${count.active} on the board and ${count.archived} in the archive.`
}

/** Asks what the issues of a status or a priority get when it is deleted (spec 7.7). */
function ReplacementDialog(props: {
  readonly kind: Kind
  readonly option: Option
  readonly count: UsageCount
  readonly others: readonly Option[]
  readonly onCancel: () => void
  readonly onDelete: (by: string | null) => void
}) {
  const { kind, option, count, others } = props
  const texts = TEXTS[kind]
  const [by, setBy] = useState(kind === "priorities" ? NO_PRIORITY : (others[0]?.id ?? ""))
  return (
    <Dialog title={`Delete "${option.name}"`} onClose={props.onCancel}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          props.onDelete(by === NO_PRIORITY ? null : by)
        }}
      >
        <p className="text-sm">
          {carriers(count)} They are rewritten when the settings are saved. Issues in the trash are not touched.
        </p>
        <label className="mt-4 flex flex-col gap-1 text-sm font-medium">
          {texts.question}
          <Select value={by} onChange={(event) => setBy(event.target.value)}>
            {kind === "priorities" && <option value={NO_PRIORITY}>No priority</option>}
            {others.map((other) => (
              <option key={other.id} value={other.id}>
                {other.name}
              </option>
            ))}
          </Select>
        </label>
        <DialogActions>
          <Button variant="outline" onClick={props.onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive" disabled={kind === "statuses" && by === ""}>
            {texts.action}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function AddOption(props: { readonly kind: Kind; readonly onAdd: (name: string) => void }) {
  const texts = TEXTS[props.kind]
  const [name, setName] = useState("")
  function submit(event: FormEvent) {
    event.preventDefault()
    if (name.trim() !== "") {
      props.onAdd(name.trim())
      setName("")
    }
  }
  return (
    <form className="mt-3 flex items-center gap-2" onSubmit={submit}>
      <Input
        aria-label={texts.name}
        placeholder={texts.name}
        className="h-8 w-56"
        maxLength={40}
        dir="auto"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" variant="outline" size="sm" disabled={name.trim() === ""}>
        {texts.Add}
      </Button>
    </form>
  )
}

/** What a row needs beyond the option itself. */
interface RowActions {
  readonly position: number
  readonly last: boolean
  readonly usage: UsageCount
  /** Why the option cannot be deleted now, when it cannot. */
  readonly keep: string | null
  readonly onMove: (to: number) => void
  readonly onDelete: () => void
}

function OrderAndDelete({ name, actions }: { name: string; actions: RowActions }) {
  return (
    <td className="py-1.5 whitespace-nowrap">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Move ${name} up`}
        disabled={actions.position === 0}
        onClick={() => actions.onMove(actions.position - 1)}
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Move ${name} down`}
        disabled={actions.last}
        onClick={() => actions.onMove(actions.position + 1)}
      >
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Delete ${name}`}
        title={actions.keep ?? undefined}
        disabled={actions.keep !== null}
        onClick={actions.onDelete}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </td>
  )
}

const HEAD = "py-2 pr-3 text-left text-xs font-medium text-muted-foreground"

/**
 * What the two lists have in common: the order, adding, and deleting with the question that a
 * deletion in use needs. `render` draws the cells that differ.
 */
function useOptionList(kind: Kind, { config, saved, onChange }: ListProps) {
  const usage = useSettings((state) => state.usage)
  const statusReplacements = useSettings((state) => state.statusReplacements)
  const priorityReplacements = useSettings((state) => state.priorityReplacements)
  const replaceStatus = useSettings((state) => state.replaceStatus)
  const replacePriority = useSettings((state) => state.replacePriority)
  const [deleting, setDeleting] = useState<string | null>(null)
  const options: readonly Option[] = config[kind].options
  const replacements: Readonly<Record<string, string | null>> =
    kind === "statuses" ? statusReplacements : priorityReplacements
  // Counts are about the configuration in effect: an option that was just added is carried by nothing.
  const wasSaved = (id: string): boolean => saved[kind].options.some((option) => option.id === id)
  const usageOf = (id: string): UsageCount => (wasSaved(id) ? usedBy(usage, kind, id) : { active: 0, archived: 0 })

  function remove(id: string, by?: string | null): void {
    onChange((next) => {
      if (kind === "statuses") {
        next.statuses.options = next.statuses.options.filter((option) => option.id !== id)
      } else {
        next.priorities.options = next.priorities.options.filter((option) => option.id !== id)
        if (next.priorities.default === id) {
          next.priorities.default = null
        }
      }
    })
    if (by !== undefined) {
      if (kind === "statuses" && by !== null) {
        replaceStatus(id, by)
      } else if (kind === "priorities") {
        replacePriority(id, by)
      }
    }
    setDeleting(null)
  }

  function actionsOf(option: Option, position: number): RowActions {
    const count = usageOf(option.id)
    const target = Object.values(replacements).includes(option.id)
    const keep =
      kind === "statuses" && config.statuses.default === option.id
        ? "The default status cannot be deleted. Choose another default first."
        : target
          ? `Issues of a deleted ${TEXTS[kind].one} move here. Save the settings first.`
          : kind === "statuses" && options.length === 1
            ? "A workspace needs at least one status."
            : null
    return {
      position,
      last: position === options.length - 1,
      usage: count,
      keep,
      onMove: (to) =>
        onChange((next) => {
          if (kind === "statuses") {
            next.statuses.options = moved(next.statuses.options, position, to)
          } else {
            next.priorities.options = moved(next.priorities.options, position, to)
          }
        }),
      onDelete: () => (count.active + count.archived > 0 ? setDeleting(option.id) : remove(option.id)),
    }
  }

  const asked = options.find((option) => option.id === deleting)
  const dialog =
    asked === undefined ? null : (
      <ReplacementDialog
        kind={kind}
        option={asked}
        count={usageOf(asked.id)}
        others={options.filter((option) => option.id !== asked.id)}
        onCancel={() => setDeleting(null)}
        onDelete={(by) => remove(asked.id, by)}
      />
    )
  const nameOf = (id: string): string =>
    [...options, ...saved[kind].options].find((option) => option.id === id)?.name ?? id
  const pending = Object.entries(replacements).map(([id, by]) => (
    <li key={id}>
      {kind === "statuses"
        ? `Issues with the status "${nameOf(id)}" move to "${nameOf(by ?? "")}".`
        : by === null
          ? `Issues with the priority "${nameOf(id)}" lose their priority.`
          : `Issues with the priority "${nameOf(id)}" get "${nameOf(by)}".`}
    </li>
  ))
  const notes = pending.length === 0 ? null : <ul className="mt-2 text-sm text-muted-foreground">{pending}</ul>
  return { options, actionsOf, dialog, notes }
}

/** The statuses of the workspace: the columns of the board, left to right (spec 7.4). */
export function StatusList(props: ListProps) {
  const { config, onChange } = props
  const list = useOptionList("statuses", props)
  const edit = (id: string, change: (option: StatusOption) => void): void =>
    onChange((next) => {
      const option = next.statuses.options.find((other) => other.id === id)
      if (option !== undefined) {
        change(option)
      }
    })
  return (
    <>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b">
            <th scope="col" className={HEAD}>
              Color
            </th>
            <th scope="col" className={HEAD}>
              Name
            </th>
            <th scope="col" className={HEAD}>
              Category
            </th>
            <th scope="col" className={HEAD}>
              Default
            </th>
            <th scope="col" className={HEAD}>
              In use
            </th>
            <th scope="col" className={HEAD}>
              <span className="sr-only">Order and deletion</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {config.statuses.options.map((option, position) => {
            const actions = list.actionsOf(option, position)
            return (
              <tr key={option.id} className="border-b">
                <td className="py-1.5 pr-3">
                  <input
                    type="color"
                    aria-label={`Color of ${option.name}`}
                    className="size-8 cursor-pointer rounded border bg-background"
                    value={option.color}
                    onChange={(event) =>
                      edit(option.id, (next) => {
                        next.color = event.target.value.toUpperCase()
                      })
                    }
                  />
                </td>
                <td className="py-1.5 pr-3">
                  <Input
                    aria-label={`Name of the status ${option.id}`}
                    className="h-8"
                    maxLength={40}
                    dir="auto"
                    value={option.name}
                    onChange={(event) =>
                      edit(option.id, (next) => {
                        next.name = event.target.value
                      })
                    }
                  />
                </td>
                <td className="py-1.5 pr-3">
                  <Select
                    aria-label={`Category of ${option.name}`}
                    className="h-8 w-36"
                    value={option.category}
                    onChange={(event) =>
                      edit(option.id, (next) => {
                        next.category = event.target.value === "completed" ? "completed" : "active"
                      })
                    }
                  >
                    <option value="active">Active</option>
                    <option value="completed">Completed</option>
                  </Select>
                </td>
                <td className="py-1.5 pr-3">
                  <input
                    type="radio"
                    name="default-status"
                    aria-label={`${option.name} is the default status`}
                    className="size-4 accent-primary"
                    checked={config.statuses.default === option.id}
                    // New issues start in the default status, so it has to be an active one (spec 7.2).
                    disabled={option.category !== "active"}
                    onChange={() =>
                      onChange((next) => {
                        next.statuses.default = option.id
                      })
                    }
                  />
                </td>
                <td className="py-1.5 pr-3 text-muted-foreground">{usageText(actions.usage)}</td>
                <OrderAndDelete name={option.name} actions={actions} />
              </tr>
            )
          })}
        </tbody>
      </table>
      {list.notes}
      <AddOption
        kind="statuses"
        onAdd={(name) =>
          onChange((next) => {
            const taken = next.statuses.options.map((option) => option.id)
            const id = optionId(name, [...taken, ...props.saved.statuses.options.map((option) => option.id)], "status")
            next.statuses.options.push({ id, name, category: "active", color: NEW_COLOR })
          })
        }
      />
      {list.dialog}
    </>
  )
}

/** The priorities of the workspace, from the lowest to the highest (spec 7.5). */
export function PriorityList(props: ListProps) {
  const { config, onChange } = props
  const list = useOptionList("priorities", props)
  const edit = (id: string, change: (option: PriorityOption) => void): void =>
    onChange((next) => {
      const option = next.priorities.options.find((other) => other.id === id)
      if (option !== undefined) {
        change(option)
      }
    })
  return (
    <>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b">
            <th scope="col" className={HEAD}>
              Color
            </th>
            <th scope="col" className={HEAD}>
              Name
            </th>
            <th scope="col" className={HEAD}>
              Default
            </th>
            <th scope="col" className={HEAD}>
              In use
            </th>
            <th scope="col" className={HEAD}>
              <span className="sr-only">Order and deletion</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {config.priorities.options.map((option, position) => {
            const actions = list.actionsOf(option, position)
            return (
              <tr key={option.id} className="border-b">
                <td className="py-1.5 pr-3">
                  <input
                    type="color"
                    aria-label={`Color of ${option.name}`}
                    className="size-8 cursor-pointer rounded border bg-background"
                    value={option.color}
                    onChange={(event) =>
                      edit(option.id, (next) => {
                        next.color = event.target.value.toUpperCase()
                      })
                    }
                  />
                </td>
                <td className="py-1.5 pr-3">
                  <Input
                    aria-label={`Name of the priority ${option.id}`}
                    className="h-8"
                    maxLength={40}
                    dir="auto"
                    value={option.name}
                    onChange={(event) =>
                      edit(option.id, (next) => {
                        next.name = event.target.value
                      })
                    }
                  />
                </td>
                <td className="py-1.5 pr-3">
                  <input
                    type="radio"
                    name="default-priority"
                    aria-label={`${option.name} is the default priority`}
                    className="size-4 accent-primary"
                    checked={config.priorities.default === option.id}
                    onChange={() =>
                      onChange((next) => {
                        next.priorities.default = option.id
                      })
                    }
                  />
                </td>
                <td className="py-1.5 pr-3 text-muted-foreground">{usageText(actions.usage)}</td>
                <OrderAndDelete name={option.name} actions={actions} />
              </tr>
            )
          })}
        </tbody>
      </table>
      <label className="mt-2 inline-flex items-center gap-2 text-sm">
        <input
          type="radio"
          name="default-priority"
          className="size-4 accent-primary"
          checked={config.priorities.default === null}
          onChange={() =>
            onChange((next) => {
              next.priorities.default = null
            })
          }
        />
        New issues start without a priority
      </label>
      {list.notes}
      <AddOption
        kind="priorities"
        onAdd={(name) =>
          onChange((next) => {
            const taken = next.priorities.options.map((option) => option.id)
            const id = optionId(
              name,
              [...taken, ...props.saved.priorities.options.map((option) => option.id)],
              "priority",
            )
            next.priorities.options.push({ id, name, color: NEW_COLOR })
          })
        }
      />
      {list.dialog}
    </>
  )
}
