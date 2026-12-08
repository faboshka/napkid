# Workspace format

The on-disk format of a napkid workspace, for people and tools that read or write one. The rules
come from [the specification](_internal/spec.md), sections 5 to 10; this page is the reference to
look things up in. Where the two disagree, the specification is right and this page has a bug.

A workspace is a directory. Everything in it is plain text except attachments. Nothing in it names
the place it is stored in, and only the lock of a workspace that is open names the computer
([Lock](#lock)), so the directory can be copied as it is.

## Layout

```text
workspace/
  000001.md                    active issue
  attachments/000001/          its attachments
  .napkid/
    config.yaml                configuration
    state.json                 workspace ID and the next issue ID
    lock                       exists while the workspace is open in napkid
    .gitignore                 "lock" and "recovery/"
    history/000001/            revisions of issue 1
      000001.md                  snapshot
      000001.json                metadata
    config-history/            versions of the configuration
      000001.yaml                snapshot
      000001.json                metadata
    archive/                   archived issues
      000042.md
      attachments/000042/        its attachments
    trash/                     trashed issues, in the same form
    import/                    reports of a program that wrote the workspace; napkid reads nothing here
    recovery/
      transactions/            journals and staged content of interrupted operations
      staging/                 single files on their way into place
      set-aside/               content of operations the user gave up on
      drafts/                  unsaved editor text, kept against a crash
```

Directories exist only once something is in them. `recovery/` and `lock` describe one computer's
session, not the workspace; `.gitignore` keeps them out of version control.

## What counts as an issue file

A file directly in the workspace root is an issue candidate when its name is digits followed by
`.md`. Everything else in the root is ignored: other files, other directories, dotfiles.

| Name | Meaning |
|---|---|
| `000042.md`, `1234567.md` | Canonical: the ID padded with zeros to at least six digits. |
| `42.md`, `0000042.md`, `000042.MD` | A Problem (`name-not-canonical`). Never renamed by napkid. |
| `0.md`, a number above 9007199254740991 | A Problem (`id-invalid`). |
| a symbolic link with a candidate name | A Problem (`symlink`). Never followed. |
| a directory with a candidate name | Ignored, but its number counts as used. |

## Issue files

UTF-8 text. A byte-order mark is accepted and kept. A file that is not valid UTF-8 is a Problem.
Lines end with LF or CRLF; a file keeps the style it has, line by line.

```markdown
---
id: 42
title: "Implement export functionality"
status: in-progress
rank: "a0V"
priority: high
due_date: "2026-12-01"
tags:
  - backend
  - export
created_at: "2026-11-12T09:00:00Z"
updated_at: "2026-11-12T11:30:00Z"
---

## Description

<!-- napkid:description:start -->

Implement Markdown workspace export.

<!-- napkid:description:end -->

## Updates

<!-- napkid:updates:start -->

<!-- napkid:update:start id="3f2b6c1e-8a57-4c1d-9b1e-0d6f5a2c7e41" at="2026-11-12T10:00:00Z" -->

### 2026-11-12 10:00 UTC

Initial implementation started.

<!-- napkid:update:end -->

<!-- napkid:updates:end -->
```

### Frontmatter

The file starts with a `---` line; the next `---` line ends the frontmatter. Between them is YAML 1.2:
a mapping, one key per line. Trailing spaces after `---` are accepted.

| Key | Value | If it is missing | If it is not valid |
|---|---|---|---|
| `id` | Whole number of 1 or more, in plain decimal digits; equals the file name | Problem `id-invalid` | Problem `id-invalid`; a number that differs from the name is `id-mismatch` |
| `title` | Text | Problem `title-invalid` | Empty or not text: Problem. Longer than 200 characters or more than one line: Warning `title-invalid` |
| `status` | The ID of a status in `config.yaml` | Problem `status-invalid` | Not text: Problem `status-invalid`. Not in the configuration: Problem `status-unknown` |
| `rank` | 1 to 48 characters out of `0-9A-Za-z` | Warning `rank-missing`; the issue sorts first | Warning `rank-invalid`; the issue sorts first |
| `priority` | The ID of a priority in `config.yaml` | No priority | Warning `priority-invalid`, or `priority-unknown` when it is text that the configuration does not have |
| `due_date` | `YYYY-MM-DD`, a real calendar date | No due date | Warning `due-date-invalid` |
| `tags` | List of texts, each 1 to 50 characters, no comma, no line break | No tags | Warning `tags-invalid` |
| `created_at`, `updated_at` | UTC time, `YYYY-MM-DDTHH:MM:SSZ` | The file's modification time is used | Warning `timestamp-invalid` |
| `completed_at`, `archived_at`, `unarchived_at`, `trashed_at`, `restored_at` | UTC time | Not set | Warning `timestamp-invalid` |

Reading rules:

- A key without a value and an explicit `null` both mean "missing".
- An unquoted value that YAML would type as a number or boolean (`title: 404`, a tag `true`) is read
  as the text that was written. `id` is the exception: it must be plain digits, not quoted.
- A time may carry a fraction of a second, which is ignored. Other forms, including time zone
  offsets, are not valid.
- Tags are trimmed and repeats are dropped, keeping the first.
- Any other key is kept as it is and never shown. So are comments.
- Duplicate keys, tab indentation, a second YAML document, an alias without an anchor, and a mapping
  written in braces on one line are Problems (`frontmatter-invalid`).

What napkid writes:

- New files have the keys in the order of the example. A key added to an existing file goes behind
  the nearest key that precedes it in that order.
- Titles, ranks, dates, and times are double-quoted. Status, priority, and tags are plain when they
  are ASCII words that YAML cannot misread, double-quoted otherwise.
- A field without a value is left out, not written as `null`.
- A change replaces only the source text of the value it changes. A comment after the value on the
  same line stays. A comment inside a replaced value, or on a removed entry or list item, goes with
  it. In a block-style list, items that stay keep their lines.

### Body and markers

A marker is a whole line starting in the first column, outside any fenced code block. Spaces and tabs
inside the comment and after it may vary; nothing else may.

```text
<!-- napkid:description:start -->
<!-- napkid:description:end -->
<!-- napkid:updates:start -->
<!-- napkid:updates:end -->
<!-- napkid:update:start id="ID" at="TIME" [edited_at="TIME"] [deleted_at="TIME"] [other="..."] -->
<!-- napkid:update:end -->
```

- A body has exactly one description region, then exactly one updates region. Update blocks sit
  directly in the updates region and do not nest. Anything else is a Problem (`markers-invalid`).
- A body with no marker at all is valid: the whole body is the description. The first change napkid
  makes to such a file wraps the body in the standard structure and writes the missing `rank`,
  `created_at`, and `updated_at`.
- An update needs an `id` (any text that is not empty and has no double quote in it, unique in the
  file) and an `at`. Unknown attributes are kept. Attributes on other markers are not allowed.
- A line that resembles a marker but is not one (a misspelled name, leading spaces, text after it) is
  ordinary text. If that leaves the structure incomplete, the file is a Problem, and the message names
  the lines that look like markers.
- Headings are presentation. The `## Description` and `## Updates` headings and the
  `### 2026-11-12 10:00 UTC` line at the top of an update are written by napkid and never interpreted;
  the update heading is recognized by its pattern and is not part of the update text.
- Text outside the regions and between update blocks is kept and never shown.
- The content of a region is the text between its markers without the blank lines next to the markers.

Fenced code blocks are tracked line by line: a fence opens with three or more backticks or tildes,
indented at most three spaces, and closes with a run of the same character at least as long with
nothing after it. A backtick fence does not open on a line that has another backtick later on. A
marker inside a fence is text. A fence that never closes swallows every marker after it.

Text saved into a description or an update must have balanced fences and no marker line outside a
fence.

### Updates

Update blocks are in the order they were written, oldest first; napkid adds a new one at the end of
the updates region.

| Change | What napkid writes |
|---|---|
| A new update | A block with a new random UUID as `id` and the current time as `at`. |
| An edit | The new text, `edited_at`, and ` (edited)` at the end of the heading line. `id` and `at` stay. |
| A deletion | `deleted_at`, the text `*This update was deleted.*`, and ` (deleted)` on the heading line. `id`, `at`, and an `edited_at` stay. The text that was there is in the history and nowhere else. |
| A restore | The text of the newest revision in which the update was not deleted. `deleted_at` goes. |

Attributes that napkid does not know stay on the marker, in their place and with their value. An
update with `deleted_at` is shown as deleted whatever its text says.

## Attachments

The attachments of an issue are the files directly in `attachments/<id>/`, with the ID padded like
the name of the issue file. Folders and symbolic links in there are not attachments. A symbolic
link in place of the folder, or of `attachments/` itself, is not followed and is listed as a Problem
(`symlink`). The files are stored as they are: napkid never changes
one, never replaces one, and keeps no history of them.

The text of an issue refers to an attachment relative to the issue file, with forward slashes:

```markdown
![Screenshot](attachments/000042/screenshot.png)
[Meeting notes (1).pdf](attachments/000042/Meeting%20notes%20%281%29.pdf)
```

- A reference is a link or an image whose destination is `attachments/<id>/<file name>` for the ID of
  the issue itself, written inline or as a reference definition, in the description or in an update
  that is not deleted. A leading `./`, a fragment, and a query are allowed. Code blocks do not count.
- In the destination, spaces, parentheses, angle brackets, quotes, backticks, square brackets, the
  backslash, `%`, `#`, and `?` are percent-encoded. napkid reads a destination with or without that.
- The file name has to match exactly, in case too. A reference to a file that is not there is a
  Warning (`attachment-missing`), not an error.
- napkid shows PNG, JPEG, GIF, WebP, and SVG files inline (`.png`, `.jpg`, `.jpeg`, `.gif`,
  `.webp`, `.svg`). Every other file is a link.

File names that napkid gives to files it adds: the name the file had, in Unicode NFC, with
`< > : " / \ | ? *` and control characters replaced by `_`, without dots and spaces at its end, with
`_` in front of a name that Windows reserves (`NUL`, `CON`, `COM1`, and the like), and cut to 100
characters and 240 bytes with the extension kept. A name that is taken, in any case, gets `-2`,
`-3`, and so on before the extension. Pasted image data is named `pasted-YYYYMMDD-HHMMSS.png` after
the time in UTC, with the extension of its type. A file that another program puts into the folder can
have any name the file system allows.

## config.yaml

See [spec 7.1](_internal/spec.md#71-configyaml) for the full example and
[7.2](_internal/spec.md#72-validation) for the rules. `schema_version` is 1. A workspace with a
higher number is not opened by this version, and nothing in it is changed.

napkid changes the file in place. What it does not change stays byte for byte: comments, keys it
does not know, the order of keys, quoting, spacing, line endings, a byte-order mark.

- A value is replaced where it stands; a comment behind it stays.
- An option of `statuses.options` or `priorities.options` keeps its text wherever it ends up in the
  list. In a list written as lines, the comment lines and blank lines directly above an option
  belong to it: they move with it, and they are removed with it.
- A new option is written like the first one of its list: on one line in braces, or on lines of
  its own. A list on one line stays on one line. An emptied list is written as `[]`.
- The name of the workspace is always written in double quotes. The name of an option is written
  plain when it is plain ASCII words and no YAML keyword, in double quotes otherwise. Colors are
  always quoted. The field mode `off` is written as `"off"`.
- A file napkid cannot change without changing something else in it, such as a value that an
  alias elsewhere refers to, is left alone, and the change is refused.

Another program may change the file at any time. A valid file is taken over. One that is not
valid is left as it is and not used: the configuration stays what it was, and napkid changes
nothing in it until the file is valid again.

## Configuration history

Every version of `config.yaml` that napkid wrote or found is kept in `.napkid/config-history/` as
`<number>.yaml`, a copy of the file, and `<number>.json`:

```json
{
  "meta_version": 1,
  "revision": 3,
  "timestamp": "2026-11-12T12:00:00Z",
  "source": "application",
  "content_hash": "sha256:9f2c..."
}
```

| Field | Meaning |
|---|---|
| `meta_version` | Version of this metadata format: 1. |
| `revision` | The number in the file name, which pads it to six digits. Numbers only go up. |
| `timestamp` | When the version was written. For source `external`: the modification time of the file. |
| `source` | `application` for a change made in napkid, `external` for the file as napkid found it. |
| `content_hash` | `sha256:` and the SHA-256 of the snapshot bytes in lowercase hex. |

The newest `configuration_history.max_revisions` versions are kept; older ones are removed when a
new one is added. This is the one place besides drafts where napkid deletes on its own. Files in
the folder that are not snapshots by their name are not napkid's and are left alone. A snapshot
that no longer has its `content_hash`, or whose metadata cannot be read, is shown as damaged and
is never restored.

## state.json

```json
{
  "format": 1,
  "workspace_id": "4c1f0c9e-5a0b-4d39-9c53-2f0d8b7e61aa",
  "next_id": 154
}
```

`next_id` only grows. On opening, napkid uses the larger of `next_id` and one more than the highest ID
it sees in any file name in the root, the archive, or the trash, or in any directory name in the
history. A missing or unreadable file is rebuilt that way, with a new `workspace_id` if the old one is
lost.

## Archive and trash

An archived issue is its issue file in `.napkid/archive/`, a trashed one in `.napkid/trash/`. The
file is the same file, under the same name, with one more time in its frontmatter. Its attachment
folder goes with it and keeps its place relative to the file: `.napkid/archive/attachments/<id>/`
beside `.napkid/archive/<id>.md`. A reference in the text therefore stays valid wherever the issue
is, and an archived issue can be read in any Markdown tool. The history does not move: it is in
`.napkid/history/<id>/` for every issue, wherever the issue is.

| Move | Files | Frontmatter |
|---|---|---|
| Archive | root to `archive/` | `archived_at` is set |
| Unarchive | `archive/` to root | `archived_at` is removed, `unarchived_at` is set |
| Move to trash | root or `archive/` to `trash/` | `trashed_at` is set; `archived_at` stays if it was there |
| Restore | `trash/` to root | `trashed_at` and `archived_at` are removed, `restored_at` is set |

- Every move also sets `updated_at` and adds a revision with the event `archived`, `unarchived`,
  `trashed`, or `restored_from_trash`. An issue that napkid archived on its own has the source
  `automatic` in that revision. Status and `rank` are not changed by a move away from the board.
- An issue that comes back keeps its `rank` when no issue in its column has it, and goes to the top
  of the column otherwise. A status or a priority that the configuration no longer has is replaced
  by what the user chooses then, and the revision records that as a `field_changed` event.
- An ID is in one place only. A file in the root whose ID is also in the archive or in the trash is
  a Problem (`duplicate-id`), and napkid moves no issue to a place where its file name or its
  attachment folder already exists.
- Deleting a trashed issue for good removes `.napkid/trash/<id>.md`, its attachment folder there,
  `.napkid/history/<id>/`, and its drafts. Its ID is not given to another issue: `next_id` in
  `state.json` only grows.
- napkid uses and moves only files under their canonical names. A file in these folders whose
  name is a number in another form, or that it cannot read as the issue its name stands for, is
  listed with the reason and is not repaired. A symbolic link there is never followed, moved, or
  removed. Other programs are not meant to change these folders; what is found in them is judged
  when it is used.

## History

Every change napkid commits to an issue adds a revision: `.napkid/history/<id>/<revision>.md`, a full
copy of the issue file, and `<revision>.json`:

```json
{
  "meta_version": 1,
  "revision": 3,
  "timestamp": "2026-11-12T12:00:00Z",
  "source": "application",
  "events": [
    { "type": "field_changed", "field": "priority", "from": "medium", "to": "high" }
  ],
  "content_hash": "sha256:9f2c..."
}
```

| Field | Meaning |
|---|---|
| `meta_version` | Version of this metadata format: 1. |
| `revision` | Counts from 1 per issue. File names pad it to six digits. |
| `timestamp` | When the change was committed. For source `external`: the modification time of the file. |
| `source` | `application`, `external`, `automatic`, or `migration`. A `migration` is a change in Settings that rewrote the issue with others: a deleted status or priority, a status that changed its category, a renamed or merged tag. |
| `events` | What changed. Written so far: `issue_created`, `external_change`, `description_changed`, `field_changed` with `field` (`title`, `status`, `priority`, `due_date`, `tags`, or `completed_at`), `from`, `to`, `rank_changed` with `from` and `to`, `update_added`, `update_edited`, `update_deleted`, `update_restored`, each with `update_id`, `revision_restored` with `revision`, the number of the revision that was restored, and `archived`, `unarchived`, `trashed`, and `restored_from_trash`, which carry nothing else. An event of a type napkid does not know is shown by its name. |
| `content_hash` | `sha256:` and the SHA-256 of the snapshot bytes in lowercase hex. |

Revisions are never changed. A snapshot that no longer has its `content_hash`, and a revision whose
metadata is missing or cannot be read, are shown as damaged and are never restored. Restoring a
revision adds a new one and leaves the others as they are. The newest snapshot is byte-identical to
the issue file after every change napkid makes. When a file was edited by another program, napkid
records the file as it found it as a revision with source `external` before writing its own change;
for a file without history that first revision carries `issue_created`.

Hashes elsewhere use the same form. The hash of a description or an update is taken over its text
with LF line endings.

## A workspace that another program wrote

A program can write a whole workspace, as the GitHub migrator does
([its specification](_internal/github-migrator-spec.md)). Such a workspace is an ordinary one. What
tells it apart is in places that napkid keeps and never reads:

- A key of the frontmatter that napkid does not know. The migrator writes `github`, which says
  where the issue comes from:

  ```yaml
  github:
    repository: "owner/repository"
    issue_number: 153
    issue_node_id: "I_example"
    project_item_id: "PVTI_example"
    url: "https://github.com/owner/repository/issues/153"
    author: "octocat"
  ```

  A draft issue has `project_item_id`, `draft_issue_id`, and `author`. `author` is left out when
  GitHub no longer knows one. A `title` is there when the title on GitHub could not be a title in
  napkid and was shortened: it holds the whole one.

- An attribute on the marker of an update that napkid does not know. The migrator writes `author`,
  the login of who wrote the comment, and says the same in the first line of the text, where it can
  be read:

  ```markdown
  <!-- napkid:update:start id="IC_example" at="2026-06-05T14:30:00Z" author="octocat" -->

  ### 2026-06-05 14:30 UTC

  **@octocat** on GitHub:

  Implemented the initial functionality.

  <!-- napkid:update:end -->
  ```

  The `id` of such an update is the ID the comment has on GitHub, not a UUID.

- `.napkid/import/`, with `migration-report.md` and `migration-report.json`: what was migrated,
  what was changed so that napkid accepts it, and what is missing. napkid reads nothing in this
  directory and never takes a file there for an issue. It can be deleted.

Each issue of such a workspace has one revision, which records the file as the program wrote it,
with the source `external` and the event `issue_created`: the same that napkid records for a file
it finds without history. The times of the issue are in `created_at` and `updated_at`, not in its
history. The migrator writes as `completed_at` the time of the change of status on GitHub that
brought the issue into its status, where GitHub has that change, and the time of the migration
otherwise; its report says which for every issue, and lists the changes it read. None of them is a
revision.

## Lock

`.napkid/lock` is JSON: `format`, `instance_id`, `host`, `pid`, `app_version`, `acquired_at`,
`refreshed_at`. It exists while napkid has the workspace open and is rewritten every ten seconds. It is
safe to delete when no napkid instance has the workspace open. Other programs do not take it. A
folder that is moved, copied, or unplugged while it is open keeps the file; napkid deals with it
the next time the folder is opened.

## Recovery

The content of `.napkid/recovery/` belongs to napkid and its format is not part of this contract.
Three things are worth knowing:

- `transactions/` is empty unless an operation was interrupted. napkid finishes or discards what it
  finds there the next time it opens the workspace.
- `set-aside/<id>/` holds an operation the user gave up on: `journal.json` lists what it was going to
  do, and `staged/` holds the file contents it was going to write. Nothing reads this directory again;
  it can be inspected and deleted by hand.
- `drafts/` holds unsaved text, one file per issue and text: `000042-description.json` for the
  description, `000042-update-<update id>.json` for an update, and `000042-update-new.json` for an
  update that was being written. An update ID goes into the name as it is when it starts with a
  letter or a digit, has only letters, digits, `.`, `_`, and `-` in it, is at most 100 characters
  long, and is not `new`. Any other ID is replaced in the name by `h-` and the first 32 hex digits of
  its SHA-256. Each file is JSON with `format` (1), `issue_id`, `type`
  (`description` or `update`), for an update `update_id` (the ID, or `null` for the one that was
  being written), `base_hash` (the hash of the text the draft started from; for a new update, that of
  an empty text), `saved_at`, and `text`. A draft is not part of the issue: it
  is in no revision, and the issue file changes only when the user saves. napkid removes the file
  when the text is saved or discarded, and offers it again after a crash. A file in this directory
  that napkid cannot read is left alone. Deleting a draft by hand loses that unsaved text and
  nothing else.
