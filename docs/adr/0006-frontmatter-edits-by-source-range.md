# 0006. Frontmatter is edited by replacing source ranges (P2)

Status: Accepted

Date: 2026-11-20

## Context

The app must change one frontmatter value without moving or reformatting anything else in the file:
unknown keys, comments, key order, quoting, spacing, and line endings stay as they are (INV-2, W1,
W2). The spec proposed the `yaml` package and its Document API, to be confirmed by a spike (P2).

The spike looked at two ways to use it:

- Change nodes in the parsed document and print the document again. Printing normalizes what the
  parser did not keep: spacing after colons, the layout of flow collections, number forms, escapes
  inside quoted strings, long lines. A file that a person formatted by hand comes back different in
  places the edit never touched.
- Read from the parsed document where each value starts and ends in the source, and replace exactly
  that span of text.

## Decision

1. The `yaml` package (2.9, ISC) parses the frontmatter as YAML 1.2 with source tokens kept. It is
   used for reading and for finding positions. Nothing is printed through it.
2. An edit is a list of text replacements computed from node ranges
   (`packages/core/src/issues/frontmatter.ts`):
   - a scalar value: the span of the value itself, so a comment behind it stays;
   - a key without a value: the new value goes directly behind the colon;
   - a block-style list: lines of items that stay are not touched, removed items lose their lines,
     new items are added behind the last one; a list whose order changes, a flow list on several
     lines, and a value of the wrong kind are replaced as a whole entry;
   - a removed key: its lines, not the comment lines above it;
   - a new key: a new line behind the nearest key that precedes it in the standard order.
3. The app renders scalars itself: double-quoted with its own escaping for titles, ranks, dates, and
   times; plain for status, priority, and tags when the value is ASCII words that are not YAML
   keywords, double-quoted otherwise.
4. After every edit the new text is parsed again and compared with the intended result (W3): the
   managed values, the source text of every entry the edit did not name, the updates, and the text
   outside the regions. A mismatch refuses the edit and writes nothing.
5. A comment inside a value that is replaced, or on an entry or list item that is removed, goes with
   it. Everything else survives. The spec says so in 6.3.

## Alternatives considered

- Printing the document through the library: fails W2 on hand-formatted files, as described above.
- A line-based patcher without a YAML parser, as the reference project had: every YAML construct that
  can span lines (block scalars, flow collections, anchors) needs its own handling, and the parser
  that reads the values would still be a second implementation next to it.
- Refusing an edit that would remove a comment: an automatic change, such as removing `completed_at`
  when an issue leaves a completed status, would then fail because of a comment on that line.

## Consequences

- W2 holds by construction for everything outside the replaced spans, and W3 catches what the
  construction misses. Both are asserted over the whole fixture corpus for sixteen kinds of edit.
- An alias follows its anchor: with `status: &s todo` and `other: *s`, changing the status changes
  what `other` resolves to, which is what its author wrote. A change that would leave an alias without
  its anchor is refused by the self-check.
- Frontmatter written as one flow mapping (`{id: 1, ...}`) cannot be edited this way and is a Problem.
- Values of the configuration are read through `toJS()`; issue frontmatter never is, so a chain of
  aliases in an unknown key is never expanded.
