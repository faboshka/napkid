# Phase 3 findings (2026-11-20)

What the spike of Phase 3 found and what went wrong on the way. The decisions are in ADRs 0015 to
0017.

## The editor and the content policy

The question left open by ADR 0014 was whether CodeMirror forces the policy to allow inline styles.
It does not. Measured in the built app, with the same editor configuration both times:

| Where the editor is mounted | Console | Editor root `display` | Heading bold | Style sheets |
|---|---|---|---|---|
| In the page | One refusal by `style-src 'self'` | `block` (unstyled) | No | A `style` element in the head, refused |
| In a shadow tree | Nothing | `flex` | Yes | One sheet object on the shadow root |

Typing, undo, selection, and the cursor worked in both. The reason is in the library that CodeMirror
uses for its styles: for a document it writes a `style` element, for a shadow root it uses a
constructed style sheet when the browser has them. The policy governs the first and not the second.

The preview needed nothing: react-markdown builds elements, table alignment arrives as a style
property set through the object model, and raw HTML comes out as text by default.

## What the end-to-end tests found

Each of these passed its component tests, or had none yet, and failed in the real app.

- A click on an item of a card's context menu also counted as a click on the card. The menu was
  rendered inside the card, and React passes events up its own tree, whatever the DOM looks like. The
  click opened the tab and then the panel, which shows the Board again. The menu now stops its events
  at its own elements, and it is rendered at the end of the page, because a card that is being moved
  has a transform, and a fixed-position element inside it is placed relative to the card.
- A file that was broken and then put back exactly as it was stayed read-only in an open view. The
  store skipped events that named the version it already showed, meant for the echo of its own
  changes. The same bytes have the same version. The shortcut now applies only while the view is not
  marked unavailable.
- That shortcut never worked for its purpose anyway: the event caused by a change arrives before the
  answer to the change, so the version it names is always news. Events for an issue are now held
  back while a change of the window's own is on its way, and compared with the answer afterwards.
- `file:` and `javascript:` links lost their address in the preview, so there was nothing to copy.
  react-markdown drops addresses outside a short list by default. The addresses are kept now, and
  the link element has none of its own (ADR 0016).

## What the component tests found

- A title that was refused came straight back as an error after being dismissed with the mouse: the
  click took the focus from the field, and losing the focus saves. A refused text is not sent again
  by leaving the field.
- `open()` of the issue store returned at once when a load for the same issue was already running,
  so a caller could find the issue still empty. Recovering a draft for an issue that was just being
  opened would have failed. Every caller now waits for the same first load.
- CodeMirror in the test DOM took a workaround for another browser and called a function the test
  DOM does not have, but only once the editor had the focus. The test DOM names that browser's
  vendor. The setup names Chromium's.

## Mistakes worth not repeating

- The packaged smoke test failed when it was run at the end of this phase, for a reason from Phase 2:
  it compares the groups of the preload API with a list, and the list still held the one group of
  Phase 0. The test is not part of `pnpm check` or of the blocking CI jobs, and it was not run after
  Phases 1 and 2. The list is up to date now and named in one place (`API_GROUPS`). Packaging and the
  packaged smoke test belong to the checks before a phase is reported.

- An end-to-end test asserted that typed text was "visible in the panel" and then read the file. The
  editor is in the panel too, so the assertion was true before the save had finished. Wait for what
  only the saved state shows: the mode back on Preview.
- A test ended with unsaved text in the app, and the fixture waited forever for the app to close,
  which was asking its question. The fixture now ends an app that does not close on request.
- The fake API fired its change event while the call was still being made, where the real one fires
  it a moment later. Code that prepared for the event after making the call worked in the app and
  failed in the test. The preparation now comes first, which is right in both.

## Still open

- The side panel width, like the window size and position, is not remembered across starts
  (spec 12.13).
- The compare view puts the two versions side by side as plain text. A real difference view comes
  with the history in Phase 4 (P7).
- Images are never shown. Attachments, and with them images from the workspace, are Phase 4.
- A relative link in a description gets the "not opened" message. Phase 4 decides what such a link
  means.
- The renderer bundle grew to about 2.7 MB of JavaScript with the editor and the Markdown renderer.
  It is loaded from disk, and start-up was not measured (Phase 7).
- When the lock of the open workspace is taken over, the workspace closes without asking, and
  unsaved text survives only as far as the emergency drafts hold it.
