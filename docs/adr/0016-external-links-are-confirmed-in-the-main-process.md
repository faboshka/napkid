# 0016. External links are confirmed in the main process

Status: Accepted

Date: 2026-11-20

## Context

A link in a description may be opened only after the address was validated, found to be `https`,
shown in full to the user, and confirmed; then it goes to the system's browser, and the window
itself never navigates (spec 14.6). Markdown is untrusted input (spec 14.4). The spec does not say
which process asks.

## Decision

1. The page reports a click with `app.openExternalLink`. Everything else happens in the main
   process (`main/external-links.ts`): parsing, the check, the question, and the hand-over.
2. The question is a native message box that shows the address as the browser will read it (the
   normalized form, with an international host name in its ASCII form). Its buttons are Open Link,
   Copy Link, and Cancel; Cancel is the default and what Escape gives.
3. Only `https` opens. Any other scheme, text that is not a complete address, and an `https` address
   that carries a user name or a password get a second message, which says that the link was not
   opened and offers Copy Link. Nothing the user answers there opens anything.
4. In the preview a link is an element with the role of a link and no address of its own. A click,
   a middle click, or Enter can only report it. Addresses are kept as written, whatever the scheme,
   so that a link the app will not open can still be read and copied. Links inside a description
   (footnotes) move within the page.
5. Images are never loaded in this phase: the preview shows the alternative text and the address as
   text. Raw HTML is shown as the text it is.

## Alternatives considered

- Asking in the page, with the app's own dialog: one style for all dialogs, but then the question
  is only as trustworthy as the page. With the question in the main process a fault in the page
  cannot open a link the user did not agree to.
- Anchors with their address, and `preventDefault` on click: it works, and navigation is blocked a
  second time in the main process. Without an address there is nothing to follow in the first
  place.
- Dropping addresses that are not `http`, `https`, or `mailto`, as react-markdown does by default:
  the user could then not copy them (spec 14.6 says they can).

## Consequences

- The rules are tested without Electron: the module takes the question, the hand-over, and the
  clipboard as functions.
- The end-to-end tests replace the message box and the hand-over in the main process, since a test
  cannot click a native dialog and must not open a browser.
- The message box is the system's, not the app's: it follows the theme, but its text cannot be
  styled or given a direction.
- Relative links and links to other files of the workspace get the "not opened" message for now.
  Attachments (Phase 4) decide what a relative address means.
