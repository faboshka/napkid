# napkid documentation

The documents are sorted by who reads them.

## For using napkid

| Document | What it covers |
|---|---|
| [user/](user/README.md) | Installing, working with the app, and what to do when something is in the way. |
| [releases/](releases/) | The notes of each release, one file for each version. The release workflow puts them into the draft of the release. |
| [workspace-format.md](workspace-format.md) | The on-disk format of a workspace, for people and tools that read or write one. |
| [SECURITY.md](../SECURITY.md) | How to report a security problem, and what counts as one. It lies in the root of the repository, where GitHub shows it as the security policy. |

## For working on the code

| Document | What it covers |
|---|---|
| [dev/architecture.md](dev/architecture.md) | How the code is organized and how the processes talk to each other. |
| [dev/development.md](dev/development.md) | Setup, scripts, conventions. |
| [dev/testing.md](dev/testing.md) | Test levels, how to run them, how the tests are written. |
| [dev/ci.md](dev/ci.md) | Workflows, what gates what, runner costs. |
| [dev/dependencies.md](dev/dependencies.md) | Production dependencies: purpose and license. |

## The papers of the project

[_internal/](_internal/README.md) holds what napkid is built from and the record of building it:
the two specifications, the decision records, the dated notes, and the state of the work. Nobody
needs them to use napkid, and the pages above link into them where a rule or a reason is wanted.

| Document | What it covers |
|---|---|
| [_internal/spec.md](_internal/spec.md) | The specification: behavior, on-disk format, guarantees, phases. The source of truth. |
| [_internal/github-migrator-spec.md](_internal/github-migrator-spec.md) | The specification of the GitHub migrator, a separate command-line program. |
| [_internal/adr/](_internal/adr/README.md) | Decision records. |
| [_internal/notes/](_internal/notes/) | Dated notes: problems met, investigations, spike results. |
| [_internal/progress.md](_internal/progress.md) | Phase checklist, current state, what is not built yet, open questions. |

Documents are created when they have content.

Rules for everything in this directory are in
[spec section 20](_internal/spec.md#20-documentation): ASCII characters only, mermaid for diagrams,
the current state only, one fact in one place, and links that lead somewhere.
