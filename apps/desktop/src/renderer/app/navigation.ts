import type { EmergencyDraft } from "@napkid/contracts"
import { impactOf, rewriteQuestion } from "@/features/settings/model"
import { dirtyIssues, type IssueStore, isDirty, issuesBeingEdited, unsavedRegions } from "@/stores/issue-store"
import type { LifecycleStore } from "@/stores/lifecycle-store"
import type { PromptStore } from "@/stores/prompt-store"
import type { SettingsStore } from "@/stores/settings-store"
import { issueOfTab, issueTab, isViewTab, type UiStore, type ViewTab } from "@/stores/ui-store"
import type { WorkspaceStore } from "@/stores/workspace-store"

/**
 * Moving between views (spec 12.4) and everything that must ask about unsaved text first (spec 12.9).
 * It ties the stores together, so no store needs to know another.
 */
export interface Navigation {
  /** Shows an issue in the side panel. */
  openInPanel(id: number): void
  /** Shows an issue in its tab, opening the tab if it has none. */
  openInTab(id: number): void
  closeTab(id: number): Promise<void>
  closePanel(): Promise<void>
  /** Closes the tab that is showing, unless it is the Board (spec 12.10). */
  closeActiveTab(): Promise<void>
  /**
   * Asks Save, Discard, or Cancel for the given issues with unsaved text, or for all of them. True when
   * nothing unsaved is left, so the caller may go on with what would have discarded it.
   */
  settleUnsaved(ids?: readonly number[]): Promise<boolean>
  /**
   * The same question for changes to the settings that are not saved (spec 12.9). True when none
   * is left.
   */
  settleSettings(): Promise<boolean>
  /** Both questions, for whatever would leave the workspace: closing it, another one, the window. */
  settleAll(): Promise<boolean>
  /**
   * Saves the settings, after saying what the change rewrites when it rewrites issue files
   * (spec 7.7). True when they are saved.
   */
  saveSettings(): Promise<boolean>
  /** The issues with a text in Write mode: a change that rewrites issue files leaves them alone. */
  beingEdited(): number[]
  /** Closes a view tab. The Settings tab asks first when its changes are not saved. */
  closeViewTab(tab: ViewTab): Promise<void>
  closeWorkspace(): Promise<void>
  /** Saves the text that is being edited in the view the user is looking at. */
  saveCurrent(): Promise<void>
  /** The issue in the view the user is looking at, if it is an issue view. */
  currentIssue(): number | null
  /** Puts a recovered draft into the editor of its issue and shows it. False when the issue cannot be edited. */
  recover(draft: EmergencyDraft): Promise<boolean>
  /**
   * Takes an issue off the board, into the archive or the trash (spec 8.7), after asking what to do
   * with text of it that is not saved. A failure is shown in the view of the issue, which is opened
   * in the side panel if the issue has no view.
   */
  sendAway(id: number, to: "archive" | "trash"): Promise<void>
}

export interface NavigationStores {
  readonly ui: UiStore
  readonly issues: IssueStore
  readonly workspace: WorkspaceStore
  readonly prompts: PromptStore
  readonly lifecycle: LifecycleStore
  readonly settings: SettingsStore
}

export function createNavigation({
  ui,
  issues,
  workspace,
  prompts,
  lifecycle,
  settings,
}: NavigationStores): Navigation {
  const dirty = (id: number): boolean => isDirty(issues.getState().entries[id])

  function isShown(id: number): boolean {
    const { panelIssue, issueTabs } = ui.getState()
    return panelIssue === id || issueTabs.includes(id)
  }

  function releaseIfUnused(id: number): void {
    if (!isShown(id)) {
      issues.getState().release(id)
    }
  }

  /** Brings an issue with unsaved text in front of the user, where its failed save says why. */
  function show(id: number): void {
    const state = ui.getState()
    if (state.issueTabs.includes(id)) {
      state.openIssueTab(id)
    } else {
      state.openPanel(id)
    }
  }

  async function settleUnsaved(ids?: readonly number[]): Promise<boolean> {
    const unsaved = (ids ?? dirtyIssues(issues.getState())).filter(dirty)
    const [only] = unsaved
    if (only === undefined) {
      return true
    }
    const one = unsaved.length === 1
    const regions = unsavedRegions(issues.getState().entries[only])
    const choice = await prompts.getState().ask({
      title: "Unsaved changes",
      message: one
        ? regions.length === 1 && regions[0] === "description"
          ? `The description of issue #${only} has changes that are not saved.`
          : `Issue #${only} has text that is not saved.`
        : `These issues have text that is not saved: ${unsaved.map((id) => `#${id}`).join(", ")}.`,
      actions: [
        { id: "cancel", label: "Cancel", variant: "outline" },
        { id: "discard", label: one ? "Discard" : "Discard all", variant: "destructive" },
        { id: "save", label: one ? "Save" : "Save all" },
      ],
      cancel: "cancel",
    })
    if (choice === "discard") {
      for (const id of unsaved) {
        await issues.getState().discardAllDrafts(id)
      }
      return true
    }
    if (choice !== "save") {
      return false
    }
    for (const id of unsaved) {
      if (!(await issues.getState().saveAll(id))) {
        // Nothing is given up while a save has failed (INV-4): the action is called off.
        show(id)
        return false
      }
    }
    return true
  }

  async function saveSettings(): Promise<boolean> {
    const { draft, usage } = settings.getState()
    const current = workspace.getState().workspace
    if (draft === null || current === null) {
      return true
    }
    const question = rewriteQuestion(impactOf(current.config, draft, usage))
    if (question !== null) {
      const choice = await prompts.getState().ask({
        title: "Save the settings",
        message: question,
        actions: [
          { id: "cancel", label: "Cancel", variant: "outline" },
          { id: "save", label: "Save and rewrite" },
        ],
        cancel: "cancel",
      })
      if (choice !== "save") {
        return false
      }
    }
    return settings.getState().save(issuesBeingEdited(issues.getState()))
  }

  async function settleSettings(): Promise<boolean> {
    if (settings.getState().draft === null) {
      return true
    }
    const choice = await prompts.getState().ask({
      title: "Unsaved changes",
      message: "The settings have changes that are not saved.",
      actions: [
        { id: "cancel", label: "Cancel", variant: "outline" },
        { id: "discard", label: "Discard", variant: "destructive" },
        { id: "save", label: "Save" },
      ],
      cancel: "cancel",
    })
    if (choice === "discard") {
      settings.getState().discard()
      return true
    }
    if (choice !== "save") {
      return false
    }
    if (await saveSettings()) {
      return true
    }
    // Nothing is given up while a save has failed: the view says why.
    ui.getState().showTab("settings")
    return false
  }

  const settleAll = async (): Promise<boolean> => (await settleUnsaved()) && (await settleSettings())

  async function closeViewTab(tab: ViewTab): Promise<void> {
    if (tab !== "settings" || (await settleSettings())) {
      ui.getState().closeViewTab(tab)
    }
  }

  function currentIssue(): number | null {
    const { activeTab, panelIssue } = ui.getState()
    return activeTab === "board" ? panelIssue : issueOfTab(activeTab)
  }

  return {
    openInPanel(id) {
      const { panelIssue, issueTabs } = ui.getState()
      ui.getState().openPanel(id)
      void issues.getState().open(id)
      if (panelIssue === null || panelIssue === id) {
        return
      }
      // The panel shows one issue. Unsaved text of the one it showed stays reachable in a tab of its own.
      if (dirty(panelIssue) && !issueTabs.includes(panelIssue)) {
        ui.getState().openIssueTab(panelIssue, { activate: false })
      }
      releaseIfUnused(panelIssue)
    },

    openInTab(id) {
      ui.getState().openIssueTab(id)
      void issues.getState().open(id)
    },

    async closeTab(id) {
      // Asked even when the side panel shows the same issue: closing a view is the moment to decide.
      if (!(await settleUnsaved([id]))) {
        return
      }
      ui.getState().closeIssueTab(id)
      releaseIfUnused(id)
    },

    async closePanel() {
      const id = ui.getState().panelIssue
      if (id === null || !(await settleUnsaved([id]))) {
        return
      }
      ui.getState().closePanel()
      releaseIfUnused(id)
    },

    async closeActiveTab() {
      const { activeTab } = ui.getState()
      const id = issueOfTab(activeTab)
      if (id !== null) {
        await this.closeTab(id)
      } else if (isViewTab(activeTab)) {
        await closeViewTab(activeTab)
      }
    },

    settleUnsaved,
    settleSettings,
    settleAll,
    saveSettings,
    beingEdited: () => issuesBeingEdited(issues.getState()),
    closeViewTab,

    async closeWorkspace() {
      if (await settleAll()) {
        await workspace.getState().closeWorkspace()
      }
    },

    async saveCurrent() {
      const id = currentIssue()
      if (id !== null) {
        await issues.getState().saveAll(id)
      } else if (ui.getState().activeTab === "settings") {
        await saveSettings()
      }
    },

    currentIssue,

    async recover(draft) {
      const recovered = await issues.getState().recover(draft)
      if (recovered) {
        this.openInPanel(draft.issueId)
      } else {
        releaseIfUnused(draft.issueId)
      }
      return recovered
    },

    async sendAway(id, to) {
      if (!(await settleUnsaved([id]))) {
        return
      }
      const result =
        to === "archive" ? await lifecycle.getState().archive(id) : await lifecycle.getState().trash(id, "board")
      if (!result.ok) {
        // The reason belongs where the user asked for it; the lifecycle views have their own place for it.
        lifecycle.getState().dismissError()
        // Asked from a card, no view of the issue may be open. The reason needs one to be read in (INV-13).
        if (!isShown(id)) {
          this.openInPanel(id)
        }
        await issues.getState().open(id)
        issues.getState().fail(id, result.error.message)
      }
    },
  }
}

export { issueTab }
