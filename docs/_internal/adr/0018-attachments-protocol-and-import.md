# 0018. Attachments: served by the app's protocol, imported by the main process (P8)

Status: Accepted. Its point that an SVG is not shown is superseded by [0025](0025-svg-attachments-are-shown-as-images.md)

Date: 2026-11-20

## Context

Spec 8.6 and 14.4 want attachments to live beside the issue, to be shown in the preview when they
are images, and to reach the page through a restricted internal protocol. The page must never hold
an absolute path, must not be able to read anything but an attachment of the open workspace, and
the content policy must stay strict. Spike P8 was to show that this works: path confinement,
content types, and the policy.

Three things had to be decided: what the address of an attachment is, how a file gets from the
user's disk into the workspace, and how that write relates to the journal that protects issue
files.

## Decision

1. Attachments are served under the app's own scheme with a host of their own:
   `napkid://attachments/<workspace ID>/<issue ID>/<file name>`. No second scheme is registered.
   The handler of the scheme sends such an address to `main/attachment-protocol.ts` and everything
   else to the handler of the app's own files.
2. The address is parsed, not resolved. It must have exactly those three parts, no query, and no
   credentials. A name with a separator, a colon, a NUL, or of `.` or `..` is refused before
   anything is looked up. Nothing in the address is ever joined to a path by the protocol.
3. The workspace decides what exists. The session answers only for a name that is in the listing of
   the attachment folder of that issue, where folders and links are left out, and only for a type
   that is shown inline: PNG, JPEG, GIF, WebP. An SVG is not among them, because it can carry
   script. The controller answers only for the workspace that is open.
4. Every other request gets "not found", whatever the reason, so the answer tells nothing about
   what is on disk. A good answer carries the content type of the extension, sniffing switched off,
   a policy of its own that allows nothing, and no caching.
5. The content policy of the page gains one source for images, `napkid://attachments`, and the
   request filter of the session lets that host through. Nothing else in either changes.
6. The page makes the address when it draws the preview, from the workspace ID, the issue ID, and
   the name in a relative reference. The address is never written to a file: Markdown holds
   `attachments/000042/name.png`.
7. A file to attach is read in the main process. The file dialog is shown there. For a dropped or
   pasted file the preload script asks Electron for its path and sends the path on; data without a
   path, such as a screenshot in the clipboard, is sent as bytes. A file above 100 MB is copied
   only after a yes in a message of the system.
8. The bytes are written with one exclusive, durable write (ADR 0007) under a name that is chosen
   against everything in the folder, without regard to case. The filesystem interface of the core
   gets no `copyFile`: its paths are inside the workspace and the source is not.
9. Adding and deleting an attachment do not go through the journal. They change no issue file and
   create no revision: an attachment has no history (spec 8.6). The reference is unsaved text in
   the editor until the user saves it.
10. The attachment folder is not watched. It is listed when an issue is read, and for issues whose
    text has references when the workspace is scanned. A scan that finds a referenced file gone or
    back tells the window, so an open view follows a Refresh.

## Alternatives considered

- A scheme of its own for attachments: a second privileged scheme to register and to keep out of
  every other rule, for no gain over a second host.
- Serving attachments from the app's own host, below a path: the page could then fetch them with
  `connect-src 'self'`, and a file would share an origin with the app's scripts.
- `data:` addresses built in the main process: no protocol at all, but every image would cross IPC
  as text and the policy would have to allow `data:` images, which any Markdown could then use.
- Handing the page a `file:` address: against spec 14.4.
- Resolving the address to a path and checking that it stays inside the folder: correct when done
  right, but the listing already says which names exist, and a name is easier to judge than a path.
- A `copyFile` in the filesystem interface with an absolute source: one method that takes a path
  outside the workspace, in the one place that is there to rule such paths out (INV-10).
- A journaled import together with a change of the issue file: the reference would be saved without
  the user having saved, against spec 8.6, and an import cannot be undone by a journal anyway once
  the user has seen the file.

## Consequences

- The policy stays without `data:`, without `blob:`, and without any remote source. A remote image
  in Markdown is still only its text (scenario J).
- An image is read from disk again each time it is shown. For the sizes a screenshot has, that is
  not noticeable; nothing was measured for very large images.
- An import that is interrupted leaves the file there whole or not at all. What it can leave is a
  file that no text refers to yet: the list marks it "Not referenced".
- A whole file is in memory while it is copied. For files of several hundred megabytes that is a
  cost; the question before 100 MB is the guard.
- A file that another program adds or removes shows after the issue is read again or the workspace
  is refreshed, not at once.
- A symbolic link in place of an attachment folder makes the issue one without attachments, and an
  import says what is in the way. The link is listed under Workspace Problems; the issue stays on
  the board.
- Verified in the built app on macOS, under the release content policy: an attached image is shown,
  and requests for another issue, another workspace, a file that is not an image, a missing file, a
  name that climbs, and an address with a query are all answered with "not found".
