import { describe, expect, it } from "vitest"
import { fuseProblems, RELEASE_FUSES } from "./fuses.ts"

const MARKER = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"

/** A stretch of a binary with fuses in it: the marker, the layout, their number, and their states. */
function wire(states: string, layout = 1): Uint8Array {
  return Uint8Array.from([
    ...new TextEncoder().encode(`some code ${MARKER}`),
    layout,
    states.length,
    ...new TextEncoder().encode(states),
    ...new TextEncoder().encode(" more code"),
  ])
}

// In the order of the runtime: run as Node, cookie encryption, Node options, inspector arguments,
// integrity of the archive, only from the archive, a snapshot, privileges for the file protocol.
const RELEASE = "01000100"

describe("the fuses of a built app (spec 14.2)", () => {
  it("accepts a binary whose fuses are what a release build has to have", () => {
    expect(fuseProblems(wire(RELEASE), RELEASE_FUSES)).toEqual([])
    // What the other fuses are is not the app's to say.
    expect(fuseProblems(wire("00000110"), RELEASE_FUSES)).toEqual([])
    // A runtime with more fuses than these is read the same way.
    expect(fuseProblems(wire(`${RELEASE}11`), RELEASE_FUSES)).toEqual([])
  })

  it("names each fuse that is not as it has to be", () => {
    expect(fuseProblems(wire("11000100"), RELEASE_FUSES)).toEqual(["The fuse runAsNode is on, and has to be off."])
    expect(fuseProblems(wire("01100100"), RELEASE_FUSES)).toEqual([
      "The fuse enableNodeOptionsEnvironmentVariable is on, and has to be off.",
    ])
    expect(fuseProblems(wire("01010100"), RELEASE_FUSES)).toEqual([
      "The fuse enableNodeCliInspectArguments is on, and has to be off.",
    ])
    expect(fuseProblems(wire("01000000"), RELEASE_FUSES)).toEqual([
      "The fuse onlyLoadAppFromAsar is off, and has to be on.",
    ])
    expect(fuseProblems(wire("01000101"), RELEASE_FUSES)).toEqual([
      "The fuse grantFileProtocolExtraPrivileges is on, and has to be off.",
    ])
    // A runtime as it comes, with nothing set: everything that matters is wrong.
    expect(fuseProblems(wire("10110011"), RELEASE_FUSES)).toHaveLength(5)
  })

  it("does not take a fuse for set when it is missing, removed, or cannot be read", () => {
    expect(fuseProblems(wire("010001"), RELEASE_FUSES)).toEqual([
      "The fuse grantFileProtocolExtraPrivileges is missing, and has to be off.",
    ])
    expect(fuseProblems(wire("r1000100"), RELEASE_FUSES)).toEqual([
      "The fuse runAsNode is removed from the runtime, and has to be off.",
    ])
    expect(fuseProblems(wire("?1000100"), RELEASE_FUSES)).toEqual([
      "The fuse runAsNode is unreadable, and has to be off.",
    ])
    expect(fuseProblems(new TextEncoder().encode("a binary of something else"), RELEASE_FUSES)).toEqual([
      "The binary holds no fuses: their marker is not in it.",
    ])
    expect(fuseProblems(wire(RELEASE, 2), RELEASE_FUSES)).toEqual([
      "The fuses are kept in layout 2, which this check does not know.",
    ])
  })

  it("reads both sets of fuses of a binary for two kinds of processor", () => {
    const both = (first: string, second: string) => Uint8Array.from([...wire(first), ...wire(second)])
    expect(fuseProblems(both(RELEASE, RELEASE), RELEASE_FUSES)).toEqual([])
    expect(fuseProblems(both(RELEASE, "11000100"), RELEASE_FUSES)).toEqual([
      "The fuse runAsNode is on, and has to be off.",
    ])
  })
})
