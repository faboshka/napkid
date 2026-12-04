# napkid documentation

| Document | What it covers |
|---|---|
| [spec.md](spec.md) | The specification: behavior, on-disk format, guarantees, phases. The source of truth. |
| [github-migrator-spec.md](github-migrator-spec.md) | The specification of the GitHub migrator, a separate command-line program. |
| [progress.md](progress.md) | Phase checklist, current state, what is not built yet, open questions. |
| [architecture.md](architecture.md) | How the code is organized and how the processes talk to each other. |
| [workspace-format.md](workspace-format.md) | The on-disk format of a workspace, for people and tools. |
| [development.md](development.md) | Setup, scripts, conventions. |
| [testing.md](testing.md) | Test levels, how to run them, how the tests are written. |
| [ci.md](ci.md) | Workflows, what gates what, runner costs. |
| [dependencies.md](dependencies.md) | Production dependencies: purpose and license. |
| [SECURITY.md](SECURITY.md) | How to report a security problem, and what counts as one. GitHub shows it as the security policy of the repository. |
| [adr/](adr/README.md) | Decision records. |
| [notes/](notes/) | Dated notes: problems met, investigations, spike results. |
| [user/](user/README.md) | User documentation: installing, working with the app, what to do when something is in the way. |
| [releases/](releases/) | The notes of each release, one file for each version. The release workflow publishes them. |

Documents are created when they have content.

Rules for everything in this directory are in [spec section 20](spec.md#20-documentation): ASCII
characters only, mermaid for diagrams, the current state only, one fact in one place.
