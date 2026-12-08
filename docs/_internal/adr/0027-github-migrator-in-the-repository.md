# 0027. The GitHub migrator is built now, as a second program in this repository

Status: Accepted

Date: 2026-11-30

## Context

The spec always expected an importer: a separate program that writes issue files into a workspace
and keeps its source identifiers in frontmatter keys the app does not know
([spec 6.7](../spec.md#67-hand-written-issue-files)). It listed "importing from GitHub issues and
projects" among the V2 candidates of section 23, and CLAUDE.md put section 23 out of scope.

The owner wrote a specification for that importer, a command-line program that turns a GitHub
Project into a new workspace, and asked for it to be built in this repository. Two rules stood in
the way as they were worded:

- CLAUDE.md: "Offline: no network features of any kind", with no word on what it covers.
- CLAUDE.md: section 23 is out of scope, "do not build toward" it.

A review of the code against the owner's draft
([note](../notes/2026-11-30-migrator-codebase-review.md)) found the core fit for it: it is plain
Node.js without Electron, it takes its clock and its filesystem from outside, and it keeps unknown
frontmatter keys and unknown marker attributes through every edit (INV-2). It also found that
nothing stopped network code from entering the core: the offline rule was enforced only inside
the running app, by its content policy, its request filter, and the end-to-end tests (INV-11).

Points 1, 2, 5, 7, and 8 below are the owner's decisions of 2026-11-30. The others follow from
them and from the review.

## Decision

1. The migrator is built now, as `apps/migrator` in this repository. Its specification is
   [github-migrator-spec.md](../github-migrator-spec.md). It left the list of
   [spec section 23](../spec.md#23-v2-candidates).
2. The offline rule is a rule about packages. The app, `packages/core`, and `packages/contracts`
   open no connection and start no other program. `apps/migrator` is the only code in the
   repository that may, and only for what its specification names: reading from GitHub through the
   `gh` CLI, and downloading recognized attachments. INV-11 is unchanged.
3. That rule is checked, from the same change that reworded it:
   - the architecture test refuses, outside tests, an import of `child_process`, `cluster`,
     `dgram`, `dns`, `http`, `http2`, `https`, `net`, or `tls` in the app, the core, and the
     contracts;
   - the linter refuses `fetch`, `XMLHttpRequest`, `WebSocket`, and `EventSource` there.
   With the package itself (M1) the test also refuses an import of the migrator by the app, the
   core, or the contracts.
4. The migrator writes the format that exists. It changes neither the format of a workspace nor
   the app. What it adds to a file lies within what the format already keeps without understanding
   it: a `github` mapping in the frontmatter, and an `author` attribute on the marker of an update.
5. The author of a GitHub comment is kept twice: as that `author` attribute, and as a first line
   of the update's text, because the app shows no attribute it does not know.
6. The migrator's production dependencies are `@napkid/core`, `@napkid/contracts`, `zod`, and
   `yaml`, all of which the repository has. GitHub is reached through the `gh` the user installed,
   not through a client library.
7. Reads against a real GitHub project are run by the owner, with a script that only reads. The
   development machine has no `gh`, and no session of an assistant reads the owner's GitHub data.
8. napkid 1.0.0 is released after the baseline of the migrator: after M2 and M5 of its
   specification. M3 and M4 do not hold the release. The addition to the core does not wait for a
   tag. The installation by hand on Windows is tried before, from a build of CI, and not left to
   the release.

## Alternatives considered

- **A repository of its own.** The repository here would stay without any network code. But the
  core and the contracts are unpublished TypeScript source that is consumed inside the pnpm
  workspace; another repository would have to copy them or carry them as a submodule, and the two
  would drift exactly where they must not: in the format.
- **Leaving it in section 23.** The owner wants it now. The app is built through Phase 7, and the
  importer does not touch it.
- **An importer inside the app.** Against INV-11 and against spec 6.7, which says the app needs no
  importer of its own and no network access for one.
- **A GitHub client library.** A production dependency with its own handling of credentials. `gh`
  already holds the user's session, and the migrator never sees a token.
- **Only the prose rule, no check.** A rule that says "only this package" and is checked nowhere
  would be weaker than the rule it replaces.
- **Releasing 1.0.0 first.** The first release would hold exactly what Phase 7 verified. But
  nobody waits for it, and a real project brought over by the migrator tries the app harder than
  any fixture does: what that finds is fixed in 1.0.0 and not after it.

## Consequences

- The repository now holds code that uses the network. What keeps it out of the app is no longer
  that there is none, but the boundary of point 3. A new area of the repository has to be added to
  `scripts/dependency-rules.ts` to be covered.
- There are two specifications. [spec.md](../spec.md) wins wherever the format of a workspace or an
  invariant is concerned; the migrator's specification says so in its section 0.
- Tooling that reads the whole workspace will see the new package:
  - `vitest.config.ts` lists its projects by hand, so the tests of a new package do not run until
    it is listed;
  - `scripts/third-party-notices.ts` reads the licenses of every package, so a production
    dependency that only the migrator has would appear in the notices of the app;
  - the `package` workflow expects an exact set of release files, and only one job of `release`
    may write.
  Each is dealt with in the phase that meets it (M1 and M5).
- The core cannot be run by Node.js as source, so the migrator is bundled.
- The core gains one function for writing a complete new workspace. It is specified in section 5.5
  of the migrator's specification and gets its own decision record with the code (M2).
- The first release contains that function, and code beside the one that writes issue files. It
  is added without changing what the app calls, and it merges only with everything a phase is
  verified by: the end-to-end tests, the packaging, and the packaged smoke test.
- The release waits for work that depends on GitHub and on the owner's runs of the spike. Only M2
  and M5 can hold it.
