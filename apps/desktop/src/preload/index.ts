import type { NapkidApi } from "@napkid/contracts"
import { IPC_CHANNELS, IPC_EVENTS } from "@napkid/contracts/channels"
import { contextBridge, type IpcRendererEvent, ipcRenderer, webUtils } from "electron"

function call<Request, Response>(channel: string): (request: Request) => Promise<Response> {
  return (request) => ipcRenderer.invoke(channel, request)
}

function query<Response>(channel: string): () => Promise<Response> {
  return () => ipcRenderer.invoke(channel)
}

function subscription<Payload>(channel: string): (listener: (payload: Payload) => void) => () => void {
  return (listener) => {
    const forward = (_event: IpcRendererEvent, payload: Payload): void => listener(payload)
    ipcRenderer.on(channel, forward)
    return () => {
      ipcRenderer.removeListener(channel, forward)
    }
  }
}

// The whole surface the renderer gets (spec 4.2): named operations only, never ipcRenderer itself.
const api: NapkidApi = {
  app: {
    getInfo: query(IPC_CHANNELS.appGetInfo),
    getPreferences: query(IPC_CHANNELS.appGetPreferences),
    setPreference: call(IPC_CHANNELS.appSetPreference),
    onThemeChanged: subscription(IPC_EVENTS.appThemeChanged),
    onCommand: subscription(IPC_EVENTS.appCommand),
    openExternalLink: call(IPC_CHANNELS.appOpenExternalLink),
    setCloseGuard: call(IPC_CHANNELS.appSetCloseGuard),
    answerCloseRequest: call(IPC_CHANNELS.appAnswerCloseRequest),
    reportPageFailure: call(IPC_CHANNELS.appReportPageFailure),
    onCloseRequested: (listener) => subscription<undefined>(IPC_EVENTS.appCloseRequested)(() => listener()),
  },
  workspace: {
    getState: query(IPC_CHANNELS.workspaceGetState),
    chooseFolder: query(IPC_CHANNELS.workspaceChooseFolder),
    create: call(IPC_CHANNELS.workspaceCreate),
    open: call(IPC_CHANNELS.workspaceOpen),
    close: query(IPC_CHANNELS.workspaceClose),
    refresh: query(IPC_CHANNELS.workspaceRefresh),
    retryPending: query(IPC_CHANNELS.workspaceRetryPending),
    openProblem: call(IPC_CHANNELS.workspaceOpenProblem),
    revealProblem: call(IPC_CHANNELS.workspaceRevealProblem),
    getProblems: query(IPC_CHANNELS.workspaceGetProblems),
    chooseStatus: call(IPC_CHANNELS.workspaceChooseStatus),
    forgetRecent: call(IPC_CHANNELS.workspaceForgetRecent),
    getConfigUsage: query(IPC_CHANNELS.workspaceGetConfigUsage),
    updateConfig: call(IPC_CHANNELS.workspaceUpdateConfig),
    onChanged: subscription(IPC_EVENTS.workspaceChanged),
    onStopped: subscription(IPC_EVENTS.workspaceStopped),
    onProblemsChanged: (listener) => subscription<undefined>(IPC_EVENTS.workspaceProblemsChanged)(() => listener()),
    onOpenRecentRequested: subscription(IPC_EVENTS.workspaceOpenRecentRequested),
    onBulkProgress: subscription(IPC_EVENTS.workspaceBulkProgress),
  },
  issues: {
    listActive: query(IPC_CHANNELS.issuesListActive),
    get: call(IPC_CHANNELS.issuesGet),
    create: call(IPC_CHANNELS.issuesCreate),
    applyChange: call(IPC_CHANNELS.issuesApplyChange),
    move: call(IPC_CHANNELS.issuesMove),
    reveal: call(IPC_CHANNELS.issuesReveal),
    copyPath: call(IPC_CHANNELS.issuesCopyPath),
    onChanged: subscription(IPC_EVENTS.issuesChanged),
  },
  attachments: {
    list: call(IPC_CHANNELS.attachmentsList),
    choose: call(IPC_CHANNELS.attachmentsChoose),
    // A file the user dropped or pasted has a path that only this script can ask for (spec 14.4). What
    // has none, such as a pasted screenshot, is sent as bytes.
    importFiles: async (id, files) => {
      const paths: string[] = []
      const data: Array<{ name: string; type: string; bytes: Uint8Array }> = []
      for (const file of files) {
        // The contract names a file by what it uses of one; what the page hands over is a File.
        const path = webUtils.getPathForFile(file as File)
        if (path !== "") {
          paths.push(path)
        } else {
          data.push({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) })
        }
      }
      return ipcRenderer.invoke(IPC_CHANNELS.attachmentsImport, { id, paths, data })
    },
    delete: call(IPC_CHANNELS.attachmentsDelete),
    reveal: call(IPC_CHANNELS.attachmentsReveal),
    onChanged: subscription(IPC_EVENTS.attachmentsChanged),
  },
  history: {
    listRevisions: call(IPC_CHANNELS.historyListRevisions),
    getRevision: call(IPC_CHANNELS.historyGetRevision),
    restoreRevision: call(IPC_CHANNELS.historyRestoreRevision),
  },
  lifecycle: {
    archive: call(IPC_CHANNELS.lifecycleArchive),
    unarchive: call(IPC_CHANNELS.lifecycleUnarchive),
    trash: call(IPC_CHANNELS.lifecycleTrash),
    restoreFromTrash: call(IPC_CHANNELS.lifecycleRestoreFromTrash),
    deletePermanently: call(IPC_CHANNELS.lifecycleDeletePermanently),
    emptyTrash: query(IPC_CHANNELS.lifecycleEmptyTrash),
    listArchived: query(IPC_CHANNELS.lifecycleListArchived),
    listTrashed: query(IPC_CHANNELS.lifecycleListTrashed),
    get: call(IPC_CHANNELS.lifecycleGet),
    getTrashUsage: query(IPC_CHANNELS.lifecycleGetTrashUsage),
    archiveCompleted: call(IPC_CHANNELS.lifecycleArchiveCompleted),
    onChanged: subscription(IPC_EVENTS.lifecycleChanged),
  },
  configHistory: {
    list: query(IPC_CHANNELS.configHistoryList),
    get: call(IPC_CHANNELS.configHistoryGet),
    restore: call(IPC_CHANNELS.configHistoryRestore),
  },
  tags: {
    list: query(IPC_CHANNELS.tagsList),
    rename: call(IPC_CHANNELS.tagsRename),
    merge: call(IPC_CHANNELS.tagsMerge),
  },
  recovery: {
    listDrafts: query(IPC_CHANNELS.recoveryListDrafts),
    saveDraft: call(IPC_CHANNELS.recoverySaveDraft),
    discardDraft: call(IPC_CHANNELS.recoveryDiscardDraft),
  },
}

contextBridge.exposeInMainWorld("napkid", api)
