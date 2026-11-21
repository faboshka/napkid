# 0023. Configuration changes: edited in place, one transaction, a history of versions

Status: Accepted

Date: 2026-11-21

## Context

Phase 6 lets the app change `config.yaml` (spec section 7): the settings, the changes to issue files
that some of them bring with them ("bulk changes", spec 7.7), the history of the configuration (spec
7.8), and what another program does to the file (spec 7.10). The spec says what has to hold. This
record says how it is built. What the spec left open for the owner is in
[ADR 0024](0024-configuration-open-points.md).

## Decision

### The file is edited in place

1. `config.yaml` is changed the way an issue file is ([ADR 0006](0006-frontmatter-edits-by-source-range.md)):
   the YAML parser says where each value is in the text, and exactly that span is replaced. Nothing
   is printed through the parser. Comments, keys napkid does not know, quoting, spacing, the order of
   keys, the line endings, and a byte-order mark stay as they are (INV-2, review question Q15).
2. A scalar is replaced where it stands, so a comment behind it stays. A key without a value gets
   its value behind the colon.
3. A list of options (statuses, priorities) keeps the source text of every option that stays. In a
   list written as lines, an option is its lines together with the comment lines and blank lines
   directly above it: they move with it when the order changes, and they go with it when it is
   deleted. A new option is written the way the first option of its list is written: on one line in
   braces, or as lines of its own. A list written on one line stays on one line. An emptied list is
   written as `[]`, and gets its options as lines again when the file is written line by line.
4. The app renders scalars itself: names plain when they are plain ASCII words that are no YAML
   keyword, double-quoted otherwise; colors always double-quoted; `"off"` in quotes, because YAML 1.1
   readers take the bare word for false.
5. The result is read again before anything is written (W3 of spec 6.6, for the configuration). It
   must say exactly the configuration that was asked for, and every key napkid does not know must
   still be there with its value. Otherwise the change is refused with a message that says to change
   the file by hand, and nothing is written. This catches what the construction misses, such as an
   alias whose anchor is the value that changes.

### One change is one transaction

6. Saving a configuration is conditional on the version the user saw: the hash of the bytes of
   `config.yaml`. Another version by now is answered with the new error code `CONFIG_CONFLICT`
   (INV-1). `ISSUE_CONFLICT` is about one issue and keeps its one meaning (spec 13.4).
7. The journal of a change holds, in this order: the active issue files that the change rewrites,
   each followed by its revision; the archived ones, the same way; `config.yaml`; the snapshot of
   the new configuration; the removal of the snapshots beyond the limit. The issue files come first
   on purpose. Should a change ever be given up half-way (spec 10.5), a status that no issue carries
   any more is harmless, and issues that carry a status the configuration no longer has would be
   Problems.
8. A rewritten issue gets a revision with source `migration`. Its events are `field_changed` for
   `status`, `priority`, or `tags`; a status that only changes its category changes nothing but the
   completion time, and that is recorded as `field_changed` with the field `completed_at`.
9. A change that rewrites issue files reports how far it is: one step for every file that is
   prepared and one for every step of the journal that is applied. The session passes on at most one
   report for every hundredth of the way.
10. While a committed change waits for a busy file, the configuration in effect is the old one. It
    is replaced when the change is finished, by reading the file.

### The history of the configuration

11. A snapshot is the bytes of `config.yaml`, `NNNNNN.yaml`, with `NNNNNN.json` beside it:
    `meta_version` (1), `revision`, `timestamp`, `source` (`application` or `external`), and
    `content_hash`. It mirrors the metadata of an issue revision (spec 9.2) without the events.
12. Numbers only go up, also after old snapshots were removed. Snapshots beyond
    `max_revisions` are removed in the transaction that adds a new one, the oldest first, with the
    limit that the new configuration sets. Only files that are snapshots by their name are counted
    or removed.
13. A new workspace gets its first snapshot when it is created, with source `application`.
14. The file as it is, is added to the history with source `external` and the modification time of
    the file whenever the newest snapshot is not the file: when a workspace opens, when a change by
    another program is adopted, and, should that have failed, before the next change of the app.
    This is how a change made while the app was closed gets into the history, and how a workspace
    from before this phase gets its first snapshot.
15. Restoring a version writes the bytes of the snapshot as `config.yaml` and adds a snapshot of its
    own. It goes through the same code as a save, so a status whose category differs brings the
    rewrite of its issues with it.

### Changes by other programs

16. `.napkid/` is watched like the root, with the platform watcher, as a hint
    ([ADR 0013](0013-watching-and-reconciliation.md)); only `config.yaml` makes the app look. Every
    look at the root also looks at `config.yaml`: on Refresh, when the window regains focus, and
    before every change to the configuration. The file is hashed at every look and judged only when
    its hash is another one than the one last seen, so the app's own writes are nothing new
    (spec 11.4).
17. A valid file is adopted: it is the configuration in effect, every active issue is read and
    judged again, and the listeners are told. An invalid file, a file written by a newer napkid, and
    a missing file are not adopted: the last valid configuration stays in effect, the Problems list
    an entry with the code `config-invalid` for `.napkid/config.yaml`, and changing or restoring the
    configuration is refused with `CONFIG_INVALID` until the file is put right. Everything else
    works as before, tags included.

## Alternatives considered

- Printing `config.yaml` through the YAML library: it keeps comments and unknown keys and reformats
  the rest, as the spike of Phase 1 found. A file a person laid out by hand would come back different
  in places the change never touched.
- Rewriting the known sections in the standard layout: simple, and it loses every comment in them
  without saying so.
- `config.yaml` first, then the issue files: equally recoverable, and worse when a change is given
  up half-way.
- A separate transaction for the issues and for the configuration: a crash between the two leaves
  issues with a status that does not exist, which is what spec 7.7 rules out.
- Recording a change by another program only before the next change of the app, as for issue files
  (spec 9.3): two changes in a row would leave one snapshot, and the list of versions would lack the
  configuration that is in effect.
- No snapshot when a workspace is created: its first snapshot would be the one "found" at the first
  opening and would say it was written by another program.
- Reusing `ISSUE_CONFLICT` for a stale save: a code is never given a second meaning (spec 13.4).

## Consequences

- A change in Settings to a hand-formatted `config.yaml` changes the values it is about and nothing
  else. A layout the app has no edit for is refused, never reformatted.
- A comment on an option that is deleted is lost with it, as in an issue file (spec 6.3).
- Opening a workspace can write: one snapshot, when the file is not the newest one in the history.
  It is not needed for the workspace to open; a failure is logged and tried again later.
- A link in place of `.napkid/config-history` makes every change to the configuration fail with
  `INVALID_PATH`, with nothing written through it (INV-10).
- The whole archive is read whenever the Settings view opens and before every bulk change, to count
  what carries which status, priority, and tag.
- `FileSystem.watchRoot` became `watchDirectory`, which takes the directory to watch.
