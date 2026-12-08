# Security

How to report a security problem in napkid or in `napkid-migrate`, and what counts as one.

## Reporting a problem

Report it privately, not in a public issue: on the page of the repository on GitHub, open the
Security tab, then Advisories, and choose "Report a vulnerability". Such a report is seen by the
maintainer only.

If that button is not there, open an issue that says only that you have a security report, with
no details, and wait for an answer.

A report is most useful with:

- the version of napkid or of `napkid-migrate`, and the operating system;
- the steps, as exactly as you can give them, and what happened;
- a workspace or a file that shows it, with anything private taken out.

napkid is maintained by one person in their own time. There is no promised time for an answer and
no reward for a report. A problem that is confirmed is fixed in a new release, and the notes of
that release say so.

## Versions

A report is about the latest release, or about the `main` branch. Fixes go into the next release;
earlier releases get none.

## What counts

napkid opens folders and files that may come from somebody else: a workspace, an issue file, an
attachment, the text of a GitHub project. All of it is untrusted input. A security problem is
anything by which such input, or a link in it, makes napkid do one of these:

- run code, or start another program;
- read, change, or delete a file outside the workspace it was asked to open;
- open a network connection from the app, which has no network features of any kind;
- open a link without asking, or show another address than the one it opens;
- from `napkid-migrate`: write to GitHub, or store, print, or send a credential.

The rules behind this list are in the specifications:
[section 14](docs/_internal/spec.md#14-security-and-offline-operation) for the app and
[section 28](docs/_internal/github-migrator-spec.md#28-security) for the migrator.

## What does not count

- The builds are not signed with a certificate, so the operating system warns before it starts
  one for the first time. [Installing](docs/user/installation.md#unsigned-builds) says what to
  expect and how to compare a download with its checksum.
- Somebody who can already change files on your computer can change a workspace. Its files are
  plain text on purpose and are not encrypted.
- The app blocks its own requests through the controls its runtime offers. That is not a sandbox
  of the operating system ([spec 14.3](docs/_internal/spec.md#143-network-blocking)).
