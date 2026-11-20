# 0010. How strictly files are read

Status: Accepted. On 2026-11-20 the owner confirmed points 1 to 3, and that used IDs get no second
record and revision snapshots keep the `.md` extension.

Date: 2026-11-20

## Context

The spec defines the issue file format and which faults are Problems or Warnings (sections 5 and 6).
Building the reader raised cases it does not decide. The review of the reference project had listed
most of them as questions; they were not answered before Phase 1 started, so each got the simplest
rule that keeps the invariants. Every rule below is also written into the spec.

## Decision

Rules that relax the letter of the spec, to be confirmed:

1. A timestamp with a fraction of a second is valid and the fraction is ignored (6.3). Common tools
   write one, and a file written by a script would otherwise carry a Warning that the app cannot
   clear. The app keeps writing second precision.
2. For text fields, an unquoted value that YAML types as a number or boolean is read as the text that
   was written (6.3): `title: 404` is a title, a tag `2026` is a tag. `id` stays strict.
3. `tags: feature`, a text where a list belongs, stays a Warning (6.8), as the spec says.

Rules where the spec was silent:

4. `id` is plain decimal digits, leading zeros allowed. Hexadecimal, octal, signed, quoted, and
   floating forms are invalid, although YAML reads some of them as integers.
5. The extension of an issue file name is matched in any letter case, and `000042.MD` is a
   non-canonical name (5.2). On a case-insensitive system that name collides with `000042.md`, so it
   has to be seen on every system (16.1).
6. Mixed line endings are not a fault. Existing lines keep their endings; added text uses the ending
   of the majority. A lone carriage return is content. A missing final newline is left alone (5.5).
7. A line that resembles a marker but is not one is text (6.4). When the structure is invalid, the
   message lists such lines, and an unclosed code fence, as likely causes.
8. Spaces and tabs inside a marker may vary. Attributes are allowed on the start of an update only.
9. An update without `id` or `at`, with a malformed time, with a repeated attribute, or with an ID
   used twice in the file makes the file a Problem (invalid marker structure).
10. A title that is text but too long or more than one line is a Warning; a title that is missing,
    empty, or not text is a Problem. An invalid timestamp is a Warning; a missing `created_at` or
    `updated_at` is not, and the modification time stands in (6.7, 6.8).
11. A value the app cannot read stays in the file untouched until the user changes that field. A
    missing `rank` or `created_at` is written with the first change; an invalid one is not replaced.
12. A duplicate ID is judged by file names, in the root and against the archive and the trash.
13. A Warning about a field that is switched off is not raised.
14. A `.napkid/` without `config.yaml` is an unfinished creation; creating a workspace there
    completes it (5.7).

Rules where the spec was explicit and was followed although the review had asked: no second record of
used IDs (5.4), revision snapshots keep the `.md` extension (9.1), fences are tracked line by line
(6.5).

## Alternatives considered

Each rule had a stricter and a looser alternative. The choice between them followed three
preferences, in this order: nothing is lost; a file that a person or a script can plausibly produce
opens without a badge; a rule can be loosened later without changing any file, but not tightened.

## Consequences

- The fixture corpus has a file for each rule, named after its expected outcome.
- If the owner decides points 1 to 3 differently, the change is in `packages/contracts/src/fields.ts`
  and `packages/core/src/issues/frontmatter.ts`, a few fixtures move from `valid` to `warning` or
  back, and no workspace file changes.
