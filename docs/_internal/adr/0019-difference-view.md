# 0019. The difference between two revisions is CodeMirror's merge view (P7)

Status: Accepted

Date: 2026-11-20

## Context

Spec 9.5 wants the Versions view to show the difference between two revisions. The spec names
`@codemirror/merge` as the default and `diff` as the other candidate. Spike P7 was to judge the
quality of a read-only difference and whether it follows the themes. The content policy forbids
inline styles (ADR 0004), which is why the editor lives in a shadow tree (ADR 0015).

## Decision

1. The difference is shown by `@codemirror/merge` in its unified form: one read-only editor that
   holds the newer text, with what the older text had instead shown above each change, and with
   long stretches that did not change folded away.
2. It compares the snapshots as they are stored: the whole issue file, frontmatter included. A
   change to a field, to the description, and to an update all show in the same view.
3. It lives in a shadow tree like the editor, so the content policy is not touched.
4. Its colors are theme tokens: `--diff-added`, `--diff-added-strong`, `--diff-removed`,
   `--diff-removed-strong`, defined for the light and the dark theme. The package's own colors are
   fixed values and are overridden.
5. The view cannot change anything: it is read-only, not editable, and has no buttons to take a
   change back. Restore is a button of the Versions view and restores a whole revision.
6. The two snapshots are read through `history.getRevision`, each with its hash verified. There is
   no call that computes a difference: the main process knows nothing about how one is shown.
7. The Activity view does not use it. Activity is told from the metadata of the revisions alone.

## Alternatives considered

- The `diff` package with a view of our own: a second way to show text beside the editor, with its
  own wrapping, highlighting, direction handling, and keyboard behavior to build and to test.
- The side-by-side form of the same package: needs twice the width, and the side panel is narrow.
- Comparing the rendered Markdown: hides changes to the frontmatter and to the markers, which are
  exactly what a user looks for when a file was edited by another program.
- Comparing the description alone: would need a second view for the fields and a third for updates.

## Consequences

- One new production dependency, which the spec names. It brings no package that the editor had not
  already brought.
- The view draws only the lines that are on screen, like the editor. A long file costs nothing
  until it is scrolled.
- Inserted and deleted text are `ins` and `del` elements, which a screen reader announces. The view
  has a name and can be reached with the keyboard.
- The conflict notice of a description (ADR 0017) still shows the two versions side by side as
  plain text. It can use this view later; nothing here depends on it.
- Verified in the built app on macOS under the release content policy, in the light theme: no
  refusal by the policy, changed lines colored by the tokens. The dark theme was checked for
  contrast by the token test, not looked at.
