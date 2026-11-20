// This module imports nothing, so the preload bundle can use the channel names without pulling in the schemas.

export const IPC_CHANNELS = {
  appGetInfo: "app:getInfo",
  appGetPreferences: "app:getPreferences",
  appSetPreference: "app:setPreference",
  workspaceGetState: "workspace:getState",
  workspaceChooseFolder: "workspace:chooseFolder",
  workspaceCreate: "workspace:create",
  workspaceOpen: "workspace:open",
  workspaceClose: "workspace:close",
  workspaceRefresh: "workspace:refresh",
  workspaceGetProblems: "workspace:getProblems",
  workspaceChooseStatus: "workspace:chooseStatus",
  workspaceForgetRecent: "workspace:forgetRecent",
  issuesListActive: "issues:listActive",
  issuesGet: "issues:get",
  issuesCreate: "issues:create",
  issuesApplyChange: "issues:applyChange",
  issuesMove: "issues:move",
} as const

export const IPC_EVENTS = {
  appThemeChanged: "app:themeChanged",
  appCommand: "app:command",
  workspaceChanged: "workspace:changed",
  workspaceStopped: "workspace:stopped",
  workspaceProblemsChanged: "workspace:problemsChanged",
  issuesChanged: "issues:changed",
} as const
