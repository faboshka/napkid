# 0014. Dialogs and list controls use the platform's own elements

Status: Accepted. The question it left open for the editor is settled by [ADR 0015](0015-editor-in-a-shadow-tree.md): the policy stays.

Date: 2026-11-20

## Context

The spec names shadcn/ui for components, whose dialogs, selects, and popovers are built on Radix.
It also asks for a content policy without inline styles (spec 14.2, ADR 0004) and for dialogs that
trap and restore focus (spec 12.12).

Radix dialogs lock scrolling by injecting a style element into the page. The content policy refuses
that element. The dialog still works, but every opening logs a policy violation, and the packaged
smoke test treats console errors as failures. The Radix select does the same for its scroll area.

## Decision

1. Dialogs are the platform's `dialog` element, opened with `showModal()`: the browser keeps the
   focus inside, closes on Escape, makes the rest of the page inert, and gives the focus back.
   `components/ui/dialog.tsx` wraps it.
2. Choices from a short list (status, priority, sort) use the platform's `select`, styled with the
   theme tokens. It follows the window's color scheme by itself.
3. The filter panel is a disclosure: a button with `aria-expanded` and a panel below the toolbar.
4. Buttons, inputs, and the toggle group stay shadcn/ui components.

## Alternatives considered

- Allowing inline styles in the content policy: the editor of Phase 3 may force that decision, since
  it injects a style element too. It should be taken then, with that evidence, and not for a dialog.
- Passing a nonce to the libraries: the ones in question do not all accept one.

## Consequences

- No component in the app injects a style sheet so far, and the content policy is unchanged.
- The test DOM does not implement `showModal()`; the test setup supplies the open state, and the focus
  behavior is exercised by the end-to-end tests in the real browser.
- If Phase 3 relaxes the policy for the editor, this decision can be revisited: the wrapper keeps the
  rest of the code independent of what is underneath.
