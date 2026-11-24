# Phase 7 findings (2026-11-24)

What hardening the app and preparing the release found, and what went wrong on the way. The
decisions are in ADRs [0025](../adr/0025-svg-attachments-are-shown-as-images.md) and
[0026](../adr/0026-hardening-and-release-open-points.md). Everything here was run on an Apple
silicon Mac; nothing was run on Windows or Linux.

## Performance, measured for the first time

`pnpm perf` on an Apple M1 Max with 10 cores and 32 GB, against the workspaces of
[spec section 15](../spec.md#15-performance):

| Measure | Measured | Target |
|---|---|---|
| Open a workspace of 200 active issues, to the board on screen | 135 ms, 121 ms the second time | 500 ms |
| Open the reference workspace (2,000 active, 10,000 archived), to the board | 935 ms, 894 ms the second time | 2,000 ms |
| Field edit, to the answer that it is on disk (median of 20) | 95 ms | 150 ms |
| Field edit, the slowest of 20 | 153 ms | 150 ms |
| Card move to the top of another column (median of 20) | 90 ms | 150 ms |
| Card move, the slowest of 20 | 128 ms | 150 ms |
| Typing in the description, a key from press to paint (median of 990 key events) | 24 ms | none |
| Typing, the slowest key | 72 ms; 3 of 990 took more than 50 ms | none |
| Quick find over 2,000 cards, with the typing of 10 characters | 523 ms | none |
| Reading the list of the 10,000 archived issues (the call alone) | 3,387 ms | none |
| Counting what carries which status and priority, over board and archive (the call alone) | 3,330 ms | none |
| Listing the tags, over board and archive (the call alone) | 3,290 ms | none |
| Archive tab with 10,000 issues, to the list on screen | 4,377 ms | none |
| Settings, to the counts of what is in use | 7,308 ms | none |

What the numbers say:

- The four targets hold on this machine, with room. The slowest single field edit was at the
  target or just over it in each of three runs (153 to 164 ms); the median is well inside. A save
  is a flush to disk, and a flush on macOS is slow now and then.
- The board needs no virtualization and no index cache for 2,000 cards (spec 15 asks for neither
  unless the measurements call for one).
- One pass over the archive costs about 3.3 seconds for 10,000 files: every file is read and
  parsed. The Archive tab pays it once. Settings pays it twice, once for the counts and once for
  the tags, because the two calls each read the archive. Nothing is wrong, and nothing was changed:
  both are outside the targets, and the fix (one pass for both, or an index of the archive) is a
  design decision. It is among the open questions for the owner.
- A typical developer laptop is slower than this machine. The `perf` workflow gives a second
  machine once it has run.

## SVG: the spike

The owner's condition for showing SVG attachments was that no script runs. A drawing was made that
carries script in every place an SVG can carry it: script elements, one of them from another
address, event handlers, a link with a script address, an animation that sets a handler, a foreign
object with a page, a picture, and a frame in it, a style that imports a file, and references to a
picture and a drawing elsewhere. Shown through an image element, nothing ran, nothing was loaded,
and nothing led anywhere. As a control, the same file opened as a page of its own, in a
window without the app's policy: there the script did run. So the test can tell the two apart, and
the safety comes from how the file is used. The reasoning is in ADR 0025; the test is in
`e2e/attachments.spec.ts`.

Two things the test taught:

- Whether a style inside the drawing took effect cannot be read from the page: the image is opaque
  to it. The test compares screenshots. Two pictures of the same drawing differed at the edges by
  half a pixel of position, so it compares the middle of each.
- The test tries on purpose things that the page refuses, and each refusal is an error of the page.
  The check for errors the page should not have comes before those attempts.

## Scenario L: the hand-over that was not built

The first design gave every CI job a workspace made on another system: each job makes one, uploads
it, and a second round of jobs downloads the other two and opens them. It was tried locally with
folders passed by hand. It works, and it needs a second round of jobs and files passed in every
direction, for one statement: a workspace does not depend on the system that made it. Equal bytes
say the same with one test. The workspace is made with a fixed clock and fixed IDs, and the list of
its files and hashes is in the fixtures. What came up on the way:

- A file name beyond ASCII is in the workspace on purpose. The source of a test stays ASCII, so the
  name is built from character numbers, and the list writes it as an escape.
- The list is JSON in one fixed form, and the test checks the form too. Otherwise a tool that
  rewrote the file would change it without anything having changed.

## Notices: a license that was code

The first run of the notices script printed JavaScript where a license text belonged. One package
ships a file named `license-checker.js`, and the rule for "the license file of a package" matched
every name that starts with the word. The rule now takes the word alone or with a kind of text
file, and never a file of code. One package ships no license file at all; its entry names the
license and says so.

## The icon

Three candidates were rendered side by side at the sizes a system shows an icon: the owner's two
drawings and a plain generated one. The owner chose the sleeping figure, as drawn.

- The script that renders the pictures runs in the Electron runtime, which can draw an SVG without
  another tool. Its second window failed at first: the runtime quit when the first one closed. The
  script now keeps the runtime alive until it is done.
- The drawing and its pictures are in `apps/desktop/build`, which the packaging tool reads. The
  formatter and the linter leave that folder alone: they objected to the drawing as if it were
  source code ([spec 19.1](../spec.md#191-formatting-and-linting)).
- At 16 pixels the figure is hard to make out. A variant for small sizes was shown to the owner and
  is not in the build.

## What the deliberate defects found

Defects are planted one at a time, and the tests are expected to fail for each.

| Milestone | Planted | Caught | What the rest showed |
|---|---|---|---|
| 7.1 Problems | 12 | 12 | - |
| 7.2 Recovery screen | 17 | 17 | - |
| 7.3 Reconciliation | 18 | 16 | Two guards had no test: a watcher started for a workspace that had just stopped, and a folder that cannot be looked at taken for one that is gone. Each got a test. Half of one guard could not be reached at all and was removed. |
| 7.4 App shell | 37 | 37 | Six of them only by the end-to-end tests: they were in the wiring that no unit test loads. |

Two defects of 7.3 were not planted at first: the formatter had rewrapped the lines they named, and
the script that plants them found no match. It stops on that, so nothing passed by mistake.

## The release gate, tried with a fuse left on

As a control, a build was packaged with one fuse switched on that a release must have off, the one
for Node.js options from the environment, and the packaged smoke test was run against it. It
failed, and named the fuse. Two things were seen:

- It was the reading of the fuses that caught it. The run also starts the build with a
  `NODE_OPTIONS` that would load a script, and that script did not run even with the fuse on: a
  packaged runtime refuses most such options by itself. Starting the build with what it must
  ignore is therefore a second look, and reading the binary is the check.
- The same control was not made for the other four fuses. Their reading is covered by the tests of
  `scripts/fuses.ts`, which had seven deliberate defects planted, all caught.

The release scripts and the two additions of the phase to the core had 22 defects planted in all
(the fuse reader, the judge of the smoke result, the notices, SVG as an image, and a change to what
the app writes, which the list of scenario L has to notice). All were caught.

## What the tests taught

- A fixture that closes an app cannot ask a closed app for its process. The fixture keeps the
  process from the moment of launch.
- The check that nothing left the machine has to sit behind the app's own filter. A record taken in
  front of it also lists what the filter stopped, and every test that tries a forbidden request on
  purpose would fail.
- A test that writes an issue file by hand, to see that the app notices, has to write a complete
  one. A file without a rank carries a Warning of its own, which is not what such a test is about
  and made the first version of one fail.
- A folder that cannot be read is a failed look and not a missing folder. The first test of it
  expected silence; a configuration that cannot be read is rightly reported as a Problem.
- The preferences file holds more than the theme now. A test that compared the whole file with
  what it expected of the theme broke; it picks the two values it is about.

## Moving an open folder, and Windows

The first tests of a folder that goes away renamed the folder of an open workspace. That works on
macOS and Linux. On Windows a folder cannot be renamed while a program holds a handle on something
inside it, and the app watches `.napkid`, so the rename itself was expected to fail there, and with
it both tests. This is a conclusion from how Windows is known to behave and from how the watcher
is made; it was not observed, because nothing here runs on Windows.

A first attempt to deal with it let the two tests skip themselves where the rename is refused. That
would have been a check relaxed without asking, and it was not made. The tests now make the folder
vanish in a way that needs no rename: the workspace is opened through a link in the path above it,
and the link is removed. They run on every system and skip nowhere. Whether a junction can be
removed on Windows while the workspace behind it is open is again not confirmed. If the `test` or
`e2e` job fails on Windows in one of these two tests, this is where to look.

For the user this is good news on Windows, if it holds: the system itself keeps an open workspace
from being moved. The case that is left there is a drive that goes away.

## Found and put to the owner

- A folder that is moved while it is open keeps the lock of the app that had it open. The same
  running app was refused for about a minute when it opened the folder at its new place, and asked
  to confirm a takeover after that. The owner had it fixed: the app remembers the locks it let go
  of and takes such a one back ([spec 10.8](../spec.md#108-workspace-lock), ADR 0026). Thirteen
  deliberate defects were put into the rule, all caught; one more was written in a form that
  changed nothing and was replaced.
- The same holds for a copy of a folder that was made while the folder was open, once the original
  is closed. While the original is still open, the copy is refused as before: the app opens a
  workspace before it closes the one it has, and a lock that is in use is never its own.
- Settings reads the archive twice (above). Left as it is for V1, on the owner's word, and listed
  for a later version.

## Not verified

- Windows and Linux, in every respect: the installers and packages, the packaged smoke test, the
  fuses of those builds, the icon in the taskbar and the dock, the log folder, the window that
  opens where it was closed on a second screen.
- The `package`, `perf`, and `release` workflows have never run. `release` cannot be tried without
  a tag.
- The steps of the user documentation for unsigned builds are the ones the systems are known for.
  No build has been downloaded and installed yet, because none has been published.
