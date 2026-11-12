# Decision records

One file per decision: context, decision, alternatives considered, consequences, status
([spec 20.4](../spec.md#204-decision-records)). A record is not edited after it is accepted, except
for its status; a later record supersedes it. Start a new one from
[0000-template.md](0000-template.md).

| No. | Decision | Status |
|---|---|---|
| [0001](0001-lint-and-format-with-biome.md) | Lint and format with Biome (P11) | Accepted |
| [0002](0002-packaging-and-bundling.md) | Packaging and bundling (P6) | Accepted for macOS; Windows and Linux pending |
| [0003](0003-optional-fields.md) | Optional fields are absent, never undefined | Accepted |
| [0004](0004-app-protocol-and-content-policy.md) | The app is served from its own protocol with a strict policy | Accepted |
| [0005](0005-themes-through-the-native-color-scheme.md) | Themes through the native color scheme | Accepted |
