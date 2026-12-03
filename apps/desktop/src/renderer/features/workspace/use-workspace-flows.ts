import {
  type FolderChoice,
  type InterruptedChange,
  InterruptedChangeSchema,
  type IpcError,
  type OpenWorkspaceRequest,
  SET_ASIDE_PATH,
} from "@napkid/contracts"
import { useCallback, useState } from "react"
import { useWorkspace } from "@/app/stores"

/** Something that stands between the user and an open workspace, and that only the user can decide. */
export type OpenTrouble =
  | {
      readonly kind: "takeover"
      readonly request: OpenWorkspaceRequest
      readonly token: string
      readonly message: string
    }
  | {
      readonly kind: "recovery"
      readonly request: OpenWorkspaceRequest
      readonly change: InterruptedChange
      /** A try came back with this same change: the screen says that it was tried (spec 10.5). */
      readonly again: boolean
    }

function troubleOf(request: OpenWorkspaceRequest, error: IpcError): OpenTrouble | null {
  const details = typeof error.details === "object" && error.details !== null ? error.details : {}
  if (error.code === "WORKSPACE_LOCKED" && "takeoverToken" in details && typeof details.takeoverToken === "string") {
    return { kind: "takeover", request, token: details.takeoverToken, message: error.message }
  }
  if (error.code === "WORKSPACE_RECOVERY_REQUIRED") {
    const change = InterruptedChangeSchema.safeParse(error.details)
    if (change.success) {
      return { kind: "recovery", request, change: change.data, again: false }
    }
  }
  return null
}

/**
 * Creating and opening workspaces (spec 5.7, 5.8), as the welcome screen and the menu both start them.
 * The dialogs these flows need are rendered by `WorkspaceDialogs` from the state returned here.
 *
 * Opening a workspace closes the one that is open. `mayLeave` asks about unsaved text first and answers
 * false when the user wants to stay (spec 12.9).
 */
export function useWorkspaceFlows(mayLeave: () => Promise<boolean>) {
  const chooseFolder = useWorkspace((state) => state.chooseFolder)
  const openWorkspace = useWorkspace((state) => state.openWorkspace)
  const announce = useWorkspace((state) => state.announce)
  const [creating, setCreating] = useState<FolderChoice | null>(null)
  const [trouble, setTrouble] = useState<OpenTrouble | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const open = useCallback(
    async (request: OpenWorkspaceRequest) => {
      if (!(await mayLeave())) {
        return
      }
      setFailure(null)
      const result = await openWorkspace(request)
      if (result.ok) {
        setTrouble(null)
        if (request.setAside !== undefined) {
          // The workspace opened without the change. Where its content went is said once more (spec 10.5).
          announce(
            `The interrupted change was set aside. What it was going to write is in ${SET_ASIDE_PATH}/${request.setAside}.`,
          )
        }
        return
      }
      const found = troubleOf(request, result.error)
      setTrouble((before) =>
        found?.kind === "recovery"
          ? { ...found, again: before?.kind === "recovery" && before.change.id === found.change.id }
          : found,
      )
      setFailure(found === null ? result.error.message : null)
    },
    [openWorkspace, mayLeave, announce],
  )

  const startOpen = useCallback(async () => {
    if (!(await mayLeave())) {
      return
    }
    const choice = await chooseFolder()
    if (choice === null) {
      return
    }
    if (!choice.workspace) {
      setFailure(`"${choice.folder}" is not a napkid workspace. Use Create workspace to make it one.`)
      return
    }
    await open({ token: choice.token })
  }, [chooseFolder, open, mayLeave])

  const startCreate = useCallback(async () => {
    if (!(await mayLeave())) {
      return
    }
    const choice = await chooseFolder()
    if (choice === null) {
      return
    }
    setFailure(null)
    // A folder that already is a workspace is opened, not created again (spec 5.7).
    if (choice.workspace) {
      await open({ token: choice.token })
    } else {
      setCreating(choice)
    }
  }, [chooseFolder, open, mayLeave])

  return {
    creating,
    trouble,
    failure,
    open,
    startOpen,
    startCreate,
    stopCreating: () => setCreating(null),
    dismissTrouble: () => setTrouble(null),
    dismissFailure: () => setFailure(null),
  }
}

export type WorkspaceFlows = ReturnType<typeof useWorkspaceFlows>
