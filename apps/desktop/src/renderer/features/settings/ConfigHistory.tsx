import type { ConfigRevisionInfo } from "@napkid/contracts"
import { useNavigation, usePrompts, useSettings, useWorkspace } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { formatTime } from "@/features/lifecycle/StoredIssue"

function origin(revision: ConfigRevisionInfo): string {
  if (revision.damaged || revision.source === null) {
    return "Not readable"
  }
  return revision.source === "external" ? "Changed by another program" : "Saved in napkid"
}

/**
 * The versions of the configuration (spec 7.8): a list, the newest first, each with a look at the
 * file as it was, and a way back to it. `locked` says why nothing can be restored now, when it cannot.
 */
export function ConfigHistory({ locked }: { locked: string | null }) {
  const revisions = useSettings((state) => state.revisions)
  const preview = useSettings((state) => state.preview)
  const busy = useSettings((state) => state.busy)
  const showRevision = useSettings((state) => state.showRevision)
  const closePreview = useSettings((state) => state.closePreview)
  const restore = useSettings((state) => state.restore)
  const version = useWorkspace((state) => state.workspace?.configVersion)
  const ask = usePrompts((state) => state.ask)
  const navigation = useNavigation()

  if (revisions === null || version === undefined) {
    return <p className="text-sm text-muted-foreground">Loading...</p>
  }
  if (revisions.length === 0) {
    return <p className="text-sm text-muted-foreground">No version of the configuration has been kept yet.</p>
  }

  async function start(revision: ConfigRevisionInfo, seen: string) {
    const choice = await ask({
      title: `Restore version ${revision.revision}`,
      message:
        `The configuration becomes what it was on ${formatTime(revision.timestamp)}, as a new version. ` +
        "Issues are not changed back. It is refused when issues carry a status or a priority that the version does not have.",
      actions: [
        { id: "cancel", label: "Cancel", variant: "outline" },
        { id: "restore", label: "Restore" },
      ],
      cancel: "cancel",
    })
    if (choice === "restore") {
      await restore(revision.revision, seen, navigation.beingEdited())
    }
  }

  return (
    <>
      {locked !== null && <p className="mb-2 text-sm text-muted-foreground">{locked}</p>}
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th scope="col" className="py-2 pr-3 font-medium">
              Version
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              When
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              How
            </th>
            <th scope="col" className="py-2 font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {revisions.toReversed().map((revision) => (
            <tr key={revision.revision} className="border-b">
              <td className="py-1.5 pr-3 whitespace-nowrap">
                {revision.revision}
                {revision.current && <span className="ml-2 rounded-sm border px-1.5 text-xs">Current</span>}
              </td>
              <td className="py-1.5 pr-3 whitespace-nowrap">{formatTime(revision.timestamp)}</td>
              <td className="py-1.5 pr-3">{origin(revision)}</td>
              <td className="py-1.5 text-right whitespace-nowrap">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Look at version ${revision.revision}`}
                  onClick={() => void showRevision(revision.revision)}
                >
                  View
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Restore version ${revision.revision}`}
                  disabled={busy || locked !== null || revision.current || revision.damaged}
                  onClick={() => void start(revision, version)}
                >
                  Restore
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {preview !== null && (
        <section aria-label={`Version ${preview.revision} of the configuration`} className="mt-3 rounded-md border">
          <div className="flex items-center gap-2 border-b px-3 py-2 text-sm">
            <h5 className="flex-1 font-medium">
              Version {preview.revision}, {formatTime(preview.timestamp)}
            </h5>
            <Button variant="ghost" size="sm" onClick={closePreview}>
              Close
            </Button>
          </div>
          {(preview.damaged || preview.config === null) && (
            <p role="alert" className="border-b px-3 py-2 text-sm text-destructive">
              {preview.damaged
                ? "This version is not what was recorded: its content or its record was changed. It cannot be restored."
                : "This version is not a configuration that this napkid can use. It cannot be restored."}
            </p>
          )}
          <pre dir="ltr" className="max-h-96 overflow-auto p-3 text-xs">
            {preview.text}
          </pre>
        </section>
      )}
    </>
  )
}
