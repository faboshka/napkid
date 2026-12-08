# 0005. Themes through the native color scheme

Status: Accepted

Date: 2026-11-12

## Context

Spec 12.11: three settings (Light, Dark, System), applied at once without reload, correct before the
first paint, following the operating system live when set to System, and extending to native
surfaces such as menus, dialogs, and scrollbars.

The common approach, a class on the root element set by a script, has the flash it then needs to
work around: the page first renders without the class.

## Decision

- The main process is the only place that applies a theme. It sets the runtime's native theme source
  to the stored preference (`light`, `dark`, or `system`) before it creates the window, and again
  whenever the preference changes.
- The stylesheet defines the tokens for light, and for dark inside
  `@media (prefers-color-scheme: dark)`. That media query follows the native theme source. No script
  in the page takes part.
- The window is created hidden, with a background color equal to the `--background` token of the
  scheme in effect, and is shown when the first frame is ready. A test compares the two colors with
  the stylesheet.
- The renderer only shows which preference is selected and asks the main process to change it. It
  learns about changes made elsewhere (the View menu) through the theme-changed event.
- All colors come from the tokens. Tailwind's default palette is removed from the theme, so a utility
  class cannot name any other color. Token values are six-digit hex colors, which lets a test compute
  their contrast ratios.

## Alternatives considered

- A root class or attribute set by an inline script before first paint: needs an inline script, which
  the Content Security Policy forbids, or a preload-script side channel; and native surfaces would
  still need the native theme source.
- Passing the theme in the URL or reading it synchronously over IPC before rendering: more moving
  parts for the same result.

## Consequences

- Code that needs the resolved scheme in script (later: the editor theme) reads
  `matchMedia("(prefers-color-scheme: dark)")` and listens for its change.
- Tailwind's `dark:` variant works as is, since its default is the same media query.
- A color that is not a token cannot be used, by construction. Status and priority colors, which are
  user data (spec 12.11), will be applied through style properties, not classes.
- In end-to-end tests the color scheme emulation of the test tool must be switched off; see
  [testing.md](../../dev/testing.md#end-to-end-tests).
