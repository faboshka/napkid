# 0003. Optional fields are absent, never undefined

Status: Accepted

Date: 2026-11-12

## Context

The compiler runs with `exactOptionalPropertyTypes` (spec 4.6): `{ a?: string }` means "absent or a
string", and `{ a: undefined }` does not fit it. Types inferred from Zod's `.optional()` are
`{ a?: string | undefined }`, which accepts an explicit `undefined`. Mixing the two makes values that
type-check on one side of a boundary and not on the other. The spec asks for one convention, decided
early.

The on-disk format already has a rule of the same kind: an optional field without a value is omitted,
not written as `null` (spec 6.3).

## Decision

1. Data that crosses a boundary (IPC, files) is described by a Zod schema in `contracts`, and its
   TypeScript type is inferred from the schema. The type is not written a second time by hand.
2. An optional field is declared with `.exactOptional()`. It is either absent or holds a value. An
   explicit `undefined` is rejected at runtime and by the compiler.
3. Code that builds such an object leaves the key out when there is no value (see `err()` in
   `contracts`), and does not assign `undefined`.
4. `null` appears only where an intent must say "clear this value". `undefined` never crosses a
   boundary.
5. Types that do not cross a boundary (component props, internal options) follow the same reading:
   `name?: T` means absent or `T`. Where a caller needs to pass "no value" explicitly, the type says
   `T | null`.

## Alternatives considered

- `.optional()` everywhere, with `| undefined` in every optional type: explicit `undefined` values
  survive structured cloning over IPC but disappear in JSON, so the same object would differ between
  IPC and disk.
- Turning `exactOptionalPropertyTypes` off: against spec 4.6.

## Consequences

- Spreading a partial object into a typed one needs care; conditional spreads or building the object
  in two steps are the usual forms.
- A field of type `unknown` is the one case the schema cannot police, because `unknown` includes
  `undefined`. The helpers that build such objects omit the key.
- Requires Zod 4 with `exactOptional`.
