---
name: update-readme
description: Change napkid's README.md without losing its shape. Use this for every edit of README.md, however small - the status line at a release, a line that stopped being true, a link to a new document, the words on installing, or new pictures after the board or the view of an issue changed (`pnpm pictures`). Use it too, before answering, when somebody asks to add something to the README, such as a badge, a section, a list of features, or an animation.
---

# Updating the README

The README is the first thing somebody sees of napkid. The owner likes it as it is: the icon, one
picture, a few lines, links, and nothing that has to be edited with every change. What it contains
is fixed by the specification, so a change to it is one of two kinds:

- **Inside the shape.** A part gets other words, another link, or new pictures. Do it as this page
  says.
- **Of the shape.** A part is added, removed, or moved. That is a change to the specification: ask
  the owner first ([Something new is asked for](#something-new-is-asked-for)).

A request can hold both kinds. Do what is inside the shape and ask about the rest; the question
does not hold up the other part.

## Read first

- Always: `README.md` itself, which is the model for what you write into it, and in
  `docs/_internal/progress.md` the section "The README, on 2026-12-07" and whatever was added on the README
  since, for what the owner has said about it.
- For the pictures: `docs/dev/development.md`, "The pictures of the README".
- When something new is asked for: `docs/_internal/spec.md`, section 20.1, and
  `docs/_internal/adr/0035-a-readme-that-shows-the-app.md`, which says why the README looks as it does and
  what was turned down.

## The shape

These parts, in this order, and no others:

1. **The name**: `# napkid`, alone in its line.
2. **The icon**, in a line of its own under the name, with an empty line before it and after it: an
   `<img>` of `apps/desktop/build/icon.svg`, 96 by 96, with `align="right"`. It is the icon of the
   app; no second file is made for it. Why it stands there is told
   [below](#where-the-icon-stands).
3. **One line of description.**
4. **The name-origin line in the README.** See the rule below before you touch anything near it.
5. **The status line**: one line that begins with `Status:`.
6. **The picture**: one `<picture>` element. Its `<source>` is the dark file for readers with a dark
   theme, its `<img>` the light one, and the `alt` text says what the picture shows.
7. **Four lines on what napkid is**, as a list, and under the list a line on the migrator. Each of
   the four is an emoji, a lead of a few words in bold that ends with a period, and one or two plain
   sentences.
8. **Install**: where the builds are, and a link to the page on installing. No steps.
9. **Documentation**: three links, to the user documentation, to the format of a workspace, and to
   the index of `docs/`.
10. **Development**: the commands to install, run, and check, and a pointer to
    `docs/dev/development.md`.
11. **License.**

### Where the icon stands

On GitHub the icon is at the right, under the line of the title, beside the description, the
name-origin line in the README, and the status line. The owner chose that place after seeing two
others on GitHub, and both went wrong in a way that no local preview showed:

- Written before the title, the icon lies under the line of the title: GitHub draws a title, with
  its line, over whatever stands beside it from outside.
- Written inside the title, the icon lies over the line and hangs half below it: it is 96 points
  tall, and the row of a title about 50.

Under the title, the icon is as tall as the three lines beside it, give or take a few points, so it
ends above the picture. That holds as long as there are three lines: if one of them goes, the icon
reaches into the row of the picture and pushes it aside, and the owner is told before the README
changes. The empty line after the `<img>` matters too: without it the description becomes part of
the HTML and is no paragraph any more.

## What keeps it that way

**The name-origin line in the README.** It is the paragraph between the description and the status
line. The owner wrote it, and `CLAUDE.md` gives it a rule with no exceptions: it appears exactly
once, in `README.md`, and nowhere else in the repository. So leave it byte for byte as it is, keep
it where it is, and never copy it: not into another file, a comment, a test, a commit message, the
description of a pull request, or your reply. When you have to speak of it, call it "the name-origin
line in the README". This page does not quote it, for the same reason. The likeliest way to copy it
without meaning to is a diff: the status line stands two lines under it, so a diff of the status
line shows it as context. Read such a diff; do not paste it anywhere. A diff without context lines
(`-U0`) still holds it: in the header of a hunk git repeats the last line above the change that
begins with a letter, and for the status line that is this line. Cut the headers off before the
diff reaches a screen, as `grep '^[-+]'` does.

**ASCII only.** The docs check, which is a step of `pnpm check`, fails on any other character in the
README. An emoji is therefore written by its name between colons, as in `:clipboard:`, which GitHub
shows as the picture. The allow list of that check is not a way around this: emoji characters were
turned down in ADR 0035. A name that GitHub does not know stays on the page as text, and nothing
here can test that, so use the four that are there, or tell the owner to look at a new one after the
push.

**Nothing that goes stale.** No version number, no roadmap, no description of the architecture, and
no list of features that follows the app change by change. Ask of every sentence: would it need
editing after the next release? If it would, it belongs in `docs/` or in the notes of a release.
Each of the four lines says something that stays true from release to release, and has to stay true:
when the app stops doing what a line says, the line changes in the same pull request.

**Link, do not repeat.** The README points into `docs/`. When more has to be said, it is said on a
page there, and the README links to that page.

**Short.** About fifty lines of source, a screen and a half on GitHub. When something comes in, look
for what can go out. Past sixty lines, tell the owner that it has grown.

**The form of the source.** Lines of text wrap at 100 columns. A line that continues an item of a
list is indented by two spaces. HTML is used for the icon and the picture only; such a tag stays on
one line, however long it is.

**The pictures come from the script.** `pnpm pictures` writes `.github/images/board-light.png` and
`board-dark.png`. They are never edited by hand, taken another way, renamed, or moved under `docs/`,
where the docs check reads every file as text.

## Common changes

### The status line

It says in one line where the project stands, and it changes when the first release is published,
seldom after. The wording is the owner's. So that the owner sees it in its place, write your
proposal into the file, and say in your reply that it is a proposal and what it reads. A good one
has no version number, so that the next release does not touch it, and promises nothing that
nothing backs: "stable" is such a promise.

At a release, look at two more things. The words under "Install": compare them with
`docs/user/installation.md`; what the releases page holds is the owner's to say. And the pictures:
are they still those of the app that is released?

### A line that is no longer true

Change the line where it stands. Keep the count at four and the form of each: emoji, bold lead, one
or two sentences. The lines name what napkid is in general terms. A line changes when it has become
untrue, or when something as large as what it names has come or gone; it does not get a word more
for each new control, which would make it the list that follows the app. A fifth line is a change
of the shape.

### New pictures

They are due when the board or the view of an issue looks different from what the pictures show,
and at the latest before a release.

1. Read the four lines against what changed in the app. A picture that needs retaking often comes
   with a line that is no longer wholly true.
2. Copy the two pictures to a temporary folder outside the repository. They are what you compare
   with, and what you put back.
3. Run `pnpm pictures`. It builds the app from this checkout and takes the pictures on a Mac with a
   display of two pixels for each point. On any other display it stops after the build, as a failed
   test that says so: tell the owner. Do not take the pictures another way, and do not change what
   stops it.
4. Compare each new file with its copy (`cmp`). The light picture comes out the same, byte for
   byte, as long as the app looks the same; the dark one comes out in one of two versions that
   differ in two pixels, which no eye sees. So when the light picture is the same, and the change
   was not one of the dark theme alone, the app looks the same in the pictures: put both copies
   back, so that the owner is not handed a commit of nothing. If you ran the script because
   something had changed, this checkout does not hold that change. Tell the owner; bringing a
   branch up to date is the owner's.
5. Open both new files and look at them. What changed in the app is there; if it is not, put the
   copies back and tell the owner, as in the step before. Nothing is under the pointer or marked by
   the focus, the toolbar is on one row, the description of the open issue ends inside the picture,
   and the dark picture is dark.
6. What the pictures show (the made-up issues, which one is open, the size) is in
   `apps/desktop/pictures/readme.pictures.ts`. Change it there, keep the two file names, and bring
   the `alt` text of the README in line with what is shown.

### A link

Every relative link and both pictures lead to a file that exists. The list under "Documentation"
stays at three links to pages that lead on; a new page of the documentation is linked from its
index in `docs/`, not from the README.

### Something new is asked for

A badge, a new section, a table of contents, a second picture, an animation, a list of features, a
version number, emoji characters: each changes the shape, and so spec 20.1. Do not build it into the
README on your own, and do not refuse it either: it is the owner's decision, and your part is to
make it an easy one.

1. Say what spec 20.1 allows, and, where ADR 0035 already turned the thing down, why it did.
2. Where the thing has another place, name it. What napkid can do, for one, is already told in
   `docs/user/README.md` and in the notes of each release under `docs/releases/`.
3. Ask the owner. If the answer is yes, change spec 20.1 first. Write a new decision record that
   adds to 0035 or supersedes it: an accepted record is not edited, except for its status when
   another takes its place. Add the record to `docs/_internal/adr/README.md`. Then change the README, and
   bring "The shape" on this page in line with it.

## Before you call it done

- Read `git diff HEAD -- README.md`. The name-origin line in the README must not be in it as a
  removed or as an added line.
- The line is still in the README once, and no other file holds it. Take a word or two that only it
  has and run `git grep --untracked -l` with them: `README.md` is the one file it may name.
- Every relative link and both picture paths lead to files that exist.
- `pnpm check` passes. It is the gate, and its docs check is the step that reads the README. The
  end-to-end tests and packaging are not needed for a change to the README or to the pictures:
  nothing that is built changes.
- `wc -l README.md`: still about fifty.
- You cannot see how GitHub lays the page out. Say so, and name what the owner should look at
  after the push: both themes, the emojis shown as pictures, the icon under the line of the title
  and above the picture, and the page on a phone.

## When you report

- Record the change in `docs/_internal/progress.md`, as `CLAUDE.md` asks after every stretch of work, and
  bring up to date every other place of that file that the change makes untrue: search it for
  "README" and for "status line".
- The owner makes every commit. Suggest a message in the imperative and the paths that belong to
  it. The message does not hold the name-origin line in the README.
