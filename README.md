# napkid

<img src="apps/desktop/build/icon.svg" width="96" height="96" align="right" alt="The napkid icon">

Offline Markdown Kanban. Your issues. Your files. Your board.

napkid is an anagram of idnapk, which stands for "intel does not allow private kanbans".

Status: released, and still under development.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/board-dark.png">
  <img src=".github/images/board-light.png" alt="A napkid board with its columns of cards, and one issue open beside it with its fields and its description">
</picture>

- :page_facing_up: **Plain files.** Every issue is a Markdown file in a folder that you own. Open it
  in any editor, keep the folder in git, back it up like any other.
- :electric_plug: **Offline.** No account and no server. The app never connects to a network.
- :clipboard: **A board.** A column for each status, drag and drop, priorities, tags, due dates,
  filters, and a find box.
- :card_file_box: **Nothing lost by a slip.** An issue keeps its earlier versions, and what you
  archive or trash can be brought back.

Coming from GitHub Projects? [`napkid-migrate`](docs/user/migrating-from-github.md) turns a project
into a workspace.

## Install

Builds for Windows, macOS, and Linux are on the
[releases page](https://github.com/faboshka/napkid/releases). They are not signed:
[Installing](docs/user/installation.md) says what each system asks before it starts one.

## Documentation

- [Using napkid](docs/user/README.md): workspaces, issues, archive and trash, history, backups.
- [The format of a workspace](docs/workspace-format.md), for people and for tools.
- [Everything else](docs/README.md): the specification, the architecture, the decisions.

## Development

```sh
pnpm install
pnpm dev
pnpm check
```

More in [docs/dev/development.md](docs/dev/development.md).

## License

MIT. See [LICENSE](LICENSE).
