import { type FormEvent, useState } from "react"
import { useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Dialog, DialogActions } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { InterruptedChangeDialog, type Settling } from "@/features/recovery/InterruptedChange"
import type { OpenTrouble, WorkspaceFlows } from "./use-workspace-flows"

function CreateWorkspaceDialog({ flows }: { flows: WorkspaceFlows }) {
  const createWorkspace = useWorkspace((state) => state.createWorkspace)
  const choice = flows.creating
  const [name, setName] = useState(choice?.folder ?? "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (choice === null) {
    return null
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (choice === null) {
      return
    }
    setBusy(true)
    const result = await createWorkspace(choice.token, name)
    setBusy(false)
    if (result.ok) {
      flows.stopCreating()
    } else {
      setError(result.error.message)
    }
  }

  return (
    <Dialog title="Create workspace" onClose={flows.stopCreating}>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          The workspace will live in the folder <strong className="text-foreground">{choice.folder}</strong>.
        </p>
        {!choice.empty && (
          <p className="rounded-md border px-3 py-2 text-sm">
            This folder is not empty. napkid leaves the files in it alone.
            {choice.issueCandidates > 0 &&
              ` ${choice.issueCandidates} of them ${choice.issueCandidates === 1 ? "has a name" : "have names"} like an issue file and will be treated as issue candidates.`}
          </p>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Name
          <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required autoFocus />
        </label>
        {error !== null && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogActions>
          <Button variant="outline" onClick={flows.stopCreating}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || name.trim() === ""}>
            Create
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function TroubleDialog({ flows }: { flows: WorkspaceFlows }) {
  const trouble = flows.trouble
  // Which of the two ways on is under way. The answer can take as long as a disk takes (spec 10.5).
  const [settling, setSettling] = useState<Settling | null>(null)
  if (trouble === null) {
    return null
  }
  async function settle(way: Settling, request: OpenTrouble["request"]): Promise<void> {
    setSettling(way)
    try {
      await flows.open(request)
    } finally {
      setSettling(null)
    }
  }
  if (trouble.kind === "takeover") {
    return (
      <Dialog title="Is this workspace still open somewhere?" onClose={flows.dismissTrouble}>
        <p className="text-sm">{trouble.message}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Opening it here takes it over. If another napkid still has it open, that one stops saving. Do this only if you
          are sure nothing else is using the workspace.
        </p>
        <DialogActions>
          <Button variant="outline" onClick={flows.dismissTrouble}>
            Cancel
          </Button>
          <Button onClick={() => void flows.open({ ...trouble.request, confirmTakeover: trouble.token })}>
            Open it here
          </Button>
        </DialogActions>
      </Dialog>
    )
  }
  return (
    <InterruptedChangeDialog
      change={trouble.change}
      settling={settling}
      triedAgain={trouble.again}
      onCancel={flows.dismissTrouble}
      onRetry={() => void settle("retry", trouble.request)}
      onSetAside={() => void settle("set-aside", { ...trouble.request, setAside: trouble.change.id })}
    />
  )
}

/** The dialogs of the workspace flows. Rendered once, whatever the window shows behind them. */
export function WorkspaceDialogs({ flows }: { flows: WorkspaceFlows }) {
  return (
    <>
      {flows.creating !== null && <CreateWorkspaceDialog key={flows.creating.token} flows={flows} />}
      <TroubleDialog flows={flows} />
    </>
  )
}
