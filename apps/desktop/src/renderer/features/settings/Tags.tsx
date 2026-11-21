import { isValidTag, type TagInfo } from "@napkid/contracts"
import { type FormEvent, useState } from "react"
import { useNavigation, usePrompts, useSettings } from "@/app/stores"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { caseTwin } from "./model"

function uses(tag: TagInfo): string {
  const total = tag.active + tag.archived
  const issues = total === 1 ? "1 issue" : `${total} issues`
  return tag.archived === 0 ? issues : `${issues}, ${tag.archived} of them archived`
}

/** What is to be said about a name before it is used: not a tag, or one that differs from another only by case. */
function remark(name: string, tags: readonly TagInfo[], own: readonly string[]): string | null {
  const wanted = name.trim()
  if (wanted === "") {
    return null
  }
  if (!isValidTag(wanted)) {
    return "A tag is 1 to 50 characters with no comma and no line break."
  }
  const alike = caseTwin(
    wanted,
    tags.map((tag) => tag.tag).filter((tag) => !own.includes(tag)),
  )
  return alike === null ? null : `The tag "${alike}" differs from this one only by case. The two stay two tags.`
}

/**
 * The tags of the workspace (spec 7.6): rename one everywhere, or merge several into one. Both rewrite
 * the active and the archived issues that carry the tag, at once, and are no change to the configuration.
 */
export function TagList({ disabled }: { disabled: boolean }) {
  const tags = useSettings((state) => state.tags)
  const renameTag = useSettings((state) => state.renameTag)
  const mergeTags = useSettings((state) => state.mergeTags)
  const ask = usePrompts((state) => state.ask)
  const navigation = useNavigation()
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [chosen, setChosen] = useState<readonly string[]>([])
  const [into, setInto] = useState("")

  if (tags === null) {
    return <p className="text-sm text-muted-foreground">Loading...</p>
  }
  if (tags.length === 0) {
    return <p className="text-sm text-muted-foreground">No issue on the board or in the archive has a tag.</p>
  }
  const selected = chosen.filter((tag) => tags.some((other) => other.tag === tag))
  const count = (names: readonly string[]): number =>
    tags.filter((tag) => names.includes(tag.tag)).reduce((sum, tag) => sum + tag.active + tag.archived, 0)

  async function rename(event: FormEvent, from: string) {
    event.preventDefault()
    const to = name.trim()
    if (to === "" || to === from) {
      setRenaming(null)
      return
    }
    const choice = await ask({
      title: "Rename tag",
      message: `"${from}" becomes "${to}" in ${count([from]) === 1 ? "1 issue" : `${count([from])} issues`}. Each gets a revision. Issues in the trash are not touched.`,
      actions: [
        { id: "cancel", label: "Cancel", variant: "outline" },
        { id: "rename", label: "Rename" },
      ],
      cancel: "cancel",
    })
    if (choice === "rename" && (await renameTag(from, to, navigation.beingEdited()))) {
      setRenaming(null)
    }
  }

  async function merge(event: FormEvent) {
    event.preventDefault()
    const target = into.trim()
    const sources = selected.filter((tag) => tag !== target)
    if (target === "" || sources.length === 0) {
      return
    }
    const choice = await ask({
      title: "Merge tags",
      message: `${sources.map((tag) => `"${tag}"`).join(", ")} ${sources.length === 1 ? "becomes" : "become"} "${target}" in up to ${count(sources)} issues. Each gets a revision. This cannot be taken apart again.`,
      actions: [
        { id: "cancel", label: "Cancel", variant: "outline" },
        { id: "merge", label: "Merge" },
      ],
      cancel: "cancel",
    })
    if (choice === "merge" && (await mergeTags(sources, target, navigation.beingEdited()))) {
      setChosen([])
      setInto("")
    }
  }

  const renameRemark = renaming === null ? null : remark(name, tags, [renaming])
  // The chosen tags go into the new one, so a likeness to one of them is nothing to point out.
  const mergeRemark = remark(into, tags, selected)
  return (
    <>
      <ul className="flex flex-col">
        {tags.map((tag) => (
          <li key={tag.tag} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1.5 text-sm">
            {renaming === tag.tag ? (
              <form
                className="flex flex-1 flex-wrap items-center gap-2"
                onSubmit={(event) => void rename(event, tag.tag)}
              >
                <Input
                  aria-label={`New name for the tag ${tag.tag}`}
                  className="h-8 w-56"
                  maxLength={50}
                  dir="auto"
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <Button type="submit" size="sm" disabled={disabled || name.trim() === "" || !isValidTag(name.trim())}>
                  Rename
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setRenaming(null)}>
                  Cancel
                </Button>
                {renameRemark !== null && <span className="basis-full text-muted-foreground">{renameRemark}</span>}
              </form>
            ) : (
              <>
                <label className="inline-flex min-w-0 flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    aria-label={`Choose the tag ${tag.tag} for merging`}
                    checked={selected.includes(tag.tag)}
                    onChange={() =>
                      setChosen(
                        selected.includes(tag.tag)
                          ? selected.filter((other) => other !== tag.tag)
                          : [...selected, tag.tag],
                      )
                    }
                  />
                  <span dir="auto" className="truncate font-medium">
                    {tag.tag}
                  </span>
                </label>
                <span className="text-muted-foreground">{uses(tag)}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Rename the tag ${tag.tag}`}
                  disabled={disabled}
                  onClick={() => {
                    setRenaming(tag.tag)
                    setName(tag.tag)
                  }}
                >
                  Rename
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      {selected.length > 0 && (
        <form className="mt-3 flex flex-wrap items-center gap-2 text-sm" onSubmit={(event) => void merge(event)}>
          <label className="inline-flex items-center gap-2">
            {selected.length === 1 ? "Merge the chosen tag into" : `Merge the ${selected.length} chosen tags into`}
            <Input
              aria-label="Tag to merge into"
              className="h-8 w-56"
              maxLength={50}
              dir="auto"
              list="settings-known-tags"
              value={into}
              onChange={(event) => setInto(event.target.value)}
            />
          </label>
          <datalist id="settings-known-tags">
            {tags.map((tag) => (
              <option key={tag.tag} value={tag.tag} />
            ))}
          </datalist>
          <Button
            type="submit"
            size="sm"
            disabled={disabled || !isValidTag(into.trim()) || selected.every((tag) => tag === into.trim())}
          >
            Merge
          </Button>
          {mergeRemark !== null && <span className="basis-full text-muted-foreground">{mergeRemark}</span>}
        </form>
      )}
    </>
  )
}
