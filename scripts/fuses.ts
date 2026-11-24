// The fuses of a built app (spec 14.2): switches that are burnt into the runtime when the app is
// packaged and that nothing at run time can turn back. This reads them out of the binary, so that a
// build is checked for what it is and not for what its configuration says.
//
// The layout is that of the runtime's own tool: a marker, one byte for the version of the layout, one
// for the number of fuses, and then one character for each fuse.

const MARKER = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"

/** The place of each fuse the app sets, in the order the runtime keeps them. */
const POSITIONS = {
  runAsNode: 0,
  enableNodeOptionsEnvironmentVariable: 2,
  enableNodeCliInspectArguments: 3,
  onlyLoadAppFromAsar: 5,
  grantFileProtocolExtraPrivileges: 7,
} as const

export type FuseName = keyof typeof POSITIONS

/** What a release build has to have: no run-as-Node, no Node options, no inspector, the app from its archive only. */
export const RELEASE_FUSES: Readonly<Record<FuseName, boolean>> = {
  runAsNode: false,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  onlyLoadAppFromAsar: true,
  grantFileProtocolExtraPrivileges: false,
}

const STATES: Readonly<Record<number, string>> = { 48: "off", 49: "on", 114: "removed from the runtime" }

function positionsOf(binary: Uint8Array, marker: Uint8Array): number[] {
  const found: number[] = []
  for (let start = 0; start <= binary.length - marker.length; start += 1) {
    if (binary[start] === marker[0] && marker.every((byte, offset) => binary[start + offset] === byte)) {
      found.push(start)
    }
  }
  return found
}

/**
 * What is wrong with the fuses of a binary, measured against what is expected. Empty when every one
 * is as expected. A binary for two kinds of processor holds the fuses twice, and both have to agree.
 */
export function fuseProblems(binary: Uint8Array, expected: Readonly<Record<FuseName, boolean>>): string[] {
  const marker = new TextEncoder().encode(MARKER)
  const places = positionsOf(binary, marker)
  if (places.length === 0) {
    return ["The binary holds no fuses: their marker is not in it."]
  }
  const problems: string[] = []
  for (const place of places) {
    const wire = place + marker.length
    const version = binary[wire]
    const count = binary[wire + 1] ?? 0
    if (version !== 1) {
      problems.push(`The fuses are kept in layout ${String(version)}, which this check does not know.`)
      continue
    }
    for (const [name, position] of Object.entries(POSITIONS) as Array<[FuseName, number]>) {
      const state = position < count ? (STATES[binary[wire + 2 + position] ?? -1] ?? "unreadable") : "missing"
      const wanted = expected[name] ? "on" : "off"
      if (state !== wanted) {
        problems.push(`The fuse ${name} is ${state}, and has to be ${wanted}.`)
      }
    }
  }
  return [...new Set(problems)]
}
