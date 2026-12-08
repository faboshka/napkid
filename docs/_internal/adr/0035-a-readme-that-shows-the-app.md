# 0035. A README that shows the app

Status: Accepted

Date: 2026-12-07

## Context

[Spec section 20.1](../spec.md#201-readme) kept the README to a name, a description, the line on
the origin of the name, a status line, three commands, a link to `docs/`, and the license, and
ruled out a feature list and screenshots, so that the README would never need editing.

The repository is public since 2026-12-05, and the README is the first thing somebody sees of
napkid. Before the first release the owner asked, on 2026-12-07, for a README that is more
inviting and shows a little of napkid itself: perhaps a picture or a small animation, the logo, a
couple of emojis, and links to the documents where they help. It is to stay short and in the lean
form of the other documents. A site for the documentation is not wanted for now.

## Decision

1. The README shows the icon beside the name. It is the icon of the app,
   `apps/desktop/build/icon.svg`, and no second file.
2. It shows one picture of the app: a board, with an issue open beside it. There is a light and a
   dark version, and GitHub shows the one that fits the theme of the reader.
3. The two pictures are in `.github/images/`. They are not under `docs/`, where the check for
   ASCII reads every file as text.
4. Under the picture are four lines on what napkid is, and one on the migrator. Each says
   something that stays true from release to release: plain files, offline, a board, earlier
   versions and what can be brought back. They link to the user documentation and do not repeat
   it.
5. An emoji stands before each of the four lines. It is written by its name between colons, as
   GitHub reads it, so that the README stays ASCII and its check is as it was.
6. The README says where the builds are and links to the page on installing.
7. The line on the origin of the name, the status line, the commands, and the license are as
   they were. The rule for the line on the origin of the name is unchanged.
8. The two pictures are taken by a script that is kept in the repository, `pnpm pictures`: it
   starts the built app as the end-to-end tests do, on a made-up workspace. It is on no gate and
   in no workflow.
9. Spec 20.1 and 20.3 say all of this.

## Alternatives considered

- A site for the documentation: the owner does not want one for now.
- An animation: several times the size of a picture, in the repository for good, and it has to
  be recorded anew whenever the app looks different. A picture can be taken by a script.
- One picture for both themes: a light picture on a dark page, or the other way round, for half
  of the readers.
- The pictures under `docs/`: the check reads every file there as text, so it would have to
  leave some files out. A check is not changed for this.
- Emojis as characters: the check would have to allow them in the README. Their names do the
  same on GitHub, where the README is read.
- A list of features: it would follow the app change by change, which is what 20.1 was written
  to avoid.
- The pictures taken by hand, with no script kept: the next pair would have another size, another
  workspace, and whatever the window showed that day. With the script a new pair is one command,
  and what changes in it is what changed in the app.

## Consequences

- The README is no longer free of upkeep. The pictures show the board and the view of an issue,
  and are taken anew when either looks different, at the latest before a release
  ([development.md](../../dev/development.md#the-pictures-of-the-readme)).
- The repository holds two pictures of about 225 KB each, and every new pair adds as much to
  its history.
- The script is type-checked and linted with the other tools, so `pnpm check` sees it when a
  helper of the end-to-end tests that it uses changes its form. Nothing runs it: that it still
  takes the pictures shows only when somebody starts it. It runs on a Mac with a display of two
  pixels for each point, and stops on any other.
- Outside GitHub the four emojis show as their names between colons.
- What the four lines say has to stay true: a change that takes one of them back, such as a
  network feature, changes the README too.
