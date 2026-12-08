# 0030. The baseline migrator: what its specification left open

Status: Accepted

Date: 2026-12-01

## Context

M2 of the migrator builds the mapping, the generation, the report, and the command line
([migrator spec](../github-migrator-spec.md), sections 6, 10 to 17, 19, and 21 to 27). Building it
raised points the specification does not decide. None changes the format of a workspace or the
app. This record is what was built, and the specification says the same. The owner confirmed the
points on 2026-12-03, as they are for now: which names count as completed, the colors, and how
the report shows line endings (points 1, 12, and 17) may be taken up again. Points 5, 8, 21, and
27 say how things stood after M2; the records of the later phases say what holds since.

## Decision

The report:

1. Every change of a text is listed with its issue in the JSON report. The Markdown report lists
   the rare ones, a code fence that was closed, a marker line that was indented, a character that
   was removed, and counts the texts whose line endings became LF, with a pointer to the JSON
   report. In the two real projects that were read, between a twelfth and a half of all texts had
   CRLF line endings; a list of them would bury everything else.
2. A list in the Markdown report shows its first twenty entries and says how many more the JSON
   report holds.
3. The report names an issue by its ID in the workspace and by what it is on GitHub,
   `owner/repository#number` or the ID of a draft. It holds no title, no text, and no login.
4. What counts as a warning is what was skipped, filled in, or left open: pull requests and items
   that could not be read, items that got the default status, times that are the time of the
   migration, due dates that could not be used, authors that GitHub no longer knows, fields that
   were left unmapped because several could be meant, and an order of priorities that is only the
   order on GitHub. That attachments and history were not processed is said in sections of their
   own and is no warning: it is true of every migration of this version.

The command line:

5. `--attachments` is not accepted yet. It comes with M3, which builds what it chooses between.
   Until then every reference stays as it is, and the argument is refused with that explanation.
6. The exit code is 2 for arguments that cannot be used, an address that is no project, and a
   mapping file that is not valid or names something the project does not have. An output path
   that exists and a mapping that is needed and missing end with 1: the arguments were in order.
7. The program is built into one file with vite and run from there
   ([spec 30.2](../github-migrator-spec.md#302-running-it-in-development)). The entry in the
   manifest, the job of CI, and the release stay with M5.
8. The migrator has its own version, read from its manifest. Which version a release carries is
   decided with the release, in M5.

Discovery (spec 10):

9. The usual names are compared without case and without regard to spaces, hyphens, and
   underscores between the words, and to what is not a letter or digit at the ends.
10. A field with the usual name wins. Without one, a single-select field with the word `status`
    or `priority` in its name is a candidate. One candidate is taken. Several stop the migration
    for the status, and leave the priority unmapped with a note.
11. For the due date only the two usual names count, `Due date` and `Target date`. With both in a
    project the due date stays unmapped, with a note.

Statuses and priorities (spec 12, 13):

12. Completed are the statuses named `Done`, `Completed`, `Complete`, and `Closed`. With a list in
    the mapping file, exactly the statuses of that list are completed and the names decide
    nothing.
13. The default status is the first active one named `Backlog`, `Todo`, or `To do`; without such
    a name, the first active status.
14. An ID is made from the name: accents dropped, lowercase, everything but letters and digits to
    one hyphen, at most 32 characters. A name that leaves nothing gets `status-3` or
    `priority-3`, by its position. An ID that is taken gets `-2`, `-3`, and so on, within the 32
    characters.
15. Priorities are ordered by the words `Low`, `Medium`, `High`, `Urgent`, or by `P` and a number
    with the highest number lowest, when every option fits one of the two systems. One option
    that does not, and the order on GitHub is kept and the report says that it is only that.
16. `priorities.order` of the mapping file must name every option once.
17. The colors:

    | GitHub | napkid |
    |---|---|
    | `GRAY` | `#8893A4` |
    | `BLUE` | `#5086D8` |
    | `GREEN` | `#399C75` |
    | `YELLOW` | `#D6A13C` |
    | `ORANGE` | `#D9824A` |
    | `RED` | `#D35D5D` |
    | `PINK` | `#D16BA5` |
    | `PURPLE` | `#8B78C8` |

    Six are colors a new napkid workspace uses already; orange and pink were chosen to stand
    beside them.

Issues (spec 14 to 17, 19):

18. A title that napkid cannot take is made one line and cut to 200 characters. Whenever the
    title in the workspace is not the one on GitHub, the whole one is kept under `github`. An
    empty title becomes `Untitled`.
19. A label becomes a tag by removing its commas, making it one line, and cutting it to 50
    characters. A label of which nothing is left is dropped. Each is reported.
20. A draft keeps the login of its creator under `github`, like an issue. The specification
    showed the two IDs only.
21. `completed_at` of an issue in a completed status is the time of the migration, for every such
    issue, until M4 reads the changes of status.
22. The author stands on the marker only when the login can stand there: one line, no double
    quote. It is said in the text either way.
23. Of the characters GitHub can send, napkid cannot store half a surrogate pair, and nothing
    else: control characters included. Only that is removed.
24. A line is indented only when napkid would read it as a marker. A line that merely begins like
    one is text to napkid and is left alone.

Generation (spec 22, 23):

25. What the migrator wrote is known by a layer between the core and the directory, which
    remembers every file and folder that was created through it. After a failure exactly those
    are removed, a folder only when it is empty by then.
26. The counter of IDs is checked before the workspace is opened: opening moves it past every ID
    it finds, which would hide a wrong one.
27. Validation does not check attachments yet. There are none before M3.

## Alternatives considered

- **Listing every change of line endings in the Markdown report** (point 1), as the specification
  read. It is what was asked for, and nobody would read past it.
- **Accepting `--attachments links-only` now** (point 5), since that is what the baseline does.
  The default of the specification is `download`, so the argument would mean something else in
  the next version than in this one.
- **A wider list of completed names** (point 12): `Shipped`, `Released`, `Merged`, `Cancelled`.
  A status that is wrongly taken for completed gets a time of completion it never had, and the
  mapping file settles it in one line.

## Consequences

- A project whose finished work is called something else than the four names migrates with every
  status active, without a warning: nothing tells the migrator that a status means finished. The
  mapping file is the way to say it.
- A migration of this version cannot download anything.
- A report can be long in its JSON form and stays short in its Markdown form.
