# 0015. The Markdown editor lives in a shadow tree

Status: Accepted

Date: 2026-11-20

## Context

The description editor is CodeMirror 6 (spec 4.1, 12.6). The content policy of the app allows no
inline styles: `style-src 'self'` (spec 14.2, ADR 0004). ADR 0014 left one question open: whether
the editor, which adds its own style sheet at run time, forces that policy to be relaxed.

A spike in the built app measured it. Mounted in the page, CodeMirror adds a `style` element to the
document head. The policy refuses it: one error in the console, and the editor is unstyled (its
root is `display: block` where its own sheet says `flex`, headings are not bold). Mounted in a
shadow tree, CodeMirror puts the same rules into a style sheet object that it attaches to the
shadow root (`adoptedStyleSheets`). That is done through the object model, not by parsing a style
element or attribute, so the policy has nothing to refuse: no error, and the editor is styled.
Typing, undo and redo, selection, and the cursor behaved the same in both.

## Decision

1. `MarkdownEditor` attaches an open shadow root to its host element and creates the editor in it.
2. The content policy stays as it is. Nothing in the app needs `'unsafe-inline'` or a nonce.
3. The editor's theme is written with the theme tokens. Custom properties are inherited into a
   shadow tree, so the editor follows the theme like the rest of the window (spec 12.11).
4. The Markdown preview is plain elements made by react-markdown and needs no shadow tree. Its
   styles are part of the app's own style sheet.

## Alternatives considered

- `style-src 'self' 'unsafe-inline'`: the simplest change and the largest loss. Any injected markup
  could then restyle the window, for example to cover a confirmation.
- A nonce in the policy, passed to CodeMirror: narrower, but it needs a new value for every page
  load, a way to hand it to the page, and it stays a relaxation that every later library could ask
  to share.
- Another editor: the spec names CodeMirror, and nothing was wrong with it.

## Consequences

- The policy is unchanged, and an end-to-end test keeps it that way: it edits and saves a
  description and fails on any error the page reports.
- Queries by role do not look into a shadow tree in the component tests. The tests reach the editor
  through `test/editor.ts`, which finds it from its host element. Playwright looks into open shadow
  trees, so the end-to-end tests address the editor by its role and name.
- In the test DOM, which has no `adoptedStyleSheets`, CodeMirror falls back to a `style` element
  inside the shadow root. That path is not the one the app takes.
- CodeMirror has a workaround for one browser's selection handling in shadow trees. It keys on the
  browser vendor; the app runs on Chromium only and never takes it. The test setup names the vendor
  accordingly.
- Style sheets of the page do not reach into the shadow tree. Everything the editor shows is styled
  by its own theme.
