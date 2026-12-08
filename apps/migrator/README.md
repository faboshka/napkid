# napkid-migrate

A command-line program that turns one GitHub Project into one new napkid workspace. It reads the
project through the GitHub CLI that the user installed and signed in, and has the napkid core
write the workspace. It never writes to GitHub.

It is a program of its own. The app does not contain it, depend on it, or know of it, and it is
the only code in this repository that starts another program or opens a connection.

- How to use it: [docs/user/migrating-from-github.md](../../docs/user/migrating-from-github.md).
- What it must do:
  [docs/_internal/github-migrator-spec.md](../../docs/_internal/github-migrator-spec.md).
- How it is put together:
  [docs/dev/architecture.md](../../docs/dev/architecture.md#the-migrator-appsmigrator).

## What it needs

- Node.js 24, the line the repository pins.
- The GitHub CLI, `gh`, signed in to github.com, for a run against a real project. No test needs
  it.

## Running it from the repository

Node.js cannot run the source of the core as it is, so the program is built into one file first:

```sh
pnpm migrator:build
node apps/migrator/dist/cli.js --help
node apps/migrator/dist/cli.js github --project https://github.com/orgs/NAME/projects/12 --output ../my-workspace --dry-run
```

`--output` names a folder that must not exist. A dry run writes nothing.

## The file of a release

```sh
pnpm package:migrator
pnpm smoke:migrator
```

`pnpm package:migrator` builds the program and writes
`apps/migrator/release/napkid-migrate-<version>.js`: the built file under the version of the app,
with its license and the notices of what is built into it at its end. `pnpm package` does the same
after it has packaged the app. `pnpm smoke:migrator` copies that file to a folder outside the
repository and starts it there: its version, its help, arguments it cannot use, an output that
exists, a program started in the place of `gh`, a `gh` that is not there, and a Node.js that is
too old.

The version in `package.json` and in `src/version.ts` is that of the app. A release of napkid holds
the file as one of its files; there is no release of the migrator alone.

## Layout

| Folder | Holds |
|---|---|
| `src/github` | The address of a project, the one adapter that starts `gh`, the queries, and the reading of a project and of its changes of status. |
| `src/mapping` | The mapping file, which fields are the status, the priority, and the due date, and the configuration of the new workspace. |
| `src/migration` | The issues napkid gets, the texts made storable, the writing and the validation, and the run as a whole. |
| `src/attachments` | Finding uploads in a text, fetching them, and rewriting the references. |
| `src/reporting` | The report, as JSON and as Markdown. |
| `src/test-support` | A GitHub that exists only in the tests. |
| `spike` | The script of the first phase that reads a real project and reports its shapes. |

`src/cli.ts` is the entry. It gives the rest the program that is started as `gh`, the network, the
clock, and the folders, so the tests replace them. Two things read the process themselves: the
check of the Node.js version, which is loaded first, and the environment that `gh` is started
with. Files are real in the tests too.

## Tests

```sh
pnpm exec vitest run --project migrator
```

They are part of `pnpm check`. Nothing in them reaches GitHub: the process that would be `gh` is a
function, except in the tests of the process runner, which start Node.js in its place. A scenario
of the specification carries its name in the title of its test, as `MIG-A`.

## Rules

- Reading only. The adapter can start three things: the version of `gh`, the status of its
  session, and a GraphQL query that is a constant of the source. A test fails on anything else.
- A run against a real project is made by a person, never by a test or a script of the repository.
- No production dependency beyond the core, the contracts, `zod`, and `yaml` without the
  maintainer's word.
