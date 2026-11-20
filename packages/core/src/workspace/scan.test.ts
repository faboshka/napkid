import { defaultWorkspaceConfig, type WorkspaceConfig } from "@napkid/contracts"
import { describe, expect, it } from "vitest"
import { createFaultFileSystem } from "../persistence/fault-file-system"
import { createMemoryFileSystem, type MemoryFileSystem } from "../persistence/memory-file-system"
import { bytes } from "../test-support/bytes"
import { issueText } from "../test-support/workspace"
import { compareIssues, scanActiveIssues } from "./scan"

const config = defaultWorkspaceConfig("Scan")

async function workspace(files: Record<string, string>, mtime = 1_800_000_000_000): Promise<MemoryFileSystem> {
  const fs = createMemoryFileSystem({ now: () => mtime })
  for (const [path, content] of Object.entries(files)) {
    await fs.makeDir(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")
    await fs.createExclusive(path, bytes(content))
  }
  return fs
}

function codes(problems: readonly { path: string; code: string }[]): string[] {
  return problems.map((problem) => `${problem.path}: ${problem.code}`)
}

describe("scanning the workspace root (spec 5.2, 6.8)", () => {
  it("indexes issue files and ignores everything else without a word", async () => {
    const fs = await workspace({
      "000001.md": issueText(1),
      "000002.md": issueText(2, ["priority: high", "tags: [a]"]).replace('rank: "V"', 'rank: "W"'),
      "README.md": "# not an issue",
      "notes.txt": "x",
      ".hidden": "x",
      "000003.markdown": "x",
      "000004 (conflicted copy).md": "x",
      "attachments/000001/a.png": "x",
      "sub/000009.md": issueText(9),
      ".napkid/archive/000050.md": "not even read",
      ".napkid/trash/000051.md": "not even read",
    })
    await fs.makeDir("000005.md")
    const result = await scanActiveIssues(fs, config, 0)
    expect(result.problems).toEqual([])
    expect(result.issues.map((issue) => issue.summary.id)).toEqual([1, 2])
    expect(result.issues[1]?.summary).toMatchObject({
      title: "Issue 2",
      status: "todo",
      priority: "high",
      tags: ["a"],
      warnings: [],
    })
  })

  it("INV-13 lists every file it cannot manage, with a code and a path", async () => {
    const fs = await workspace({
      "000001.md": issueText(1),
      "000002.md": issueText(3),
      "4.md": issueText(4),
      "000005.MD": issueText(5),
      "0.md": issueText(1),
      "99999999999999999999.md": "x",
      "000006.md": "no frontmatter",
      "000007.md": issueText(7).replace("status: todo", "status: nowhere"),
      "000008.md": issueText(8),
      "0000008.md": issueText(8),
      "000009.md": issueText(9),
      ".napkid/archive/000009.md": "archived copy",
      "000010.md": issueText(10),
      ".napkid/trash/000010.md": "trashed copy",
    })
    fs.addSymlink("000011.md")
    const result = await scanActiveIssues(fs, config, 0)
    expect(result.issues.map((issue) => issue.summary.id)).toEqual([1])
    expect(codes(result.problems)).toEqual([
      "0.md: id-invalid",
      "99999999999999999999.md: id-invalid",
      "000002.md: id-mismatch",
      "4.md: name-not-canonical",
      "000005.MD: name-not-canonical",
      "000006.md: frontmatter-missing",
      "000007.md: status-unknown",
      "0000008.md: duplicate-id",
      "0000008.md: name-not-canonical",
      "000008.md: duplicate-id",
      "000009.md: duplicate-id",
      "000010.md: duplicate-id",
      "000011.md: symlink",
    ])
    expect(result.problems.find((problem) => problem.path === "000002.md")).toEqual({
      path: "000002.md",
      code: "id-mismatch",
      id: 2,
      message: 'The file name stands for issue 2, but the "id" in the file is 3.',
    })
    expect(result.problems.find((problem) => problem.path === "000009.md")?.message).toContain(
      ".napkid/archive/000009.md",
    )
    expect(result.problems.find((problem) => problem.path === "000006.md")).toMatchObject({ id: 6, line: 1 })
  })

  it("reports a file it is not allowed to read, instead of failing or skipping it", async () => {
    const inner = await workspace({ "000001.md": issueText(1), "000002.md": issueText(2) })
    const fs = createFaultFileSystem(inner, {
      failures: [{ operation: "readFile", path: "000002.md", reason: "permission-denied" }],
    })
    const result = await scanActiveIssues(fs, config, 0)
    expect(result.issues.map((issue) => issue.summary.id)).toEqual([1])
    expect(result.problems).toEqual([
      {
        path: "000002.md",
        code: "unreadable",
        id: 2,
        message: "The file cannot be read. Permission denied: 000002.md.",
      },
    ])
  })

  it("drops a file that disappears during the scan", async () => {
    const inner = await workspace({ "000001.md": issueText(1) })
    const fs = createFaultFileSystem(inner, { failures: [{ operation: "readFile", reason: "not-found" }] })
    expect(await scanActiveIssues(fs, config, 0)).toEqual({ issues: [], problems: [], highestId: 1 })
  })

  it("fills times the file does not hold from its modification time (spec 6.7)", async () => {
    const fs = await workspace(
      { "000001.md": "---\nid: 1\ntitle: By hand\nstatus: todo\n---\n" },
      Date.UTC(2026, 10, 12, 8, 30, 15, 999),
    )
    const [issue] = (await scanActiveIssues(fs, config, 0)).issues.map((entry) => entry.summary)
    expect(issue).toMatchObject({
      rank: null,
      createdAt: "2026-11-12T08:30:15Z",
      updatedAt: "2026-11-12T08:30:15Z",
      completedAt: null,
    })
    expect(issue?.warnings.map((warning) => warning.code)).toEqual(["rank-missing"])
  })

  it("warns about issues that share a rank within a column, and only those", async () => {
    const fs = await workspace({
      "000001.md": issueText(1),
      "000002.md": issueText(2),
      "000003.md": issueText(3)
        .replace("status: todo", "status: done")
        .replace("---\n", '---\ncompleted_at: "2026-11-01T00:00:00Z"\n'),
      "000004.md": issueText(4).replace('rank: "V"', 'rank: "W"'),
    })
    const result = await scanActiveIssues(fs, config, 0)
    expect(
      result.issues.map((issue) => [issue.summary.id, issue.summary.warnings.map((warning) => warning.code)]),
    ).toEqual([
      [1, ["rank-duplicate"]],
      [2, ["rank-duplicate"]],
      [3, []],
      [4, []],
    ])
  })

  it("applies the field modes of the configuration (spec 7.3)", async () => {
    const required: WorkspaceConfig = {
      ...config,
      fields: {
        priority: { mode: "required", visibility: "card_and_details" },
        due_date: { mode: "required", visibility: "details_only" },
        tags: { mode: "required", visibility: "card_and_details" },
      },
    }
    const off: WorkspaceConfig = {
      ...config,
      fields: {
        priority: { mode: "off", visibility: "card_and_details" },
        due_date: { mode: "off", visibility: "details_only" },
        tags: { mode: "off", visibility: "card_and_details" },
      },
    }
    const files = {
      "000001.md": issueText(1),
      "000002.md": issueText(2, ["priority: nonsense", 'due_date: "never"', "tags: plain"]),
      "000003.md": issueText(3, ["priority: high", 'due_date: "2026-12-01"', "tags: [a]"]).replace(
        'rank: "V"',
        'rank: "W"',
      ),
    }
    const warnings = async (subject: WorkspaceConfig) =>
      (await scanActiveIssues(await workspace(files), subject, 0)).issues.map((issue) =>
        issue.summary.warnings.map((warning) => `${warning.code}:${warning.field}`),
      )
    expect(await warnings(required)).toEqual([
      [
        "required-field-missing:priority",
        "required-field-missing:due_date",
        "required-field-missing:tags",
        "rank-duplicate:rank",
      ],
      ["due-date-invalid:due_date", "tags-invalid:tags", "priority-unknown:priority", "rank-duplicate:rank"],
      [],
    ])
    expect(await warnings(off)).toEqual([["rank-duplicate:rank"], ["rank-duplicate:rank"], []])
    const kept = (await scanActiveIssues(await workspace(files), off, 0)).issues[2]?.summary
    expect(kept).toMatchObject({ priority: "high", dueDate: "2026-12-01", tags: ["a"] })
  })

  it("orders a column by rank, then ID, with unranked issues first", () => {
    const issue = (id: number, rank: string | null) => ({ id, rank }) as Parameters<typeof compareIssues>[0]
    const sorted = [issue(1, "b"), issue(2, "B"), issue(3, null), issue(4, "b"), issue(5, null), issue(6, "a0")].sort(
      compareIssues,
    )
    expect(sorted.map((entry) => entry.id)).toEqual([3, 5, 2, 6, 1, 4])
  })
})
