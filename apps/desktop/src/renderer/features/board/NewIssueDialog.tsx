import type { CreateIssueInput } from "@napkid/contracts"
import { type FormEvent, useState } from "react"
import { useUi, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Dialog, DialogActions } from "@/components/ui/dialog"
import { Input, Select, Textarea } from "@/components/ui/input"

/** Creates an issue (spec 8.2). The fields follow the configuration: a field that is off is not offered. */
export function NewIssueDialog() {
  const config = useWorkspace((state) => state.workspace?.config)
  const createIssue = useWorkspace((state) => state.createIssue)
  const initialStatus = useUi((state) => state.newIssueStatus)
  const cancel = useUi((state) => state.cancelNewIssue)
  const [title, setTitle] = useState("")
  const [status, setStatus] = useState(initialStatus ?? "")
  const [priority, setPriority] = useState(config?.priorities.default ?? "")
  const [dueDate, setDueDate] = useState("")
  const [tags, setTags] = useState("")
  const [description, setDescription] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (config === undefined || initialStatus === null) {
    return null
  }
  const { fields } = config

  async function submit(event: FormEvent) {
    event.preventDefault()
    const input: CreateIssueInput = {
      title,
      status,
      description,
      ...(fields.priority.mode === "off" ? {} : { priority: priority === "" ? null : priority }),
      ...(fields.due_date.mode === "off" ? {} : { dueDate: dueDate === "" ? null : dueDate }),
      // Tags cannot contain a comma, so a comma separates them here.
      ...(fields.tags.mode === "off" ? {} : { tags: tags.split(",").filter((tag) => tag.trim() !== "") }),
    }
    setBusy(true)
    const result = await createIssue(input)
    setBusy(false)
    if (result.ok) {
      cancel()
    } else {
      // The form stays as it is: nothing the user typed is lost by a failed save (spec 8.3).
      setError(result.error.message)
    }
  }

  return (
    <Dialog title="New issue" onClose={cancel}>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Title
          <Input dir="auto" value={title} onChange={(event) => setTitle(event.target.value)} required autoFocus />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Status
          <Select value={status} onChange={(event) => setStatus(event.target.value)}>
            {config.statuses.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Select>
        </label>
        {fields.priority.mode !== "off" && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Priority{fields.priority.mode === "required" ? " (required)" : ""}
            <Select
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
              required={fields.priority.mode === "required"}
            >
              <option value="">{fields.priority.mode === "required" ? "Choose a priority" : "No priority"}</option>
              {config.priorities.options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </label>
        )}
        {fields.due_date.mode !== "off" && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Due date{fields.due_date.mode === "required" ? " (required)" : ""}
            <Input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              required={fields.due_date.mode === "required"}
            />
          </label>
        )}
        {fields.tags.mode !== "off" && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Tags{fields.tags.mode === "required" ? " (required)" : ""}
            <Input
              dir="auto"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="Separated by commas"
              required={fields.tags.mode === "required"}
            />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Description
          <Textarea dir="auto" value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogActions>
          <Button variant="outline" onClick={cancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || title.trim() === ""}>
            Create issue
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
