# Migrating a GitHub Project

`napkid-migrate` turns one GitHub Project into one new napkid workspace. It is a program of its
own, run once from a terminal. napkid itself stays as it is: it has no network access and knows
nothing of GitHub.

The migration goes one way. Nothing is ever written to GitHub, the project stays as it is, and the
workspace is not kept in step with it afterwards.

## What you need

- **Node.js 24** or newer. `node --version` says which one is installed.
- **The GitHub CLI**, `gh`, installed and signed in: `gh auth login`. The migrator uses that
  session and asks for no password or token itself.
- **Permission to read the project.** If the migrator says that the session may not read
  projects, run `gh auth refresh --hostname github.com --scopes read:project`. Issues of a private
  repository need access to that repository.

The project must be on github.com. GitHub Enterprise Server is not supported.

## Getting the program

It is one file, `napkid-migrate-<version>.js`, among the files of a napkid release. Download it,
and check it against `SHA256SUMS.txt` if you like. It needs no installation: Node.js runs it.

```sh
node napkid-migrate-1.0.0.js --version
```

The version is that of the napkid release it came with, and it writes the workspace format of
that release. The license of the program and of what is built into it is at the end of the file.

## A first run

Always begin with a dry run. It reads the project and says what a migration would do, and it
writes nothing:

```sh
node napkid-migrate-1.0.0.js github --project https://github.com/orgs/NAME/projects/12 --output ./my-workspace --dry-run
```

For the project of a person, the address has `users` in the place of `orgs`:
`https://github.com/users/NAME/projects/3`. The address of a view of the project works too.

Then the same without `--dry-run`:

```sh
node napkid-migrate-1.0.0.js github --project https://github.com/orgs/NAME/projects/12 --output ./my-workspace
```

When it has finished, open the folder in napkid: **File > Open Workspace...**
([workspaces.md](workspaces.md#opening)).

| Argument | What it is |
|---|---|
| `--project <address>` | The project. Required. |
| `--output <folder>` | The folder of the new workspace. Required. It must not exist; the folder it goes into must. |
| `--config <file>` | A mapping file, for what the migrator cannot work out by itself. See below. |
| `--attachments <mode>` | `download` (the default), `links-only`, or `skip`. See below. |
| `--gh <path>` | The GitHub CLI to use, when it is not found by its name. On Windows this is `gh.exe`, not a `.cmd` or `.bat` file. |
| `--dry-run` | Read and map everything, write nothing. |
| `--verbose` | Say more: every page that is read, every issue. |
| `--help`, `--version` | The arguments, and the version. |

In Windows PowerShell, with a path that has a space in it:

```powershell
node napkid-migrate-1.0.0.js github --gh "C:\Program Files\GitHub CLI\gh.exe" --project "https://github.com/orgs/NAME/projects/12" --output "C:\Workspaces\my workspace"
```

The migrator never asks a question. When it cannot go on, it says why and ends. Ctrl+C ends it at
any time, and what it had written by then is removed.

### The output folder

The migrator creates the folder itself and never writes into one that exists, not even an empty
one. A migration that fails removes what it wrote and leaves the place as it was. To migrate
again, give another folder or delete the first one yourself.

## What becomes what

| On GitHub | In napkid |
|---|---|
| An issue of a repository, a draft issue | An issue, numbered from 1 in the order they were created |
| The description | The description, as the Markdown it is |
| A comment | An update, with its time, and with its author named in its first line |
| The options of the status field | The statuses, with their names and colors |
| The options of the priority field | The priorities |
| A date field | The due date |
| Labels | Tags |
| An archived item | An archived issue |
| A pull request | Nothing: pull requests are not migrated, and the report counts them |

Each issue keeps where it came from, in its file under `github:`: the repository, the number, and
the address. napkid keeps that and does not show it.

Not migrated: assignees, milestones, fields other than the three above, the order of the items in
the project, links between issues, and reactions. Automatic archiving is switched off in the new
workspace, so that issues that were finished long ago stay on the board; it can be switched on in
Settings.

## When the migrator cannot decide: the mapping file

The migrator finds the status, the priority, and the due date by the names of the fields: `Status`,
`Priority`, and `Due date` or `Target date`. When a project names them otherwise, or when several
fields could be meant, a small file says what is meant. Every key is optional.

```yaml
fields:
  status: "Workflow"
  priority: "Severity"
  due_date: "Ship by"

statuses:
  default: "Backlog"
  completed:
    - "Shipped"
    - "Will not do"

priorities:
  order:
    - "Low"
    - "Medium"
    - "High"
```

- **`fields`** names the field of the project for each of the three, exactly as GitHub shows it.
- **`statuses.completed`** lists the statuses that mean finished work. Without the list, the names
  `Done`, `Completed`, `Complete`, and `Closed` count as finished and no other does. A status that
  is called something else, such as `Shipped`, has to be listed, or its issues are open work in
  napkid.
- **`statuses.default`** is the status that new issues start in, and that an item without a status
  gets. Without it: `Backlog`, `Todo`, or `To do` if there is one, else the first status that is
  not finished.
- **`priorities.order`** lists every priority from the lowest to the highest. Without it the
  migrator knows `Low`, `Medium`, `High`, `Urgent`, and names like `P0`, `P1`, `P2`, where `P0` is
  the highest. Anything else stays in the order GitHub has it, and the report says so.

Pass it with `--config`:

```sh
node napkid-migrate-1.0.0.js github --project https://github.com/orgs/NAME/projects/12 --output ./my-workspace --config ./mapping.yaml --dry-run
```

The file belongs to the migration. Nothing of it is copied into the workspace.

Names and colors are changed only where napkid cannot take them. A status name longer than 40
characters is shortened, and a title longer than 200; the report lists each. The eight colors of
GitHub become these:

| GitHub | napkid |
|---|---|
| Gray | `#8893A4` |
| Blue | `#5086D8` |
| Green | `#399C75` |
| Yellow | `#D6A13C` |
| Orange | `#D9824A` |
| Red | `#D35D5D` |
| Pink | `#D16BA5` |
| Purple | `#8B78C8` |

## Pictures and files

Pictures and files that were uploaded to an issue or a comment are attachments on GitHub's own
servers. `--attachments` says what becomes of them:

| Mode | Does |
|---|---|
| `download` | Fetches each upload and makes it an attachment of its issue. The text points to the local file. This is the default. |
| `links-only` | Fetches nothing. Every reference stays the address it was. napkid shows such a picture as its address and does not fetch it. |
| `skip` | Fetches nothing and takes the references out of the text. |

Downloads are made without your credentials, one after another. So an upload of a private
repository is not fetched: GitHub does not hand it out that way. Its reference stays as it is, and
the report names the issue, the address, and the reason. The same holds for an upload that is
gone, for a file larger than 100 MB, and for one that does not arrive within a minute. A download
that fails never fails the migration.

Pictures that an issue shows from another site are not uploads and are left alone in every mode.

## The past of an issue

The workspace holds every issue as it is today, and every comment as an update. It holds no
history of how an issue came to be what it is: napkid's own history begins with the migration.

One thing is taken from the past. For an issue in a finished status, GitHub often knows when it
got there; that time becomes its time of completion. Where GitHub does not know, for example
because the status was renamed since, the time of the migration stands in, and the report says so
for each issue. GitHub records no time for archiving, so an archived issue always has the time of
the migration there.

This is read only when the statuses come from the field called `Status`, which is the one GitHub
keeps this record for.

## The report

Every migration writes two files into the workspace, in `.napkid/import/`:

- `migration-report.md`, to read: what was migrated, how the fields were mapped, what was changed
  so that napkid accepts it, which downloads failed, and every warning.
- `migration-report.json`, with the same and every list in full.

The summary on the screen ends with the warnings. A migration with warnings has still succeeded:
a warning says what is missing or was filled in. napkid does not read these files, and they can
be deleted.

The program ends with code 0 when it succeeded, 1 when it failed, 2 when its arguments or the
mapping file could not be used, and 130 when it was cancelled.

## Privacy

A migration makes local copies of what the project holds: titles, descriptions, comments, the
names of who wrote them, and the uploads. For a private project that is private content, in plain
files, not encrypted. Keep and back up the workspace with the same care as the project.

The migrator stores no credentials. It asks GitHub its questions through the GitHub CLI, and in the
mode `download` it fetches each upload itself, without credentials, from the addresses GitHub keeps
uploads at ([pictures and files](#pictures-and-files)). It sends nothing else anywhere. The reports
hold no text of an issue.

## How it looks in napkid

- HTML in a description or a comment, such as `<details>`, is shown as the text it is. The report
  counts the issues that have some.
- A picture that was not downloaded is shown as its address.
- A line break written the Windows way becomes a plain one. The text reads the same.

## When something goes wrong

| It says | What to do |
|---|---|
| `GH_NOT_FOUND` | Install the GitHub CLI from <https://cli.github.com>, or give its path with `--gh`. |
| `GH_NOT_AUTHENTICATED` | `gh auth login --hostname github.com` |
| `GH_INSUFFICIENT_SCOPES` | `gh auth refresh --hostname github.com --scopes read:project` |
| `PROJECT_NOT_FOUND` | Check the address, and that the signed-in account can open the project on github.com. |
| `OUTPUT_UNUSABLE` | The output folder exists, or the folder it goes into does not. Give another path. |
| `MAPPING_NEEDED` | The message names the fields or statuses it cannot decide between. Settle it in a mapping file. |
| `MAPPING_INVALID` | The mapping file names something the project does not have, or is not valid YAML. The message says which key. |
| `EXTRACTION_INCOMPLETE` | GitHub changed or failed while it was read. Run the migration again. |
| "Waiting 60 seconds before asking GitHub again..." | GitHub asked for a pause. The migrator goes on by itself, and waits longer each time it is asked again; Ctrl+C ends it. |
| "needs Node.js 24 or newer" | Install a current Node.js. |

A run cannot be continued. One that was ended or failed is started again from the beginning.
