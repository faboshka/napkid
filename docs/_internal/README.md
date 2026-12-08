# The papers of the project

What napkid is built from, and the record of building it. These documents were written for the
work itself and are kept as it left them. To use napkid, read [user/](../user/README.md); to work on
the code, start with [dev/](../dev/development.md).

| Document | What it is |
|---|---|
| [spec.md](spec.md) | The specification of napkid. It is the source of truth for what the app does and for the on-disk format, and its invariants (section 3) win over everything else. |
| [github-migrator-spec.md](github-migrator-spec.md) | The specification of the GitHub migrator. |
| [adr/](adr/README.md) | One record for each decision: context, decision, alternatives, consequences. A record is not edited once it is accepted. |
| [notes/](notes/) | Dated notes on problems, investigations, and spike results. A note is not brought up to date. |
| [progress.md](progress.md) | The state of the work, phase by phase, with what was asked, decided, and verified, and when. |

## How these documents differ from the others

- They name the owner of the project, who decided what the records record. No document outside this
  folder does: where a page for users or for developers needs a role, it says "the maintainer"
  ([spec 20.3](spec.md#203-rules)).
- The specifications say what is to be built, and the pages under `dev/` say what exists. Where a
  page there states a rule, it links to the section here that sets it.
- A decision record, a note, and the progress file are records of their time. Each names a file by
  the path it had when the record was written, so an older record may name a path that has moved
  since. Their links are kept working, and the check of the links holds them to it.

## Where the documents were before

Until 2026-12-08 everything in this folder, and the five pages of `dev/`, lay directly under `docs/`
([ADR 0036](adr/0036-documents-sorted-by-reader.md)). A record from before that day names them
there:

| Named in an older record | Now |
|---|---|
| `spec.md`, `github-migrator-spec.md`, `progress.md` | here |
| `adr/`, `notes/` | here |
| `architecture.md`, `development.md`, `testing.md`, `ci.md`, `dependencies.md` | `dev/` |
