# Phase 6 findings (2026-11-21)

What building the configuration found, and what went wrong on the way. The decisions are in ADRs
0023 and 0024. The phase had no spike of its own; it builds on the YAML spike of Phase 1.

## config.yaml is edited by positions, like frontmatter

The spike of Phase 1 had found that printing a document through the YAML library reformats what a
person laid out by hand, and [ADR 0006](../adr/0006-frontmatter-edits-by-source-range.md) settled on
replacing source ranges for frontmatter. `config.yaml` got the same treatment. A quick look at what
the parser reports for the three ways an option list can be written (lines of braces, lines of
keys, everything on one line) showed that it gives the position of every value and of every list
marker, which is all the edits need.

What had to be decided on the way:

- Which lines belong to an option when a list is reordered. The comment lines and blank lines
  directly above an option go with it. The parser attaches them the same way.
- What a new option looks like. Like the first option of its list.
- What happens to a list written on one line. It stays on one line; turning it into lines inside a
  mapping that is itself on one line would not be YAML any more.
- A list that the app emptied is `[]`. When it gets options again it becomes lines again, so that a
  round trip through "no priorities" does not leave the file with one long line.

## What the tests found in the code

- The check after an edit compared the unknown keys of every option of the new configuration, the
  new options included. A new option has none, the old file has no such option, and every change
  that added a status or a priority was refused. Found by the first run of the tests of the edit:
  ten of forty-three failed. Options that are new or gone are left out of the comparison now.
- Nothing else in the core. The session tests passed on their first run apart from mistakes in the
  tests (below), and the crash sweep passed as it was written. That is no proof, so deliberate
  defects were planted afterwards.

## What looking at the built app found

- The category "Completed" was cut off in its control. The control is wider now.
- Two tags that differ only by case stood apart in the list of tags, with other tags between them,
  because the list was sorted by character code. It is sorted without regard to case now, in the
  core, so that every list of tags has the order.
- A board filter for a priority stayed in effect after the priority was deleted in Settings. Its
  checkbox was gone with the priority, so the board hid issues and nothing on screen said why. The
  same could happen with a tag that was renamed. Filters that name something that is no longer
  offered are dropped now.
- The issue view suggested tags but did not point out one that differs from an existing tag only by
  case, which spec 7.6 asks for. It had been missing since Phase 3 and was added here.

## What the tests found in the tests

- A fixture put the alias in front of its anchor. YAML reads top to bottom.
- A helper created the test board in a workspace that already held files under issue names; the IDs
  of the board shifted, as INV-8 says they must, and the test archived an issue that was not there.
- A test expected the configuration to be completed while its default status was the one being made
  a completed status. The rules of spec 7.2 refused it, correctly.
- A test expected no look at `config.yaml` after an in-app change to an issue. Every look at the
  root includes the file, and the app's own write to the root causes a look.
- The first real-directory test expected the recovery folder to be gone. Its two subfolders stay,
  empty; the in-memory test never showed that, because it compares files only.
- An end-to-end test expected the Cancel button of a dialog with a list in it to have the focus. A
  dialog opens with the focus on its first control. The same had been found in Phase 5 for the
  restore dialog.
- Component tests looked for a text field by the role `textbox`; a field with suggestions is a
  `combobox`.
- Playwright found two checkboxes for the tag `release`: its match by name ignores case, and
  `Release` was there too. Not a fault of the app.

## A change right after opening can go unreported

The last full run of the checks failed in one test: the one that changes `config.yaml` in a real
folder and waits for the session to notice. It had passed five times before. Run on its own it
failed about one time in forty. With the watcher's reports written to a file, a failing run showed
why: the change was made one millisecond after the workspace had opened, and the system reported
nothing for it at all. Ten seconds later it reported the app's own refresh of the lock, so the
watcher was alive. A probe of the system's watcher alone, outside napkid, reported every change.

So this is the operating system dropping a change made in the moment a watcher is started, on macOS
at least. The app is built for that: a report is a hint, and the next look finds the change (on
Refresh, when the window gets the focus, with the next report, before the next save). In use it
takes a program that changes the file within milliseconds of the workspace opening.

The test was wrong to depend on it. Its first change after opening is now made again every second
until it is noticed; every later change is made once, so a watcher that stops reporting still
fails. The older test for issue files in the root got the same first step: it never failed, but it
changes a file just as soon after opening, and since this phase a second watcher is started right
behind the first. Both passed forty times in a row afterwards.

## Test first, and where it was not

The two modules without a session around them, the edit of `config.yaml` and the snapshots, were
written test first. The operations of the session were not: the module was written, then its
tests, on the same day and before anything was built on it. The tests then passed almost at once,
which says less than it would have the other way round. The planted defects below are the check on
that.

## Deliberate defects

One hundred and fifteen defects were put into the new code, one at a time, and the tests of that
code were run.

In the core: what a look at `config.yaml` does and when, the history of versions (what is recorded,
when, how many are kept, which are removed, what counts as damaged), the checks before a save (the
version the user saw, the file that is refused, replacements, files napkid cannot manage, unsaved
text), what a bulk change writes (status, priority, completion time, ranks, `updated_at`, the
archive), the order of the steps, what the session knows and says afterwards, tags, the watcher,
progress, and the edit of `config.yaml` itself (the check after an edit, unknown keys, line endings,
the byte-order mark, the style of a new option, a deleted option, an emptied list). In the
contracts and the main process: the version a change names, where a version may come from, the
recent list, the events. In the window: the draft and its version, the answers for deleted options,
one change at a time, progress, the questions before a save and before leaving, the close guard,
what the form allows while it is stale, refused, or busy, what can be deleted, tags, the versions,
the filters of the board, IDs for new options, and the wording.

One hundred and eleven were caught at once. Four were not:

- The history was cut to the limit of the old configuration instead of the new one. The test
  lowered the limit only where both gave the same result. It now lowers it below what is there.
- After a change by another program, issues were not judged again unless their files had changed.
  Every test had issues that the session itself had just written, which are read again anyway. A
  test now opens the workspace long after its files were written.
- Tags were merged whatever the answer to the question was. No test had answered Cancel there.
- A color was "written without quotes": nothing failed, because nothing changed. A color starts
  with `#`, which the rule for plain words already quotes, so the special case for colors did
  nothing. It was removed, and the defect with it.

With the three tests in place all 114 that are left are caught.

Writing the list also showed cases that no test covered, and tests were added before the run: the
order of the steps of a bulk change (issue files before `config.yaml`), the version that is recorded
before a change when the history lacks it, an unknown key that an alias ties to a value that
changes, a form that is typed into again after the configuration changed under it, and the issues
in view being asked for again when only the configuration changed.

## Mistakes worth not repeating

- A check that walks "everything that is there now" has to say what it does with what is new. The
  refused additions above came from a comparison that was right for options that stay and never
  asked about the others.
- A list of answers kept beside a form goes stale when the form changes. The answers for deleted
  statuses are pruned on every change of the form, and the store has a test for it.
- Edit scripts that match on text fail after the formatter has run. One of them had changed its
  first file before it stopped at the second. Nothing was lost, and the rest was applied by hand;
  a script that changes several files should check all of them before it writes any.

## Still open

- The whole archive is read to count what carries which status, priority, and tag: when Settings
  opens, and before every bulk change. Nothing was measured with a large archive (Phase 7).
- A bulk change holds every rewritten file in memory and prepares each one with a flush of its own.
  With several hundred issues on a slow disk it takes a while; the progress is shown, and nothing was
  measured (Phase 7).
- The counts in Settings are from the moment the view opened or the configuration last changed. An
  issue that comes to carry a status meanwhile makes the save fail with the reason, and the counts
  are read again then.
- A change by another program is noticed through the platform watcher. Where the watcher misses it,
  the next Refresh, the next time the window gets the focus, or the next save finds it.
- The look of Settings was checked in both themes on macOS. Nothing was looked at on Windows or
  Linux.
