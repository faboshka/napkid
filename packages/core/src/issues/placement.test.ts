import { isValidRank } from "@napkid/contracts"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { type ColumnEntry, placeInColumn } from "./placement"
import { compareRanks, spreadRanks } from "./rank"

function sorted(column: ColumnEntry[]): ColumnEntry[] {
  return [...column].sort((a, b) =>
    a.rank === null || b.rank === null
      ? a.rank === b.rank
        ? a.id - b.id
        : a.rank === null
          ? -1
          : 1
      : compareRanks(a.rank, b.rank) || a.id - b.id,
  )
}

/** Applies a placement the way the session does and returns the column in board order. */
function apply(column: ColumnEntry[], id: number, position: number): ColumnEntry[] {
  const without = sorted(column.filter((entry) => entry.id !== id))
  const placement = placeInColumn(without, position)
  const moved = without.map((entry) => ({ id: entry.id, rank: placement.others.get(entry.id) ?? entry.rank }))
  return sorted([...moved, { id, rank: placement.rank }])
}

describe("spreading ranks over a column", () => {
  it("gives distinct, ordered, valid ranks that leave room between them", () => {
    for (const count of [0, 1, 2, 61, 62, 500, 5000, 200_000]) {
      const ranks = spreadRanks(count)
      expect(ranks).toHaveLength(count)
      expect([...ranks].sort(compareRanks)).toEqual(ranks)
      expect(new Set(ranks).size).toBe(count)
      expect(ranks.every((rank) => isValidRank(rank) && !rank.endsWith("0"))).toBe(true)
    }
    expect(spreadRanks(1)).toEqual(["V"])
    expect(spreadRanks(3)).toEqual(["FV", "V", "kV"])
    expect(Math.max(...spreadRanks(2000).map((rank) => rank.length))).toBe(3)
  })
})

describe("placing an issue in a column (spec 8.4)", () => {
  const column: ColumnEntry[] = [
    { id: 1, rank: "B" },
    { id: 2, rank: "D" },
    { id: 3, rank: "F" },
  ]

  it("normally changes only the placed issue", () => {
    expect(placeInColumn(column, 1)).toEqual({ rank: "C", others: new Map() })
    expect(placeInColumn(column, 0)).toEqual({ rank: "Azz", others: new Map() })
    expect(placeInColumn(column, 3)).toEqual({ rank: "F01", others: new Map() })
    expect(placeInColumn([], 0)).toEqual({ rank: "V", others: new Map() })
    expect(placeInColumn(column, 99).rank).toBe("F01")
    expect(placeInColumn(column, -5).rank).toBe("Azz")
  })

  it("rebalances the column when two neighbors share a rank, keeping the order", () => {
    const tied: ColumnEntry[] = [
      { id: 1, rank: "B" },
      { id: 2, rank: "B" },
      { id: 3, rank: "F" },
    ]
    const placement = placeInColumn(tied, 1)
    const [first, second, third, fourth] = spreadRanks(4)
    expect(placement.rank).toBe(second)
    expect([...placement.others]).toEqual([
      [1, first],
      [2, third],
      [3, fourth],
    ])
    expect(apply(tied, 9, 1).map((entry) => entry.id)).toEqual([1, 9, 2, 3])
  })

  it("rebalances when a neighbor has no rank, and when no rank fits in front of the first", () => {
    const unranked: ColumnEntry[] = [
      { id: 5, rank: null },
      { id: 7, rank: null },
      { id: 1, rank: "V" },
    ]
    expect(apply(unranked, 9, 0).map((entry) => entry.id)).toEqual([9, 5, 7, 1])
    expect(apply(unranked, 9, 1).map((entry) => entry.id)).toEqual([5, 9, 7, 1])
    expect(apply(unranked, 9, 3).map((entry) => `${entry.id}:${entry.rank}`)).toEqual([
      "5:null",
      "7:null",
      "1:V",
      "9:V01",
    ])
    const lowest: ColumnEntry[] = [{ id: 1, rank: "0" }]
    expect(apply(lowest, 9, 0).map((entry) => entry.id)).toEqual([9, 1])
    const long: ColumnEntry[] = [
      { id: 1, rank: "a".repeat(48) },
      { id: 2, rank: `${"a".repeat(47)}b` },
    ]
    expect(apply(long, 9, 1).map((entry) => entry.id)).toEqual([1, 9, 2])
  })

  it("leaves ranks that already fit alone when it rebalances", () => {
    const even = spreadRanks(4).map((rank, index) => ({ id: index + 1, rank }))
    const tied = [...even.slice(0, 3), { id: 4, rank: even[2]?.rank ?? "" }]
    const placement = placeInColumn(tied, 3)
    expect(placement.others.size).toBeLessThanOrEqual(4)
    expect(apply(tied, 9, 3).map((entry) => entry.id)).toEqual([1, 2, 3, 9, 4])
  })

  it("P10: any sequence of moves puts each issue exactly where it was dropped", () => {
    const rank = fc.option(fc.constantFrom("0", "1", "V", "V", "a0", "zz", "B", "B0", "x".repeat(48)), { nil: null })
    fc.assert(
      fc.property(
        fc.array(rank, { maxLength: 8 }),
        fc.array(fc.tuple(fc.nat(11), fc.nat(12)), { minLength: 1, maxLength: 40 }),
        (ranks, moves) => {
          let column = sorted(ranks.map((value, index) => ({ id: index + 1, rank: value })))
          for (const [who, where] of moves) {
            const id = who + 1
            const before = column.filter((entry) => entry.id !== id).map((entry) => entry.id)
            const position = where % (before.length + 1)
            column = apply(column, id, position)
            const expected = [...before.slice(0, position), id, ...before.slice(position)]
            expect(column.map((entry) => entry.id)).toEqual(expected)
            const moved = column.find((entry) => entry.id === id)
            expect(moved?.rank !== null && isValidRank(moved?.rank ?? "")).toBe(true)
          }
        },
      ),
      { numRuns: 500 },
    )
  })
})
