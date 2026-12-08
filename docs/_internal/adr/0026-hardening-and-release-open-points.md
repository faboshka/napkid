# 0026. Hardening and release: what the spec left open

Status: Accepted

Date: 2026-11-24

## Context

Phase 7 completes the Problems and recovery screens, makes reconciliation robust, and prepares the
release (spec sections 10.5, 11, 12.13, 16, 18, 19.3). Building it raised cases the spec does not
decide. None of them changes the format of a workspace. This record is what was built, and the spec
says the same. The owner decided four things when the phase was planned
([progress.md](../progress.md)); the points below are the ones taken while building. The owner
confirmed them on 2026-12-03.

## Decision

Problems and recovery:

1. A file has one entry in the Problems view, with everything that is wrong with it. Open in editor
   and Reveal in file manager are done by the main process, which takes only a path that the list of
   Problems holds at that moment and looks at what is there then. The page learns no path of the
   machine (spec 14.4).
2. Open in editor is not offered for a symbolic link and is refused for anything that is not a
   regular file: another program would follow a link to wherever it leads (INV-10). When the system
   has no program for the file, the entry says so and points to Reveal.
3. The recovery screen says what was being done, which path stopped it and why, every path of the
   change, and where its content is kept. An operation that is set aside goes to
   `.napkid/recovery/set-aside/<operation ID>/`, and the app says so again once the workspace has
   opened.

Reconciliation:

4. A watcher that ended by itself is followed by one look. It is started again by the next look
   that the user causes, the focus or Refresh, and not by the look its own end caused, so that a
   folder which cannot be watched is not looked at without end.
5. A workspace folder that is gone is not an empty workspace. The look that finds it gone closes
   the workspace with `WORKSPACE_NOT_FOUND`, a third reason for a workspace to stop, and its own
   message. Nothing is written where the folder was, and the entry stays in the recent list. A lock that is missing because the
   folder is missing was taken by nobody and is reported the same way, not as a lost lock. A folder
   that is there and cannot be looked at closes nothing.
6. When a workspace stops, the window shows the reason and nothing else: failures of calls that
   were on their way would only repeat it.

App shell:

7. The log is `logs/napkid.log` in the user-data directory, written entry by entry as things
   happen. At one megabyte it is put aside as `napkid.1.log`, in place of the one before, so there
   are two files at most. An entry is cut after 16,000 characters. A log that cannot be written
   stops nothing.
8. The log folder and the releases page are items of the Help menu and are handled by the main
   process. The page of the app has no call for either, and the address of the releases page is in
   the main process only. It goes through the question that every link gets (spec 14.6).
9. The window opens where it was closed, as large, and maximized if it was, as far as that fits
   the screens of the moment. The width of the side panel is a preference. A value of the
   preferences file that makes no sense is dropped by itself, and the others stay.

Tests and release:

10. The request log (spec 18.6) is checked for every end-to-end test: a test that passed fails when
    its app sent a request to anywhere but itself. The record is taken behind the app's own filter,
    because a request that the filter stopped never left.
11. The packaged smoke test does a piece of real work
    ([ADR 0002](0002-packaging-and-bundling.md) has the self-check mode). The page of the build
    makes a workspace, creates an issue, and closes the workspace; the build quits by itself; the
    script then reads the folder. The folder is named with `--smoke-workspace=<folder>`, which is
    read only together with `--smoke-test`. It replaces the folder dialog for that run and gives
    the build nothing it could not do for its user anyway.
12. The fuses are read out of the built binary and compared with what a release must have, and the
    build is started with the three things they switch off, set in earnest.
13. Scenario L is shown by equal bytes. Every system makes the same workspace with a fixed clock
    and fixed IDs, finds it to be the files and hashes that a list in the fixtures holds, and opens
    and uses a copy of it as another machine. What one system makes is then what another opens.
14. The third-party notices are generated before every packaging from the inventory of the
    installed production dependencies, and are not committed. A package under a license that spec
    section 17 does not accept without a note stops the packaging until it has one.
15. A release is a tag of the form `v1.2.3` that equals the version of the app. The workflow
    refuses a tag that does not, and one whose version has no notes in `docs/releases/`. It builds
    on three systems, runs the packaged smoke test on each, checks that every file of spec 16.2 is
    there and nothing else, and makes a draft with the artifacts, the notices, and a file of
    checksums. A person publishes it.
16. Everything of a release but the draft is the `package` workflow, and `ci` runs it for every
    pull request and every push to `main`, as a job that `required` needs: a pull request whose
    packaging fails is not merged. The owner decided this on 2026-11-24, so that a release does not
    fail on the day it is needed, knowing that it costs three builds for every push, and with the
    word that it is taken back if that proves too costly.
17. The icon is drawn from one SVG source. macOS gets the picture with the margin its icons leave;
    Windows and Linux get the whole square. The rendered pictures are committed, so that a build
    needs no tool to draw them.

19. A build for a pull request is signed like any other. The packaging tool skips all signing for
    pull requests, the ad hoc signature included, and a macOS build whose fuses were set and which
    was not signed afterwards is ended as it starts on Apple silicon. The workflow asks for signing
    (`CSC_FOR_PULL_REQUEST`), which is safe while there is no certificate to protect, and the
    packaged smoke test verifies the signature of every macOS build. Found by the owner on
    2026-11-24 with the first build that was downloaded.

The lock:

18. An app takes back, without asking, a lock that it left behind itself
    ([ADR 0009](0009-workspace-lock.md) has the lock and its table; this adds a row). It remembers
    the instance IDs of the locks it has let go of, for as long as it runs, and a lock that names
    this host, this process, and one of those IDs is its own. The case is a folder that went away
    while it was open and came back, or was opened at its new place: its lock could not be removed,
    names a running process, and is a moment old, so the app was refused by its own lock for a
    minute and asked about a takeover after that. The owner decided on 2026-11-24 to have it built.
    An ID is remembered only once its instance has let go, so a lock that is still in use is never
    taken for one's own.

## Alternatives considered

- Opening a Problem by a path that the page sends: the page would have to know paths, and a
  compromised page could name any file.
- Starting a watcher again whenever one ends: on a folder that cannot be watched, each start ends
  at once, and the app would look at the workspace in a loop.
- For the lock of a folder that came back: waiting out the minute, or always asking. Both were how
  it was, and the message named another window that did not exist. Removing the lock when the
  folder goes: there is no folder to remove it from at that moment.
- Treating a missing folder as a workspace without issues: every issue would leave the board
  without a word, and the next change would create files in a folder that is not the workspace.
- One end-to-end test for the request log, as before: it shows that nothing leaves during that
  test, and nothing about the features the other tests use.
- Driving the packaged build with Playwright for the smoke test: the release fuses forbid the
  inspector, and a variant without them is not the build that ships (ADR 0002).
- Scenario L by handing folders from one CI job to another: tried, and left out. It needs jobs that
  pass files to each other in every direction, and it shows nothing that equal bytes do not.
- Committing the notices: the file would be out of date after every dependency change that forgot
  it.
- Publishing from the workflow: a release would be public before anyone installed it by hand.
- Packaging only for pull requests that change what a release is made of, by a list of paths: it
  was built first. It costs less, and the list is a guess that can miss a change which breaks the
  packaged app. The owner preferred to run it every time.
- A second required check on GitHub for a workflow of its own: the branch rule names one check,
  and what blocks a merge is decided by a commit and not by a setting ([ci.md](../../dev/ci.md#the-required-check)).
  So the packaging is called from `ci`.
- The icon in Git LFS: the files are well under a megabyte and change rarely, and LFS would add a
  step to every clone and to the workflows that package. The owner settled on plain Git.

## Consequences

- The event that tells the window of a stopped workspace (spec 13.3) carries a third code. A
  workspace on a removable drive closes when the drive goes; unsaved text is in the drafts on that
  drive, as far as it had been written.
- The memory of locks is in the main process and is gone when the app quits. That is enough: a lock
  of a process that no longer runs was stale before, and is taken over as before.
- The core keeps no state of its own (spec 4.4). The memory is an object that the caller makes once
  and hands to every opening; the lock adds its ID to it when it is let go of.
- The self-check mode is production code and has grown. It has to keep working, and what the page
  does in it must stay what a user can do.
- A change to what the app writes changes the list of scenario L. It is written anew on purpose
  ([testing.md](../../dev/testing.md#the-portable-workspace-scenario-l)) and reviewed with the change.
- A new license among the dependencies stops `pnpm package` until someone has read it.
- Releasing takes a version in `apps/desktop/package.json`, notes, and a tag
  ([ci.md](../../dev/ci.md#release)).
- After the drawing of the icon changes, `pnpm icons` is run and the pictures are committed.
