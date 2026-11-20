import type { Revision, RevisionEvent } from "@napkid/contracts"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { typeInEditor } from "@/test/editor"
import { createFakeApi, type FakeWorkspace, issue, update } from "@/test/fake-api"

/** A revision as the main process hands it out. Its snapshot says which revision it is. */
function revision(number: number, events: RevisionEvent[], overrides: Partial<Revision> = {}): Revision {
  return {
    revision: number,
    timestamp: `2026-11-0${number}T10:00:00Z`,
    source: "application",
    events,
    damaged: false,
    markdown: `---\ntitle: First\n---\n\nText of revision ${number}.\n`,
    issue: {
      title: "First",
      status: "backlog",
      priority: null,
      dueDate: null,
      tags: [],
      description: `Text of revision ${number}.`,
      updates: [],
    },
    ...overrides,
  }
}

const MOVE: RevisionEvent = { type: "rank_changed", from: "a", to: "b" }

const REVISIONS = [
  revision(1, [{ type: "issue_created" }]),
  revision(2, [{ type: "field_changed", field: "status", from: "backlog", to: "todo" }], {
    issue: {
      title: "As it was",
      status: "todo",
      priority: "high",
      dueDate: "2026-12-01",
      tags: ["backend", "later"],
      description: "Text **two**.",
      updates: [update("u-a", "An update of then.", { editedAt: "2026-11-02T09:00:00Z" })],
    },
  }),
  revision(3, [MOVE]),
  revision(4, [MOVE]),
  revision(5, [{ type: "description_changed" }, { type: "field_changed", field: "tags", from: [], to: ["a", "b"] }]),
  revision(6, [{ type: "external_change" }], { source: "external" }),
]

const WORKSPACE: FakeWorkspace = {
  issues: [issue(1, { title: "Renamed since", status: "todo" }), issue(2, { title: "Second" })],
  descriptions: { 1: "Text of revision 6." },
  revisions: { 1: REVISIONS },
}

function renderApp(workspace: FakeWorkspace = WORKSPACE) {
  const fake = createFakeApi({ workspace })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

type User = ReturnType<typeof userEvent.setup>
const panel = () => screen.getByRole("complementary", { name: "Issue panel" })
const section = () => within(panel()).getByRole("region", { name: "History" })
const question = (name: string) => screen.findByRole("dialog", { name })
const lines = (name: string) =>
  within(within(section()).getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((line) => line.querySelector("span")?.textContent)

async function openPanel(user: User, id = 1) {
  await user.click(await screen.findByRole("button", { name: new RegExp(`^Issue ${id}:`) }))
  await within(panel()).findByRole("region", { name: "History" })
}

/** Opens the history of issue 1 in the Versions view. */
async function openVersions(user: User) {
  await openPanel(user)
  await user.click(within(section()).getByRole("button", { name: "History" }))
  await user.click(await within(section()).findByRole("radio", { name: "Versions" }))
  await within(section()).findByRole("list", { name: "Versions, newest first" })
}

const version = (number: number) => within(section()).getByRole("button", { name: new RegExp(`^Revision ${number},`) })

async function choose(user: User, number: number) {
  await user.click(version(number))
  await within(section()).findByRole("region", { name: `Revision ${number}` })
}

describe("activity of an issue (spec 9.4)", () => {
  it("reads the history only when the user opens it", async () => {
    const { fake, user } = renderApp()
    await openPanel(user)

    expect(within(section()).getByRole("button", { name: "History" })).toHaveAttribute("aria-expanded", "false")
    expect(within(section()).queryByRole("list")).not.toBeInTheDocument()
    expect(fake.calls).not.toContain("listRevisions")

    await user.click(within(section()).getByRole("button", { name: "History" }))

    expect(await within(section()).findByRole("list", { name: "Activity, newest first" })).toBeVisible()
    expect(within(section()).getByRole("radio", { name: "Activity" })).toBeChecked()
    // The activity is told from the records alone: no snapshot is read for it.
    expect(fake.calls).not.toContain("getRevision")
  })

  it("tells what happened, newest first, and folds the moves within a column away", async () => {
    const { user } = renderApp()
    await openPanel(user)
    await user.click(within(section()).getByRole("button", { name: "History" }))
    await within(section()).findByRole("list", { name: "Activity, newest first" })

    expect(lines("Activity, newest first")).toEqual([
      "Changed outside napkid",
      "Description updated; Tags set to a, b",
      "Status changed from Backlog to Todo",
      "Issue created",
    ])
    const times = [...section().querySelectorAll("time")].map((time) => time.getAttribute("datetime"))
    expect(times[0]).toBe("2026-11-06T10:00:00Z")

    const moves = within(section()).getByRole("button", { name: "Show 2 moves within a column" })
    expect(moves).toHaveAttribute("aria-expanded", "false")
    await user.click(moves)

    expect(lines("Activity, newest first")).toHaveLength(6)
    expect(lines("Activity, newest first").slice(2, 4)).toEqual(["Moved within its column", "Moved within its column"])
    expect(within(section()).getByRole("button", { name: "Hide 2 moves within a column" })).toHaveAttribute(
      "aria-expanded",
      "true",
    )
  })

  it("offers nothing to fold when no revision is a mere move, and says so when there is no history", async () => {
    const { user } = renderApp({ ...WORKSPACE, revisions: { 1: REVISIONS.slice(0, 2), 2: [] } })
    await openPanel(user)
    await user.click(within(section()).getByRole("button", { name: "History" }))
    await within(section()).findByRole("list", { name: "Activity, newest first" })
    expect(within(section()).queryByRole("button", { name: /within a column/ })).not.toBeInTheDocument()

    await openPanel(user, 2)
    await user.click(within(section()).getByRole("button", { name: "History" }))
    expect(await within(section()).findByText(/This issue has no history yet/)).toBeVisible()
    expect(within(section()).queryByRole("list")).not.toBeInTheDocument()
  })

  it("follows the issue: a change made while the history is open is listed at once", async () => {
    const { user } = renderApp()
    await openPanel(user)
    await user.click(within(section()).getByRole("button", { name: "History" }))
    await within(section()).findByRole("list", { name: "Activity, newest first" })

    await user.selectOptions(within(panel()).getByRole("combobox", { name: "Status" }), "done")

    await waitFor(() => expect(lines("Activity, newest first")[0]).toBe("Status changed from Todo to Done"))
  })
})

describe("versions of an issue (spec 9.5)", () => {
  it("lists every revision, newest first, with who made it and what it did", async () => {
    const { user } = renderApp()
    await openVersions(user)

    const buttons = within(within(section()).getByRole("list", { name: "Versions, newest first" })).getAllByRole(
      "button",
    )
    expect(buttons).toHaveLength(6)
    expect(buttons[0]).toHaveTextContent(/^Revision 6.*by another program.*Changed outside napkid$/)
    expect(buttons[3]).toHaveTextContent(/^Revision 3.*by napkid.*Moved within its column$/)
    expect(buttons[0]).toHaveAccessibleName(/^Revision 6, .*, by another program: Changed outside napkid$/)
    expect(buttons.every((button) => button.getAttribute("aria-pressed") === "false")).toBe(true)
    expect(within(section()).queryByRole("button", { name: "Restore this revision" })).not.toBeInTheDocument()
  })

  it("previews a revision read-only: its fields, its description, and its updates as they were", async () => {
    const { fake, user } = renderApp()
    await openVersions(user)

    await choose(user, 2)

    expect(version(2)).toHaveAttribute("aria-pressed", "true")
    expect(within(section()).getByRole("radio", { name: "Preview" })).toBeChecked()
    expect(within(section()).getByText("As it was")).toBeVisible()
    const fields = section().querySelector("dl")
    expect(fields).toHaveTextContent("StatusTodoPriorityHighDue date2026-12-01Tagsbackend, later")
    expect(within(section()).getByText("two").tagName).toBe("STRONG")
    const then = within(section()).getByRole("list", { name: "Updates in this revision" })
    expect(then).toHaveTextContent("An update of then.")
    expect(then).toHaveTextContent("(edited)")
    // Looking changes nothing.
    expect(section().querySelector('[data-slot="markdown-editor"]')).toBeNull()
    expect(fake.restoreRequests).toEqual([])

    await choose(user, 6)
    expect(within(section()).getByText("Revision 6 (current)")).toBeVisible()
    expect(section().querySelector("dl")).toHaveTextContent("StatusBacklog")
    expect(section().querySelector("dl")).not.toHaveTextContent("Priority")
  })

  it("shows a file that a revision refers to as it is now: an image when it is there, missing when it is gone", async () => {
    const then = revision(1, [{ type: "issue_created" }], {
      issue: {
        ...((REVISIONS[0] as Revision).issue as NonNullable<Revision["issue"]>),
        description:
          "![kept](attachments/000001/kept.png) ![gone](attachments/000001/gone.png) [notes](attachments/000001/notes.txt)",
      },
    })
    const { fake, user } = renderApp({
      ...WORKSPACE,
      revisions: { 1: [then, REVISIONS[1] as Revision] },
      attachments: { 1: ["kept.png", "notes.txt"] },
    })
    await openVersions(user)
    await choose(user, 1)
    const shown = within(section()).getByRole("region", { name: "Revision 1" })

    expect(await within(shown).findByRole("img", { name: "kept" })).toHaveAttribute(
      "src",
      "napkid://attachments/id-started/1/kept.png",
    )
    expect(within(shown).getAllByRole("img")).toHaveLength(1)
    expect(shown).toHaveTextContent("Image: gone (attachments/000001/gone.png) - the file is missing")
    await user.click(within(shown).getByRole("link", { name: "notes" }))
    await waitFor(() => expect(fake.revealAttachmentRequests).toEqual([{ id: 1, name: "notes.txt" }]))
    expect(fake.linkRequests).toEqual([])
  })

  it("shows a snapshot that is not an issue file as the text it is", async () => {
    const broken = revision(2, [{ type: "external_change" }], { issue: null, markdown: "no front matter <b>here</b>" })
    const { user } = renderApp({ ...WORKSPACE, revisions: { 1: [REVISIONS[0] as Revision, broken] } })
    await openVersions(user)

    await choose(user, 2)

    expect(section().querySelector("pre")).toHaveTextContent("no front matter <b>here</b>")
    expect(section().querySelector("pre b")).toBeNull()
  })

  it("shows the difference to the revision before it, or to any other one the user picks", async () => {
    const { user } = renderApp()
    await openVersions(user)
    await choose(user, 2)

    await user.click(within(section()).getByRole("radio", { name: "Difference" }))

    const other = within(section()).getByRole("combobox", { name: "Compare with" })
    expect(other).toHaveValue("1")
    expect(
      within(other)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Revision 6 (current)", "Revision 5", "Revision 4", "Revision 3", "Revision 1"])
    expect(await within(section()).findByText(/^From revision 1 to revision 2\./)).toBeVisible()
    const content = () => section().querySelector('[data-slot="diff-view"]')?.shadowRoot?.querySelector(".cm-content")
    expect(content()).toHaveAttribute("aria-label", "Difference from revision 1 to revision 2")
    expect(content()?.querySelector(".cm-deletedChunk")).toHaveTextContent("Text of revision 1.")
    expect(content()).toHaveTextContent("Text of revision 2.")

    // The older revision is always the one on top, whichever of the two was chosen first.
    await user.selectOptions(other, "5")
    expect(await within(section()).findByText(/^From revision 2 to revision 5\./)).toBeVisible()
    await waitFor(() => expect(content()?.querySelector(".cm-deletedChunk")).toHaveTextContent("Text of revision 2."))
  })

  it("compares the first revision with the one after it, and says so when two revisions hold the same text", async () => {
    const same = revision(2, [MOVE], { markdown: (REVISIONS[0] as Revision).markdown })
    const { user } = renderApp({ ...WORKSPACE, revisions: { 1: [REVISIONS[0] as Revision, same] } })
    await openVersions(user)
    await choose(user, 1)

    await user.click(within(section()).getByRole("radio", { name: "Difference" }))

    expect(within(section()).getByRole("combobox", { name: "Compare with" })).toHaveValue("2")
    expect(await within(section()).findByText("The two revisions hold the same text.")).toBeVisible()
    expect(section().querySelector('[data-slot="diff-view"]')).toBeNull()
  })

  it("offers no difference when there is nothing to compare with", async () => {
    const { user } = renderApp({ ...WORKSPACE, revisions: { 1: REVISIONS.slice(0, 1) } })
    await openVersions(user)
    await choose(user, 1)

    expect(within(section()).getByRole("radio", { name: "Difference" })).toBeDisabled()
  })

  it("INV-13: marks a damaged revision, shows it as it is, and does not restore it", async () => {
    const damaged = revision(2, [], { damaged: true, timestamp: null, source: null })
    const { user } = renderApp({ ...WORKSPACE, revisions: { 1: [REVISIONS[0] as Revision, damaged] } })
    await openVersions(user)

    expect(version(2)).toHaveTextContent(/^Revision 2Unknown timeNot readableDamaged$/)
    expect(version(2)).toHaveAccessibleName("Revision 2, Unknown time: Not readable. Damaged")
    await choose(user, 2)

    expect(within(section()).getByRole("alert")).toHaveTextContent("This revision is damaged")
    expect(within(section()).getByText("Text of revision 2.")).toBeVisible()
    expect(within(section()).getByRole("button", { name: "Restore this revision" })).toBeDisabled()
  })

  it("INV-4: says why a revision could not be read", async () => {
    const { fake, user } = renderApp()
    await openVersions(user)
    fake.failNext("getRevision", { code: "PERMISSION_DENIED", message: "Revision 2 cannot be read." })

    await user.click(version(2))

    expect(await within(section()).findByRole("alert")).toHaveTextContent("Revision 2 cannot be read.")
    expect(within(section()).queryByRole("button", { name: "Restore this revision" })).not.toBeInTheDocument()
  })
})

describe("restoring a revision (spec 9.6)", () => {
  it("restores only after a yes, against the version on screen, and lists the restore as a new revision", async () => {
    const { fake, user } = renderApp()
    await openVersions(user)
    await choose(user, 1)

    await user.click(within(section()).getByRole("button", { name: "Restore this revision" }))
    const dialog = await question("Restore revision 1")
    expect(dialog).toHaveTextContent("That is recorded as a new revision. Nothing is removed from the history.")
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(fake.restoreRequests).toEqual([])

    await user.click(within(section()).getByRole("button", { name: "Restore this revision" }))
    await user.click(within(await question("Restore revision 1")).getByRole("button", { name: "Restore" }))

    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("First"))
    expect(fake.restoreRequests).toEqual([{ id: 1, revision: 1, seenVersion: issue(1).version }])
    expect(fake.description(1)).toBe("Text of revision 1.")
    await waitFor(() => expect(version(7)).toHaveTextContent("Restored to revision 1"))
    expect(within(section()).getAllByRole("button", { name: /^Revision \d/ })).toHaveLength(7)
  })

  it("asks for a status in place of one the workspace no longer has, and restores with the one chosen", async () => {
    const old = revision(1, [{ type: "issue_created" }], {
      issue: { ...(REVISIONS[0] as Revision).issue, title: "First", status: "blocked" } as Revision["issue"],
    })
    const { fake, user } = renderApp({ ...WORKSPACE, revisions: { 1: [old, REVISIONS[1] as Revision] } })
    await openVersions(user)
    await choose(user, 1)
    const restore = async () => {
      await user.click(within(section()).getByRole("button", { name: "Restore this revision" }))
      await user.click(within(await question("Restore revision 1")).getByRole("button", { name: "Restore" }))
    }

    await restore()

    expect(await within(section()).findByRole("alert")).toHaveTextContent(
      'The status "blocked" of that revision is not a status of this workspace.',
    )
    const replacement = within(section()).getByRole("combobox", {
      name: 'Status to restore with, in place of "blocked"',
    })
    expect(replacement).toHaveValue("backlog")
    expect(fake.issues().find((entry) => entry.id === 1)?.title).toBe("Renamed since")

    await user.selectOptions(replacement, "done")
    await restore()

    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("First"))
    expect(fake.restoreRequests.at(-1)).toMatchObject({ revision: 1, status: "done" })
    expect(within(panel()).getByRole("combobox", { name: "Status" })).toHaveValue("done")
    expect(within(section()).queryByRole("combobox", { name: /Status to restore with/ })).not.toBeInTheDocument()
    expect(within(section()).queryByRole("alert")).not.toBeInTheDocument()
  })

  it("asks for a priority in place of one the workspace no longer has, and no priority is an answer", async () => {
    const old = revision(1, [{ type: "issue_created" }], {
      issue: { ...(REVISIONS[0] as Revision).issue, priority: "critical" } as Revision["issue"],
    })
    const { fake, user } = renderApp({ ...WORKSPACE, revisions: { 1: [old, REVISIONS[1] as Revision] } })
    await openVersions(user)
    await choose(user, 1)
    const restore = async () => {
      await user.click(within(section()).getByRole("button", { name: "Restore this revision" }))
      await user.click(within(await question("Restore revision 1")).getByRole("button", { name: "Restore" }))
    }

    await restore()
    const replacement = await within(section()).findByRole("combobox", {
      name: 'Priority to restore with, in place of "critical"',
    })
    expect(replacement).toHaveValue("")
    expect(within(replacement).getAllByRole("option")[0]).toHaveTextContent("No priority")

    await restore()

    await waitFor(() => expect(fake.restoreRequests).toHaveLength(2))
    expect(fake.restoreRequests[0]).not.toHaveProperty("priority")
    expect(fake.restoreRequests[1]).toMatchObject({ revision: 1, priority: null })
    await waitFor(() => expect(within(panel()).getByLabelText("Title")).toHaveValue("First"))
  })

  it("INV-1: restores nothing over unsaved text, and says what to do first", async () => {
    const { fake, user } = renderApp()
    await openVersions(user)
    await choose(user, 1)
    expect(within(section()).getByRole("button", { name: "Restore this revision" })).toBeEnabled()

    await user.click(within(panel()).getByRole("radio", { name: "Write" }))
    typeInEditor(" And unsaved text.", panel())

    expect(within(section()).getByRole("button", { name: "Restore this revision" })).toBeDisabled()
    expect(within(section()).getByText("Save or discard your unsaved text first.")).toBeVisible()
    expect(fake.restoreRequests).toEqual([])
  })

  it("INV-1: restores nothing when the file changed in the meantime, and says so", async () => {
    const { fake, user } = renderApp()
    await openVersions(user)
    await choose(user, 1)
    // The view has not caught up with the other program's change yet.
    const release = fake.holdNext("get")
    fake.changeIssue(1, { description: "Written elsewhere." })

    await user.click(within(section()).getByRole("button", { name: "Restore this revision" }))
    await user.click(within(await question("Restore revision 1")).getByRole("button", { name: "Restore" }))

    expect(await within(section()).findByRole("alert")).toHaveTextContent("changed in the meantime")
    release()
    expect(fake.description(1)).toBe("Written elsewhere.")
  })

  it("restores nothing in an issue that cannot be changed", async () => {
    const { fake, user } = renderApp()
    await openVersions(user)
    await choose(user, 1)

    fake.breakIssue(1, "The front matter is not valid.")

    await waitFor(() => expect(within(section()).getByRole("button", { name: "Restore this revision" })).toBeDisabled())
  })
})
