import { spawnSync } from "node:child_process"

// Runs the named package scripts one after another and stops at the first failure.
// It exists so that package.json scripts need no shell syntax: they must work in cmd.exe and in sh alike.

const steps = process.argv.slice(2)
const packageManager = process.env.npm_execpath

if (packageManager === undefined || steps.length === 0) {
  console.error("Usage, through the package manager: node scripts/run-steps.ts <script> [<script> ...]")
  process.exit(1)
}

// The package manager is either a script, which needs Node.js to start it, or a standalone executable.
const isScript = /\.[cm]?js$/.test(packageManager)

for (const step of steps) {
  console.log(`\n> ${step}`)
  const result = isScript
    ? spawnSync(process.execPath, [packageManager, "run", step], { stdio: "inherit" })
    : spawnSync(packageManager, ["run", step], { stdio: "inherit" })
  if (result.status !== 0) {
    console.error(`\nFailed: ${step}`)
    process.exit(result.status ?? 1)
  }
}
