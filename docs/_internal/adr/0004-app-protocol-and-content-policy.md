# 0004. The app is served from its own protocol with a strict policy

Status: Accepted

Date: 2026-11-12

## Context

Spec 14.2 asks for a restrictive Content Security Policy, with relaxations for the development server
in development builds only. Spec 14.3 asks that every request of the app's session be cancelled
unless it targets "the app's own content". Spec 14.4 says the renderer has no `file://` access to the
workspace. All three need a precise answer to what the app's own content is and how it is loaded.

Loading the built files with `file://` gives a weak answer: every file on the disk has that scheme, a
policy can only come from a meta tag, and `'self'` has no clear meaning.

## Decision

- The built renderer is served by the main process from `napkid://app/`, registered as a standard,
  secure scheme with `protocol.handle`. The handler maps a URL to a file inside the renderer output
  directory and nowhere else, serves only a fixed list of file types, and answers 404 otherwise.
- The Content Security Policy is a response header, sent by that handler with every response:
  `default-src 'none'`, scripts, styles, images, and fonts from `'self'` only, `connect-src 'none'`,
  and no base, form, or frame targets. There is no policy in `index.html`.
- "The app's own content" is exactly `napkid://app/...`. One function, `isAppContentUrl`, decides it
  for the request filter, for navigation, and for the IPC sender check.
- A development build additionally treats its development server as its own content and adds the
  relaxed policy to the server's responses. Whether a build is a development build is decided at
  build time (`import.meta.env.DEV`). A release build therefore contains a constant "no development
  server" and cannot be talked into the relaxed behavior through its environment.
- The fuse that gives `file://` extra privileges is switched off in packaged builds.

## Alternatives considered

- `file://` with a meta-tag policy: see the context.
- A policy header added through the session's `webRequest` hooks in release builds too: works, but
  puts the policy for the app's own files in a different place from the code that serves them.
- A local HTTP server: opens a port, which is exactly what an offline app should not do.

## Consequences

- The attachment protocol of Phase 4 (P8) can be built the same way, as a second scheme with its own
  confinement, and added to `img-src`.
- The policy is strict about styles: no inline style elements or attributes. Styles set through the
  DOM API, which is what React and Radix do, are allowed. CodeMirror injects style elements by
  default and will need its nonce or constructable-stylesheet support in Phase 3; the end-to-end and
  packaged smoke tests fail on any policy violation, so this cannot go unnoticed.
- A new file type in the renderer output must be added to the handler's list of content types.
