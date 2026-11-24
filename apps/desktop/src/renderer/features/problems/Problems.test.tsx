import type { WorkspaceProblem } from "@napkid/contracts"
import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { App } from "@/app/App"
import { createFakeApi, issue } from "@/test/fake-api"

const PROBLEMS = [
  {
    path: "000007.md",
    code: "status-unknown" as const,
    id: 7,
    message: 'The status "blocked" is not one of the statuses of this workspace.',
  },
  {
    path: "000008.md",
    code: "frontmatter-invalid" as const,
    id: 8,
    line: 3,
    message: "The frontmatter is not valid YAML: Missing closing quote.",
  },
  { path: "8.md", code: "name-not-canonical" as const, id: 8, message: "The file name is not in the standard form." },
  {
    path: "8.md",
    code: "duplicate-id" as const,
    id: 8,
    message: 'Issue 8 exists more than once: also as "000008.md".',
  },
]

function renderApp(problems: readonly WorkspaceProblem[] = PROBLEMS) {
  const fake = createFakeApi({ workspace: { issues: [issue(1)], problems } })
  render(<App api={fake.api} />)
  return { fake, user: userEvent.setup() }
}

describe("workspace problems (spec 11.6)", () => {
  it("INV-13 shows a banner with the number of files, which can be dismissed while the toolbar keeps the count", async () => {
    const { user } = renderApp()
    const banner = await screen.findByRole("region", { name: "Workspace problems" })
    expect(banner).toHaveTextContent("3 workspace files need attention")
    await user.click(within(banner).getByRole("button", { name: "Dismiss" }))
    expect(screen.queryByRole("region", { name: "Workspace problems" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Problems (4)" })).toBeVisible()
  })

  it("has no banner and no indicator when every file is fine", async () => {
    renderApp([])
    await screen.findByRole("tab", { name: "Board" })
    expect(screen.queryByRole("region", { name: "Workspace problems" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^Problems/ })).not.toBeInTheDocument()
  })

  it("lists each problem with its path, category, explanation, and line in a tab of its own", async () => {
    const { user } = renderApp()
    await user.click(
      within(await screen.findByRole("region", { name: "Workspace problems" })).getByRole("button", {
        name: "View problems",
      }),
    )
    expect(screen.getByRole("tab", { name: "Problems", selected: true })).toBeVisible()
    // One entry for a file, with everything that is wrong with it.
    const items = screen.getAllByRole("listitem")
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent("000007.md")
    expect(items[0]).toHaveTextContent("Unknown status")
    expect(items[1]).toHaveTextContent("Invalid frontmatter")
    expect(items[1]).toHaveTextContent("Line 3")
    expect(items[1]).toHaveTextContent("Missing closing quote")
    expect(items[2]).toHaveTextContent("8.md")
    expect(items[2]).toHaveTextContent("Unusual file name")
    expect(items[2]).toHaveTextContent("Duplicate ID")
    expect(items[2]).toHaveTextContent('also as "000008.md"')

    await user.click(screen.getByRole("button", { name: "Close Problems" }))
    expect(screen.getByRole("tab", { name: "Board", selected: true })).toBeVisible()
    expect(screen.queryByRole("tab", { name: "Problems" })).not.toBeInTheDocument()
  })

  it("lists a problem that belongs to no issue file, such as a link where an attachment folder belongs", async () => {
    const { fake, user } = renderApp([
      {
        path: "attachments/000001",
        code: "symlink" as const,
        message: "This is a symbolic link. napkid does not follow links.",
      },
    ])
    await user.click(await screen.findByRole("button", { name: "View problems" }))

    const items = screen.getAllByRole("listitem")
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveTextContent("attachments/000001")
    expect(items[0]).toHaveTextContent("napkid does not follow links")
    // Nothing the app could do about it is offered, and the issue beside it stays on the board.
    expect(within(items[0] as HTMLElement).queryByRole("combobox")).not.toBeInTheDocument()
    // INV-10: a link is not handed to a program that would follow it. It can be shown where it is.
    expect(within(items[0] as HTMLElement).queryByRole("button", { name: "Open in editor" })).not.toBeInTheDocument()
    await user.click(within(items[0] as HTMLElement).getByRole("button", { name: "Reveal in file manager" }))
    expect(fake.problemRequests).toEqual(["reveal attachments/000001"])
    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(await screen.findByRole("button", { name: /^Issue 1:/ })).toBeVisible()
  })

  it("scenario R: Choose status puts a file with an unknown status back on the board", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: "Problems (4)" }))
    const entry = screen.getAllByRole("listitem")[0] as HTMLElement
    expect(within(entry).getByLabelText("Choose status")).toHaveValue("backlog")
    await user.selectOptions(within(entry).getByLabelText("Choose status"), "In Review")
    await user.click(within(entry).getByRole("button", { name: "Apply" }))
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2))
    expect(screen.queryByText("000007.md")).not.toBeInTheDocument()
    expect(fake.issues().map((entryIssue) => `${entryIssue.id}:${entryIssue.status}`)).toEqual([
      "1:backlog",
      "7:in-review",
    ])

    await user.click(screen.getByRole("tab", { name: "Board" }))
    expect(
      within(screen.getByRole("region", { name: "In Review" })).getByRole("button", { name: "Issue 7: Issue 7" }),
    ).toBeVisible()
    // Only the unknown-status case can be fixed here.
    await user.click(screen.getByRole("tab", { name: "Problems" }))
    expect(screen.queryByLabelText("Choose status")).not.toBeInTheDocument()
  })

  it("shows why a status could not be applied", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: "Problems (4)" }))
    fake.failNext("chooseStatus", { code: "ISSUE_READ_ONLY", message: "Issue 7 cannot be changed in napkid." })
    await user.click(screen.getByRole("button", { name: "Apply" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Issue 7 cannot be changed in napkid.")
    expect(screen.getAllByRole("listitem")).toHaveLength(3)
  })

  it("offers Retry, Open in editor, and Reveal in file manager for each file, which it names by its place in the workspace", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: "Problems (4)" }))
    const twice = within(screen.getByRole("listitem", { name: "8.md" }))

    // A file with two problems has one set of actions.
    await user.click(twice.getByRole("button", { name: "Open in editor" }))
    await user.click(twice.getByRole("button", { name: "Reveal in file manager" }))
    await user.click(
      within(screen.getByRole("listitem", { name: "000008.md" })).getByRole("button", { name: "Open in editor" }),
    )
    expect(fake.problemRequests).toEqual(["open 8.md", "reveal 8.md", "open 000008.md"])
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()

    const before = fake.calls.filter((call) => call === "refresh").length
    await user.click(twice.getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(fake.calls.filter((call) => call === "refresh")).toHaveLength(before + 1))
  })

  it("INV-13 says why a file could not be opened or shown, beside that file, until it works", async () => {
    const { fake, user } = renderApp()
    await user.click(await screen.findByRole("button", { name: "Problems (4)" }))
    const entry = within(screen.getByRole("listitem", { name: "000008.md" }))

    fake.systemRefusesToOpen("The system could not open the file in another program. Use Reveal in file manager.")
    await user.click(entry.getByRole("button", { name: "Open in editor" }))
    expect(await entry.findByRole("alert")).toHaveTextContent("Use Reveal in file manager")
    // The other files say nothing.
    expect(screen.getAllByRole("alert")).toHaveLength(1)

    fake.failNext("revealProblem", { code: "INVALID_PATH", message: "The file is not there any more." })
    await user.click(entry.getByRole("button", { name: "Reveal in file manager" }))
    await waitFor(() => expect(entry.getByRole("alert")).toHaveTextContent("The file is not there any more."))

    fake.systemRefusesToOpen(null)
    await user.click(entry.getByRole("button", { name: "Open in editor" }))
    await waitFor(() => expect(entry.queryByRole("alert")).not.toBeInTheDocument())

    fake.failNext("openProblem", {
      code: "INVALID_PATH",
      message: "napkid hands only a regular file to another program.",
    })
    await user.click(entry.getByRole("button", { name: "Open in editor" }))
    expect(await entry.findByRole("alert")).toHaveTextContent("only a regular file")
  })

  it("follows problems that come and go, and retries on request", async () => {
    const { fake, user } = renderApp([])
    await screen.findByRole("tab", { name: "Board" })
    act(() => fake.changeProblems(PROBLEMS.slice(0, 1)))
    expect(await screen.findByRole("region", { name: "Workspace problems" })).toHaveTextContent(
      "1 workspace file needs attention",
    )
    await user.click(screen.getByRole("button", { name: "Problems (1)" }))
    await user.click(screen.getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(fake.calls).toContain("refresh"))
    act(() => fake.changeProblems([]))
    expect(await screen.findByText("Every file in this workspace is fine.")).toBeVisible()
  })
})
