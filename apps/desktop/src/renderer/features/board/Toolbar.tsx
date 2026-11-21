import { Archive, CircleAlert, Filter, Plus, RefreshCw, Settings, Trash2, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useLifecycle, useUi, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Input, Select } from "@/components/ui/input"
import { isArranged, knownTags, NO_VALUE, type SortKey } from "./model"

const SORTS: ReadonlyArray<readonly [SortKey, string]> = [
  ["manual", "Manual order"],
  ["priority", "Priority"],
  ["due", "Due date"],
  ["updated", "Last updated"],
]

function Choice(props: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-sm">
      <input type="checkbox" checked={props.checked} onChange={props.onChange} className="size-4 accent-primary" />
      <span dir="auto">{props.label}</span>
    </label>
  )
}

/** The toolbar of the board (spec 12.2): new issue, quick find, filters, sort, archive, trash, problems, refresh, workspace. */
export function Toolbar({ onCloseWorkspace }: { onCloseWorkspace: () => void }) {
  const config = useWorkspace((state) => state.workspace?.config)
  const issues = useWorkspace((state) => state.issues)
  const problemCount = useWorkspace((state) => state.problems.length)
  const refresh = useWorkspace((state) => state.refresh)
  const reloadStored = useLifecycle((state) => state.reload)
  const ui = useUi((state) => state)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const find = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (ui.findRequests > 0) {
      find.current?.focus()
      find.current?.select()
    }
  }, [ui.findRequests])

  if (config === undefined) {
    return null
  }
  const showPriorities = config.fields.priority.mode !== "off"
  const showTags = config.fields.tags.mode !== "off"
  const tags = knownTags(issues)
  const filterCount = ui.priorities.length + ui.tags.length

  return (
    <div className="border-b">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <Button size="sm" onClick={() => ui.startNewIssue(config.statuses.default)}>
          <Plus aria-hidden="true" />
          New issue
        </Button>
        <Input
          ref={find}
          type="search"
          aria-label="Quick find"
          placeholder="Find by title or #ID"
          className="h-8 w-56"
          value={ui.quickFind}
          onChange={(event) => ui.setQuickFind(event.target.value)}
        />
        {(showPriorities || showTags) && (
          <Button
            variant="outline"
            size="sm"
            aria-expanded={filtersOpen}
            aria-controls="board-filters"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <Filter aria-hidden="true" />
            Filters{filterCount > 0 ? ` (${filterCount})` : ""}
          </Button>
        )}
        <label className="inline-flex items-center gap-2 text-sm">
          Sort
          <Select
            className="h-8 w-40"
            value={ui.sort.key}
            onChange={(event) => ui.setSort({ key: event.target.value as SortKey, reversed: false })}
          >
            {SORTS.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        {ui.sort.key !== "manual" && (
          <Choice
            label="Reversed"
            checked={ui.sort.reversed}
            onChange={() => ui.setSort({ ...ui.sort, reversed: !ui.sort.reversed })}
          />
        )}
        {isArranged(ui) && (
          <Button variant="ghost" size="sm" onClick={ui.clearFilters}>
            <X aria-hidden="true" />
            Clear
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={() => ui.showTab("archive")}>
          <Archive aria-hidden="true" />
          Archive
        </Button>
        <Button variant="ghost" size="sm" onClick={() => ui.showTab("trash")}>
          <Trash2 aria-hidden="true" />
          Trash
        </Button>
        <Button variant="ghost" size="sm" onClick={() => ui.showTab("settings")}>
          <Settings aria-hidden="true" />
          Settings
        </Button>
        {problemCount > 0 && (
          <Button variant="outline" size="sm" onClick={() => ui.showTab("problems")}>
            <CircleAlert aria-hidden="true" className="text-destructive" />
            Problems ({problemCount})
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            // Refresh looks at the folder anew: the board, and the archive and the trash where they show.
            void refresh()
            reloadStored()
          }}
        >
          <RefreshCw aria-hidden="true" />
          Refresh
        </Button>
        <Button variant="ghost" size="sm" onClick={onCloseWorkspace}>
          Close workspace
        </Button>
      </div>
      {filtersOpen && (
        <div id="board-filters" className="flex flex-col gap-2 border-t px-3 py-2">
          {showPriorities && (
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <legend className="float-left mr-4 text-sm font-medium">Priority</legend>
              {config.priorities.options.map((option) => (
                <Choice
                  key={option.id}
                  label={option.name}
                  checked={ui.priorities.includes(option.id)}
                  onChange={() => ui.toggleFilter("priorities", option.id)}
                />
              ))}
              <Choice
                label="No priority"
                checked={ui.priorities.includes(NO_VALUE)}
                onChange={() => ui.toggleFilter("priorities", NO_VALUE)}
              />
            </fieldset>
          )}
          {showTags && (
            <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <legend className="float-left mr-4 text-sm font-medium">Tags</legend>
              {tags.map((tag) => (
                <Choice
                  key={tag}
                  label={tag}
                  checked={ui.tags.includes(tag)}
                  onChange={() => ui.toggleFilter("tags", tag)}
                />
              ))}
              <Choice
                label="No tags"
                checked={ui.tags.includes(NO_VALUE)}
                onChange={() => ui.toggleFilter("tags", NO_VALUE)}
              />
            </fieldset>
          )}
        </div>
      )}
      {isArranged(ui) && (
        <p className="border-t px-3 py-1 text-xs text-muted-foreground">
          Cards cannot be dragged while a search, a filter, or a sort is active: the place of a dropped card would be
          unclear.
        </p>
      )}
    </div>
  )
}
