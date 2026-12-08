# Phase 4 findings (2026-11-20)

What the two spikes of Phase 4 found and what went wrong on the way. The decisions are in ADRs 0018
to 0020.

## P8: the attachment protocol

Measured in the built app on macOS, with the release content policy
(`img-src 'self' napkid://attachments`). The image is a PNG of one pixel that was attached through
the file dialog. The requests were made from the main process, where no policy stands in the way.

| Request | Answer |
|---|---|
| The attached image of issue 1 | 200, `image/png`, `nosniff`, a policy of its own that allows nothing |
| An attached HTML file, an attached SVG | 404 |
| A name that is not in the folder | 404 |
| The same name under issue 2 | 404 |
| A name that climbs out of the folder, written with `%2F` and with `%2e%2e` | 404 |
| The same address under another workspace ID | 404 |
| The address of the image with a query | 404 |

In the page the image had its natural width of one pixel, and the console stayed empty. No request
went anywhere but to the app's own scheme.

Two things about files were not known before they were tried:

- A file object that the page hands to a function of the preload script arrives there as a file,
  and `webUtils.getPathForFile` gives its path. So the page can pass on what was dropped without
  ever seeing where it came from.
- A file that a script makes in the page has no path. It arrives as bytes, which is the case of a
  screenshot in the clipboard.

## P7: the difference view

`@codemirror/merge` in its unified form, in a shadow tree, under the same policy: nothing refused,
changed lines in the colors of the theme tokens, long unchanged stretches folded with a line that
says how many. Deleted and inserted text are `del` and `ins` elements. Like the editor, the view
draws only the lines that are on screen.

The package's own colors are fixed values for a light and a dark background. They are replaced by
four tokens, which the contrast test of the themes covers.

## What the tests found in the app

- Every change to an update was refused by the app's own check after an edit (W3). The check
  compares what the file says after the edit with what was meant, as text, and the two listed the
  attributes of an update in different orders. Both now go through one function that fixes the
  order. Found by the first core test of an update.
- Unsaved text for an update that another program took out of the file had no place on screen. The
  draft was kept, the issue counted as unsaved, and the question at closing named it, but nothing
  showed the text. It is now shown where the update was, to read and copy, until it is discarded.
  Found while the store tests were being planned, not by a test.
- After a Refresh, an open issue view did not notice that a file its text refers to had come or
  gone. The issue file was the same, so its version was the same, and the view reads an issue again
  only for a new version. The board showed the Warning and the view did not. A scan that finds such
  a change now sends the event that an import sends. Found while an end-to-end test was written.
- A symbolic link in place of an attachment folder made its issue unreadable, and would have
  stopped the scan of a workspace in which such an issue refers to a file. The listing of the
  folder failed, rightly, and everything that needed the listing failed with it. A link or a file
  in that place now means "no attachments" for the app; adding a file still says what is in the
  way, and a scan lists the link as a Problem, as spec 5.2 asks for every link at a managed path.
  Found by a test on a real directory.
- Adding a file whose name a link in the folder already had was refused. The name was chosen
  against the files in the folder, a link is not one of them, and the check before the write then
  found something in the way. Names are now chosen against everything in the folder. Found by the
  same test.
- The buttons of the Versions list had a name that ran its parts together ("Revision 6Nov 6").
  They have a name with words between the parts now. Found by a component test that looked for a
  button by its name.
- The editor of an update said "Write the description in Markdown" while it was empty.

## What the end-to-end tests found in the tests

None of these was a defect of the app.

- A paste made by a test did not reach the issue view from inside the editor. An event that a
  script creates stays inside a shadow tree unless it is marked as composed; a real paste is.
- The text of an update was not in the difference view. It was below the window, and the view
  draws the lines on screen.
- A file was read right after a click, before the save behind the click was done.
- `getByLabel("Title")` matched a revision in the Versions list whose summary has the word in it.
- A test that ended with unsaved text took ten seconds longer: the app asks before it closes, and
  the fixture waits that long before it ends the process.

## Deliberate defects

Forty-one defects were put into the new code, one at a time, and the tests of that code were run:
in the core the conflict rules of updates and of a restore, the tombstone, the hash check of a
snapshot, the name rules and the confinement of attachments, the Warning, and the event after a
scan; in the contracts the list of inline types, what counts as a reference, and the version a
restore must carry; in the main process the parsing of an attachment address, the workspace check,
the file manager, the question before a large file, and the image sources of the content policy;
in the renderer the questions before something is given up, the read-only cases, the conflict of
an update draft, the shadow tree of the difference view, and where a reference is put. All
forty-one were caught.

One check has no test that could fail: between choosing a name for an attached file and writing
it, the app looks once more whether something is there. Only a second program that creates the same
name in that moment would be stopped by it, and a test cannot be that program reliably.

## Mistakes worth not repeating

- The lists of what the preload API exposes exist in three places: the preload script, the
  end-to-end smoke test, and the packaged smoke test. In Phases 1 and 2 the third was forgotten.
  This time all three were changed with the API, and the packaged build was run before the report.
- Work stopped once in the middle of the interface. What made it possible to go on was that the
  progress file said, per milestone, what was written and what was tested. Keep it that exact
  before any long step.
- The interface was tried in the built app before it had tests, with a script that was thrown away
  afterwards. That found nothing the later tests did not find, and its checks had to be written a
  second time. Writing the end-to-end test first would have done both.

## Still open

- The attachment folder is not watched. A file that another program adds or removes shows when the
  issue is read again or the workspace is refreshed.
- A file is in memory as a whole while it is attached, and there is no progress display. Above
  100 MB the app asks first.
- When several files are attached at once and one cannot be read, the ones before it are attached
  and the rest are not. The list shows what arrived; no reference is put into the text.
- The moment between the last look at the target name and the write is not closed (see above).
- The dark theme of the difference view was checked for contrast, not looked at.
- The drag of the operating system and its clipboard are not driven by any test. Both are on the
  list of things to try by hand.
- Nothing of this phase has run on Windows or Linux yet.
