import { CONFIGURABLE_FIELDS, type ConfigurableField, type FieldMode, type WorkspaceConfig } from "@napkid/contracts"
import { type ReactNode, useEffect, useId } from "react"
import { useNavigation, useSettings, useUi, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Dialog } from "@/components/ui/dialog"
import { Input, Select } from "@/components/ui/input"
import { ThemeSwitcher } from "@/features/theme/ThemeSwitcher"
import { UpdatesOrderSwitcher } from "./UpdatesOrderSwitcher"
import { ConfigHistory } from "./ConfigHistory"
import { configIssues, issueText } from "./model"
import { PriorityList, StatusList } from "./Options"
import { TagList } from "./Tags"

const FIELD_NAMES: Readonly<Record<ConfigurableField, string>> = {
  priority: "Priority",
  due_date: "Due date",
  tags: "Tags",
}

const MODES: ReadonlyArray<readonly [FieldMode, string]> = [
  ["off", "Off"],
  ["optional", "Optional"],
  ["required", "Required"],
]

function Section(props: { title: string; about?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mb-8">
      <h4 id={id} className="mb-1 font-semibold">
        {props.title}
      </h4>
      {props.about !== undefined && <p className="mb-3 text-sm text-muted-foreground">{props.about}</p>}
      {props.children}
    </section>
  )
}

function Message(props: { kind: "alert" | "status"; children: ReactNode; onDismiss: () => void }) {
  return (
    <p
      role={props.kind}
      className={`mb-4 flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${props.kind === "alert" ? "border-destructive" : ""}`}
    >
      <span className="flex-1">{props.children}</span>
      <Button variant="ghost" size="sm" onClick={props.onDismiss}>
        Dismiss
      </Button>
    </p>
  )
}

function whole(text: string): number {
  const value = Number(text)
  // What is not a number is kept as one that the rules refuse, so the form says what is wrong.
  return text.trim() !== "" && Number.isFinite(value) ? value : 0
}

/**
 * Settings (spec 12.8). The workspace part is a form over the configuration: it is changed as a whole
 * and saved with one button, so that one change is one version of the configuration and, where it
 * rewrites issues, one transaction. Tags and the versions of the configuration act at once. The
 * application part holds what belongs to this computer.
 */
export function SettingsView() {
  const workspace = useWorkspace((state) => state.workspace)
  const draft = useSettings((state) => state.draft)
  const base = useSettings((state) => state.base)
  const busy = useSettings((state) => state.busy)
  const progress = useSettings((state) => state.progress)
  const error = useSettings((state) => state.error)
  const notice = useSettings((state) => state.notice)
  const load = useSettings((state) => state.load)
  const change = useSettings((state) => state.change)
  const discard = useSettings((state) => state.discard)
  const dismissError = useSettings((state) => state.dismissError)
  const dismissNotice = useSettings((state) => state.dismissNotice)
  const showTab = useUi((state) => state.showTab)
  const navigation = useNavigation()
  const version = workspace?.configVersion

  // The counts, the tags, and the versions are asked for when the view opens, and again whenever
  // another configuration comes into effect: its version says so.
  useEffect(() => {
    if (version !== undefined) {
      void load()
    }
  }, [load, version])

  if (workspace === null) {
    return null
  }
  const saved = workspace.config
  const config = draft ?? saved
  const refused = workspace.configIssues
  // Another configuration came into effect under the form: its changes belong to one that is gone.
  const stale = draft !== null && base !== workspace.configVersion
  const faults = draft === null ? [] : configIssues(draft)
  const update = (edit: (next: WorkspaceConfig) => void): void => {
    const next = structuredClone(config)
    edit(next)
    change(workspace, next)
  }
  const locked =
    refused.length > 0
      ? "Nothing can be restored while config.yaml cannot be used."
      : draft !== null
        ? "Save or discard the changes above before restoring a version."
        : null
  const tagsOff = saved.fields.tags.mode === "off"

  return (
    <section aria-labelledby="settings-title" className="mx-auto max-w-3xl p-6">
      <h2 id="settings-title" className="mb-4 text-lg font-semibold">
        Settings
      </h2>
      {error !== null && (
        <Message kind="alert" onDismiss={dismissError}>
          {error}
        </Message>
      )}
      {notice !== null && (
        <Message kind="status" onDismiss={dismissNotice}>
          {notice}
        </Message>
      )}
      {refused.length > 0 && (
        <div role="alert" className="mb-4 rounded-md border border-destructive px-3 py-2 text-sm">
          <p>
            Another program changed config.yaml into something napkid cannot use. The last valid configuration stays in
            effect, and it cannot be changed here until the file is put right:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {refused.map((issue) => (
              <li key={`${issue.path}:${issue.message}`}>
                {issue.path === "" ? issue.message : `${issue.path}: ${issue.message}`}
              </li>
            ))}
          </ul>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => showTab("problems")}>
            View problems
          </Button>
        </div>
      )}
      {draft !== null && (
        <section
          aria-label="Unsaved settings"
          className="sticky top-0 z-10 mb-4 rounded-md border bg-background px-3 py-2 text-sm shadow-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1">
              {stale
                ? "The configuration was changed while you were at it, by another program or by a restore. Your changes belong to the older one and cannot be saved. Discard them to see the configuration as it is now."
                : "The settings have changes that are not saved."}
            </span>
            <Button variant="outline" size="sm" disabled={busy} onClick={discard}>
              Discard changes
            </Button>
            <Button
              size="sm"
              disabled={busy || stale || faults.length > 0 || refused.length > 0}
              onClick={() => void navigation.saveSettings()}
            >
              Save settings
            </Button>
          </div>
          {faults.length > 0 && (
            <ul role="alert" className="mt-2 list-disc pl-5 text-destructive">
              {faults.map((issue) => (
                <li key={`${issue.path}:${issue.message}`}>{issueText(issue, draft)}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      <h3 className="mb-4 border-b pb-1 text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        Workspace
      </h3>
      <fieldset disabled={busy || refused.length > 0} className="m-0 min-w-0 border-0 p-0">
        <Section title="Name">
          <Input
            aria-label="Workspace name"
            className="max-w-md"
            maxLength={100}
            dir="auto"
            value={config.workspace.name}
            onChange={(event) =>
              update((next) => {
                next.workspace.name = event.target.value
              })
            }
          />
        </Section>

        <Section
          title="Statuses"
          about="The columns of the board, from left to right. Renaming, recoloring, and reordering change no issue. Deleting a status that issues carry, or changing its category, rewrites those issues when the settings are saved."
        >
          <StatusList config={config} saved={saved} onChange={update} />
        </Section>

        <Section title="Priorities" about="From the lowest to the highest.">
          <PriorityList config={config} saved={saved} onChange={update} />
        </Section>

        <Section
          title="Fields"
          about="A field that is switched off is hidden everywhere. Its values stay in the issue files and show again when it is switched on."
        >
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Field
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Use
                </th>
                <th scope="col" className="py-2 font-medium">
                  On cards
                </th>
              </tr>
            </thead>
            <tbody>
              {CONFIGURABLE_FIELDS.map((field) => (
                <tr key={field} className="border-b">
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                    {FIELD_NAMES[field]}
                  </th>
                  <td className="py-1.5 pr-3">
                    <Select
                      aria-label={`Use of the field ${FIELD_NAMES[field]}`}
                      className="h-8 w-36"
                      value={config.fields[field].mode}
                      onChange={(event) =>
                        update((next) => {
                          next.fields[field].mode =
                            MODES.find(([mode]) => mode === event.target.value)?.[0] ?? "optional"
                        })
                      }
                    >
                      {MODES.map(([mode, label]) => (
                        <option key={mode} value={mode}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="py-1.5">
                    <input
                      type="checkbox"
                      aria-label={`Show ${FIELD_NAMES[field]} on cards`}
                      className="size-4 accent-primary"
                      checked={config.fields[field].visibility === "card_and_details"}
                      disabled={config.fields[field].mode === "off"}
                      onChange={(event) =>
                        update((next) => {
                          next.fields[field].visibility = event.target.checked ? "card_and_details" : "details_only"
                        })
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section title="Automatic archiving">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={config.archiving.automatic.enabled}
                onChange={(event) =>
                  update((next) => {
                    next.archiving.automatic.enabled = event.target.checked
                  })
                }
              />
              Archive completed issues automatically
            </label>
            <label className="inline-flex items-center gap-2">
              after
              <Input
                type="number"
                aria-label="Days before a completed issue is archived"
                className="h-8 w-24"
                min={1}
                max={3650}
                value={config.archiving.automatic.after_days}
                disabled={!config.archiving.automatic.enabled}
                onChange={(event) =>
                  update((next) => {
                    next.archiving.automatic.after_days = whole(event.target.value)
                  })
                }
              />
              days
            </label>
          </div>
        </Section>

        <Section title="Versions of the configuration" about="Every change to these settings is kept as a version.">
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <label className="inline-flex items-center gap-2">
              Keep the newest
              <Input
                type="number"
                aria-label="Versions of the configuration to keep"
                className="h-8 w-24"
                min={1}
                value={config.configuration_history.max_revisions ?? ""}
                disabled={config.configuration_history.max_revisions === null}
                onChange={(event) =>
                  update((next) => {
                    next.configuration_history.max_revisions = whole(event.target.value)
                  })
                }
              />
              versions
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={config.configuration_history.max_revisions === null}
                onChange={(event) =>
                  update((next) => {
                    next.configuration_history.max_revisions = event.target.checked
                      ? null
                      : (saved.configuration_history.max_revisions ?? 30)
                  })
                }
              />
              Keep every version
            </label>
          </div>
        </Section>
      </fieldset>

      <Section title="History of the configuration">
        <ConfigHistory locked={locked} />
      </Section>

      <Section
        title="Tags"
        about="Renaming or merging a tag rewrites every issue on the board and in the archive that carries it, at once."
      >
        {tagsOff ? (
          <p className="text-sm text-muted-foreground">The field Tags is switched off.</p>
        ) : (
          <TagList disabled={busy} />
        )}
      </Section>

      <h3 className="mb-4 border-b pb-1 text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        Application
      </h3>
      <Section title="Theme" about="For this computer, not for the workspace. The View menu changes it too.">
        <ThemeSwitcher />
      </Section>
      <Section
        title="Order of updates"
        about="The order an issue shows its updates in when it is opened, for this computer. An open issue can show the other order until it is closed. In the file they stay oldest first."
      >
        <UpdatesOrderSwitcher />
      </Section>

      {busy && progress !== null && (
        // It cannot be dismissed: the change is all or nothing, and it is on its way.
        <Dialog title="Rewriting issues" onClose={() => undefined}>
          <progress
            aria-label="How far the change has come"
            className="w-full"
            max={progress.total}
            value={progress.done}
          />
          <p className="mt-2 text-sm text-muted-foreground">
            Step {progress.done} of {progress.total}. Nothing else is written until this is through.
          </p>
        </Dialog>
      )}
    </section>
  )
}
