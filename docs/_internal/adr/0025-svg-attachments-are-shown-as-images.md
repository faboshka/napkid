# 0025. SVG attachments are shown as images

Status: Accepted

Date: 2026-11-24

## Context

[ADR 0018](0018-attachments-protocol-and-import.md) left SVG out of the attachments that the preview
shows: an SVG file can carry script, links, and references to other files, and the simplest way to
be safe from all of it was to treat the file as a link ([spec 8.6](../spec.md#86-attachments)).
Diagrams are often SVG, so the owner asked to have them shown, on one condition: that it is certain
that no script runs when one is shown.

## Decision

An SVG attachment is shown in the preview like a PNG: as an image element whose address is the
attachment protocol's. Nothing else about attachments changes.

It is safe because of where the picture is used, not because of what is in the file:

1. An SVG that is used as an image is drawn in a mode in which the runtime runs no script, follows
   no link, loads no other file, and reacts to no input. That is how the web platform defines an
   image, for the same reason: a picture must not be able to do anything.
2. The page can use the file in no other way. Its content policy allows no frame, no object, and no
   connection, so the file cannot become a document inside the page or data the page reads. The
   window does not navigate to it, and no new window opens for it.
3. If the file ever were opened by itself, the answer of the attachment protocol comes with a policy
   that allows it nothing and puts it in a sandbox, and with content sniffing off. This was built
   for every attachment in ADR 0018.

Each of the three is enough on its own. The preview makes an image element for an SVG and never
copies anything of the file into the page.

One end-to-end test holds all of this in place against the runtime that ships
(`e2e/attachments.spec.ts`). It shows a drawing that carries script in every place a drawing can
carry it, with references to other addresses, a link, and a page inside it, and then checks: the
picture is drawn; nothing ran; no request left; the page cannot have the file as a frame, an object,
or data; the answer carries the policy; navigation to it is refused. As a control it opens a drawing
with script as a page of its own, in a session that stops nothing, and sees the script run there.
A new version of the runtime that changed any of this would fail the test.

## Alternatives considered

- Keeping SVG a link. Safe without any argument, and the owner's diagrams stay out of sight.
- Removing script from the file before it is shown, or drawing it to a bitmap in the main process.
  Both need a parser for SVG that is at least as careful as the runtime's, which is a dependency to
  choose and to keep up to date, to protect against something the image element already rules out.
- Putting the SVG into the page as markup, so that it could take the colors of the theme. That is
  the one way in which what the file carries would have an effect.

## Consequences

- The safety of an SVG attachment rests on the image element. Nothing may ever show one in another
  way: not as markup, not in a frame or an object, not by reading the file into the page.
- A drawing can be heavy to draw, as a very large photograph can. Nothing limits that.
- What a drawing refers to outside itself, a font file or another picture, is not loaded, so such a
  drawing looks incomplete. Fonts of the system are used.
- A file is an SVG by the end of its name. `drawing.svg.html` is a page and stays a link.
- The upgrade of the runtime keeps needing the end-to-end tests to pass, this one among them.
