# 0031. Attachments of the migrator: what its specification left open

Status: Accepted

Date: 2026-12-01

## Context

M3 of the migrator builds the three attachment modes
([migrator spec, section 20](../github-migrator-spec.md#20-attachment-policies)). What GitHub does
with a request for an upload was seen in M1, for public repositories only
([note](../notes/2026-12-01-migrator-spike-second-runs.md#attachments)); the specification left the
values and the forms to this phase. This record is what was built, and the specification says the
same. The owner confirmed the points on 2026-12-03.

## Decision

What an upload is (spec 20.6):

1. Five forms of address, and no other:

   | Form | Seen to answer in M1 |
   |---|---|
   | `https://github.com/user-attachments/assets/<id>` | Yes |
   | `https://github.com/user-attachments/files/<number>/<name>` | Yes |
   | `https://github.com/OWNER/REPO/assets/<number>/<id>` | Yes |
   | `https://user-images.githubusercontent.com/<number>/<name>` | Yes |
   | `https://github.com/OWNER/REPO/files/<number>/<name>` | No: the older form of the second |

   An address with a query or a fragment is none: a signed address expires. A file of a
   repository, an image that GitHub passes on from elsewhere, and every address of another site
   stay as they are, in every mode.
2. A reference is found where it is written as a Markdown image, a Markdown link, an `<img>`
   element, an image that links to an upload, the definition of a reference-style link, an
   attribute of another element, between angle brackets, or by itself. Inside a code span or a
   code fence an address is text.

The three modes (spec 20.2 to 20.4):

3. `download`: the reference points to the local file in the form it was written in. An `<img>`
   element becomes a Markdown image. An address that stood by itself becomes the Markdown the core
   writes for an attachment. A file that napkid does not show as an image is linked, also where it
   was written as an image: a video pasted into a comment is such a file.
4. `skip`: the reference goes. The text of a link and the description of an image stay, unless
   the description is the word GitHub puts there by itself, `image` or `img`. A line stays, also
   when nothing is left on it; the definition of a reference-style link goes whole.
5. A dry run fetches nothing in any mode and says how many uploads a migration would ask for.

The download (spec 20.5, 20.7 to 20.9):

6. No credentials are sent, and the `gh` session is not used for uploads at all. The token never
   leaves `gh`, and nothing showed that it would open an upload that is closed without it.
7. Four hosts may be asked, over HTTPS, on the usual port, with no name in the address: the two
   that uploads are addressed at, `github.com` and `user-images.githubusercontent.com`, and the two
   that GitHub sends a request on to, `objects.githubusercontent.com` and
   `github-production-user-asset-6210df.s3.amazonaws.com`. Every redirect is looked at before it is
   followed. One to any other host ends the download, and the reference stays.
8. The limits: 100 MB a file, 60 seconds a request, three redirects, one download at a time, and
   no second try. A file that announces a larger size is not begun; one that grows past the limit
   is stopped and removed.
9. An answer that is a page is no file, whatever its status says.
10. The name of a file is the one the answer gives; else the last part of the address, when that
    is a file name; else what the reference called it, with the ending of its type; else
    `attachment`. The core then makes it safe on every system and different from the other names
    of the issue.
11. An upload is fetched once for an issue, however often its text refers to it, and once more
    for every other issue that refers to it.
12. What was fetched waits in a folder of its own in the system's place for temporary files,
    which only the user can read, until the workspace is written. The folder is removed in every
    case. The core reads each file when it writes it, so that one file is in memory at a time
    ([ADR 0029](0029-a-workspace-written-in-one-go.md), point 9).

The report and the validation (spec 23, 26.3):

13. A failed download is in the report with the issue, the address, and the reason, and is a
    warning. The address is needed to fetch the file by hand, and an address that is recognized
    carries no signature.
14. Validation checks that every attachment is with its issue and that the text refers to it.

What is not built:

15. A way to the uploads of a private repository. Such an upload answers 404 without
    credentials and is a failed download. Nobody has seen another way work
    ([ADR 0028](0028-github-adapter-and-extraction-open-points.md), point 21).

## Alternatives considered

- **Keeping every fetched file in memory until the workspace is written.** Simple, and unbounded:
  a project with a few dozen videos would need gigabytes.
- **Fetching into the workspace directly.** The destination would have to exist before the
  downloads, and a run that fails in them would leave more to remove. The specification fetches
  before it claims the destination.
- **Several downloads at once.** Faster for a project with hundreds of images. The extraction asks
  one thing at a time as well, and nothing has shown that the time matters.
- **Following a redirect to any host under `githubusercontent.com` or `amazonaws.com`.** Wider
  than what was seen, and the second is everybody's storage.
- **Trying again after a failure.** A download that fails keeps its reference, and a second run of
  the migration tries again.

## Consequences

- When GitHub moves its uploads to another storage host, downloads fail until the list is
  changed. Each failure is in the report, and the references stay.
- A file larger than 100 MB is never downloaded.
- A migration of a private project downloads nothing that was uploaded there.
- A project with many uploads takes as long as its downloads take one after the other.
