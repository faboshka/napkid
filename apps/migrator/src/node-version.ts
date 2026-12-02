// Looked at before anything else of the program is loaded: cli.ts imports this file first. Under an
// older Node.js the program would stop somewhere in the middle, over a function that is not there.

/** The oldest line of Node.js that the program is built for and tested on (migrator spec 5.1). */
export const NODE_MAJOR = 24

/** Why this Node.js cannot run the program; null when it can. */
export function nodeProblem(version: string): string | null {
  return Number.parseInt(version, 10) >= NODE_MAJOR
    ? null
    : `napkid-migrate needs Node.js ${NODE_MAJOR} or newer. This is Node.js ${version}.`
}

const problem = nodeProblem(process.versions.node)
if (problem !== null) {
  process.stderr.write(`${problem}\n`)
  process.exit(1)
}
