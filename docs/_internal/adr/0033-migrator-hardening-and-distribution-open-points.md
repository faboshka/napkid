# 0033. Hardening and distribution of the migrator: what its specification left open

Status: Accepted

Date: 2026-12-02

## Context

M5 of the migrator makes it a program that can be handed out
([migrator spec, sections 30 and 32](../github-migrator-spec.md#30-distribution)): one file, a
release, documentation, and a run that holds up outside the conditions of a test. How it is
released was the owner's question and is answered. The rest the specification left to this phase.
This record is what was built, and the specification says the same. Point 1 is the owner's
decision of 2026-12-02; the owner confirmed the other points on 2026-12-03.

## Decision

The release:

1. Decided by the owner on 2026-12-02: the migrator is released with the app. Its file is one
   more file of the napkid release, under the version and the tag of the app. A release goes from
   nine files to ten, and the release workflow still has one job that may write.
2. The file is `napkid-migrate-<version>.js`. The manifest of the migrator and its `--version`
   carry the version of the app; a test holds the manifests together, and the script that makes
   the file refuses to when they differ.
3. The file is the same program for every system. Each system builds it and tries its own copy,
   and a release holds the copy that was built on Linux. That the three copies are the same bytes
   is expected, because line endings are fixed and nothing of a path goes into the file, and it
   is not checked.
4. The file carries its notices: at its end, as comment lines, the license of napkid and an entry
   for each package that is built into it, which are `yaml` and `zod`. It is handed out by itself,
   so the notices of the app beside it in a release are not enough. The entries come from the
   inventory of the migrator's own production dependencies, by the code that writes the notices
   of the app.
5. The file begins with the line that lets a system start it, and the manifest has the `bin`
   entry of the specification. The package is not published to a registry.
6. `pnpm package` makes the file after it has packaged the app; `pnpm package:migrator` makes it
   alone.

The run (spec 5.1, 8.5, 22.4, 28.4):

7. The program looks at the Node.js it runs under before anything else of it is loaded. Under a
   line older than 24 it says what it needs and what is there, and ends with code 1. A newer line
   is not refused, although the repository itself pins 24: a user's Node.js is not ours to pin.
8. A pause before a request is sent again is said when it lasts ten seconds or more, which are
   the pauses that GitHub asks for. A pause ends as soon as the run is ended, and nothing is
   asked of GitHub after it. Before, Ctrl+C during a pause of four minutes waited four minutes.
9. Output that nobody reads any more does not end a migration. A program that the output was
   piped into can end first; the failure to write is taken, the lines are lost, and the work
   goes on to its end or to its own failure.
10. A terminal that is closed ends the run as Ctrl+C does. Whether what was written is removed
    in time is the system's to allow: Windows gives a program a few seconds.
11. What the GitHub CLI says of a failure goes into messages and reports. Anything in it that has
    the form of a token of GitHub is taken out first. The CLI prints none; the rule holds
    whatever it does.
12. A failure that is a defect of the program is not dressed up as one it knows: Node.js prints
    it with where it happened, and the program ends with code 1. What was written is removed as
    for any failure.

The smoke test of the file (spec 29, 31.9):

13. It copies the file out of the repository and starts it there: version, help, arguments and an
    address it cannot use, an output folder that exists, Node.js itself and a path with nothing
    at it in the place of `gh`, and a Node.js that is too old, which is played by the one that
    runs the test.
14. It does not run a whole migration. That needs a program that answers as `gh` does, and on
    Windows only an `.exe` can be started without a shell; a program that prints the version line
    of `gh` exists on no runner. The whole run is covered on every system by the tests, which
    drive the same code from the command line down to real folders.

The tests of section 31:

15. The list was gone through. Two cases were added: an output path as each system writes it
    (a separator at its end, a step back, either slash on Windows, relative to where the program
    was started), and one label in two repositories, which is one tag.

Not built:

16. Standalone executables (spec 30.4), continuing a run that was ended (22.6), and a check that
    the copies of the file from the three systems are the same bytes. On standalone executables
    the owner said on 2026-12-03: looked at again once the repository is on Node.js 26. Until
    then the way Node.js itself offers needs a second tool and another form of the built file.

## Consequences

- napkid 1.0.0 holds the migrator. A fix of the migrator alone needs a release of napkid.
- A user of the migrator needs Node.js 24 or newer and the GitHub CLI; the documentation says so,
  and the program says the first itself.
- Whoever takes only the one file from a release still has its license and its notices.
- The released copy of the file is tried on Linux; the copies that Windows and macOS build from
  the same source are tried there.
