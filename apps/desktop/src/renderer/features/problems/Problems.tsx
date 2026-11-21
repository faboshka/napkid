import type { ProblemCode, WorkspaceProblem } from "@napkid/contracts"
import { CircleAlert, X } from "lucide-react"
import { useState } from "react"
import { useUi, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Select } from "@/components/ui/input"

const CATEGORIES: Record<ProblemCode, string> = {
  unreadable: "Cannot be read",
  "invalid-utf8": "Not UTF-8 text",
  symlink: "Symbolic link",
  "frontmatter-missing": "No frontmatter",
  "frontmatter-invalid": "Invalid frontmatter",
  "id-invalid": "Invalid ID",
  "title-invalid": "Invalid title",
  "status-invalid": "Invalid status",
  "status-unknown": "Unknown status",
  "id-mismatch": "File name and ID differ",
  "name-not-canonical": "Unusual file name",
  "duplicate-id": "Duplicate ID",
  "markers-invalid": "Invalid structure",
  "config-invalid": "Configuration cannot be used",
}

function sentence(count: number): string {
  return count === 1 ? "1 workspace file needs attention" : `${count} workspace files need attention`
}

/** Says that files need attention (spec 11.6). It can be dismissed; the toolbar keeps showing the count. */
export function ProblemsBanner() {
  const count = useWorkspace((state) => new Set(state.problems.map((problem) => problem.path)).size)
  const dismissed = useUi((state) => state.bannerDismissed)
  const dismiss = useUi((state) => state.dismissBanner)
  const showTab = useUi((state) => state.showTab)
  if (count === 0 || dismissed) {
    return null
  }
  return (
    <section aria-label="Workspace problems" className="flex items-center gap-3 border-b px-3 py-2 text-sm">
      <CircleAlert aria-hidden="true" className="size-4 text-destructive" />
      <span>{sentence(count)}</span>
      <Button variant="outline" size="sm" onClick={() => showTab("problems")}>
        View problems
      </Button>
      <span className="flex-1" />
      <Button variant="ghost" size="icon" aria-label="Dismiss" onClick={dismiss}>
        <X aria-hidden="true" />
      </Button>
    </section>
  )
}

function ChooseStatus({ problem }: { problem: WorkspaceProblem }) {
  const statuses = useWorkspace((state) => state.workspace?.config.statuses)
  const chooseStatus = useWorkspace((state) => state.chooseStatus)
  const [status, setStatus] = useState(statuses?.default ?? "")
  const [error, setError] = useState<string | null>(null)
  const { id } = problem
  if (statuses === undefined || id === undefined) {
    return null
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <label className="inline-flex items-center gap-2 text-sm">
        Choose status
        <Select className="h-8 w-44" value={status} onChange={(event) => setStatus(event.target.value)}>
          {statuses.options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </Select>
      </label>
      <Button
        size="sm"
        onClick={() => {
          void chooseStatus(id, status).then((result) => setError(result.ok ? null : result.error.message))
        }}
      >
        Apply
      </Button>
      {error !== null && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </div>
  )
}

/** The files that napkid cannot manage, with what is wrong with each (spec 11.6). */
export function ProblemsView() {
  const problems = useWorkspace((state) => state.problems)
  const refresh = useWorkspace((state) => state.refresh)
  return (
    <section aria-labelledby="problems-title" className="mx-auto max-w-3xl p-6">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id="problems-title" className="text-lg font-semibold">
          Workspace problems
        </h2>
        <Button variant="outline" size="sm" onClick={() => void refresh()}>
          Retry
        </Button>
      </div>
      {problems.length === 0 ? (
        <p className="text-sm text-muted-foreground">Every file in this workspace is fine.</p>
      ) : (
        <>
          <p className="mb-4 text-sm text-muted-foreground">
            These files are not used as they are, and are never changed by napkid. Fix them in an editor, then choose
            Retry.
          </p>
          <ul className="flex flex-col gap-3">
            {problems.map((problem) => (
              <li key={`${problem.path}:${problem.code}`} className="rounded-md border p-3">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <code className="text-sm font-semibold">{problem.path}</code>
                  <span className="text-xs font-medium text-destructive">{CATEGORIES[problem.code]}</span>
                  {problem.line !== undefined && (
                    <span className="text-xs text-muted-foreground">Line {problem.line}</span>
                  )}
                </div>
                <p dir="auto" className="mt-1 text-sm">
                  {problem.message}
                </p>
                {problem.code === "status-unknown" && <ChooseStatus problem={problem} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
