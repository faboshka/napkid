# Phase 2 findings (2026-11-20)

What the three spikes of Phase 2 found and what went wrong on the way. The decisions are in ADRs 0011
to 0014.

## P10: ranks and rebalancing

- Placement is one pure function: the column in board order without the moved issue, and a position.
  It returns the rank for the issue and, only when the column had to be rebalanced, new ranks for the
  others. Creating an issue, choosing a status, and dropping a card all use it.
- A rebalance is needed in three cases: two neighbors share a rank, a neighbor has no rank, or the
  rank in between would be longer than 48 characters. With ranks the app generated itself none of them
  occurs in practice; hand-written files bring the first two.
- A rebalance rewrites files of other issues. Each gets a revision with a `rank_changed` event, and a
  hand-written file among them is completed at that moment, with the times it already stood for.
- The property test applies random sequences of moves to columns that start with duplicate, missing,
  minimal, and maximal ranks, and checks after every move that the issue is exactly where it was put.

## P4: watching

- `fs.watch` on one directory reports a save by rename as two names; the scan that follows does not
  care which. Unrelated files and everything below `.napkid/` are filtered by name before a timer is
  started, so the app's own journal writes cause no work.
- The app's own issue writes do cause a hint. The index entry is written without a file time after a
  commit, so the next reconciliation reads that one file again, finds the hash it knows, and stores
  the time.
- A file time that lies within two seconds of the last look is not taken as proof. The test for this
  writes other content of the same size with the same time and expects it to be found.
- Creating an issue used to trust the ID counter of the session and the root. A file placed in the
  archive or the trash by another program while the workspace was open could then share its ID with a
  new issue. Creation now looks at all names again, as opening does. An end-to-end test found this.

## P1: drag and drop

- The stable dnd-kit packages work under the strict content policy: positions are set through style
  properties, nothing is injected.
- The board keeps its own arrangement during a drag and hands it to the store at the drop, which
  shows it until the reloaded order arrives. Without that, a card visibly jumps back for the length
  of one round trip.
- The library renders a live region with the role `status`. A banner with the same role made the
  component tests find two; the banner is a named region now.

## Dialogs and the content policy

The first plan was the shadcn/ui dialog. Its Radix base injects a style element to lock scrolling,
which the content policy refuses, and each refusal is a console error that the packaged smoke test
counts as a failure. The dialog is the platform's `dialog` element instead (ADR 0014). The same
question returns with the editor in Phase 3, which injects styles as well.

## Mistakes worth not repeating

- An end-to-end test failed once in about ten runs: the arrow key after picking up a card with the
  keyboard had no effect. The library adds its key listener in a timer set at the pick-up, and the
  browser handles input before pending timers, so a key sent right away can arrive first. Waiting for
  a text on the page did not help, because the text appears before the timer runs. The test now waits
  for one timer of the page's own. Thirty runs in a row pass.
- The same test waited for the announcement "Picked up", which the library replaces at once with
  "was moved over" its own place. Assert on what stays.
- The fake API of the component tests first gave new issues a rank that sorted after the existing
  ones, the opposite of the core. A fake that disagrees with the real thing on something visible
  makes tests pass for the wrong reason.

- The secret scan failed the first run of the pull request. A contract test described a recent
  workspace by a key of sixteen hexadecimal digits, and the scanner's rule for generic API keys takes
  a long, varied value behind the word "key" for one. The value is now short and plainly made up. (The
  first version of this very note quoted the old value and was flagged in turn: a note about a finding
  must not repeat it.) Two
  things follow. Test data must not look like a secret: no long random-looking value behind `key`,
  `token`, `secret`, or `password`. And the scan was not run locally before reporting the phase,
  although the same version of the scanner is installed on the development machine: it belongs to
  the checks before a report, both over the history and over the files as they are.
- The scan reads every commit of a branch, not only its latest state. A commit that fixes the line
  does not make the run green while the commit that introduced it is still on the branch: that commit
  has to be replaced.

## Still open

- Auto-scroll during a drag in a long column, and a board with several hundred cards, were not
  measured (Phase 7).
- `config.yaml` is not watched (Phase 6).
- The Problems view has Retry and Choose status. Open in editor and Reveal in file manager are part
  of the complete view of Phase 7.
- The recovery dialog offers Try again and setting the change aside; the complete recovery screen of
  spec 10.5, with the affected paths, is Phase 7.
