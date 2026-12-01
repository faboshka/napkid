// Stands in for gh where a test starts a real process: `node fake-gh.mjs <mode> ...`.

const [mode, ...rest] = process.argv.slice(2)

if (mode === "--version") {
  process.stdout.write("gh version 2.99.0 (2026-01-01)\nhttps://github.com/cli/cli/releases/tag/v2.99.0\n")
} else if (mode === "echo") {
  const names = [
    "GH_PROMPT_DISABLED",
    "GH_NO_UPDATE_NOTIFIER",
    "NO_COLOR",
    "GH_FORCE_TTY",
    "GH_DEBUG",
    "CLICOLOR_FORCE",
    "KEPT",
  ]
  const env = Object.fromEntries(names.map((name) => [name, process.env[name] ?? null]))
  process.stdout.write(JSON.stringify({ args: rest, env }))
} else if (mode === "fail") {
  process.stdout.write("what was written before")
  process.stderr.write("gh: it went wrong\n")
  process.exitCode = Number(rest[0])
} else if (mode === "wait") {
  setTimeout(() => {}, 60_000)
} else if (mode === "flood") {
  process.stdout.write("x".repeat(Number(rest[0])))
} else {
  process.stderr.write(`fake-gh: unknown mode ${mode}\n`)
  process.exitCode = 64
}
