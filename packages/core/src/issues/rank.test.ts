import { isValidRank } from "@napkid/contracts"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { compareRanks, INITIAL_RANK, rankBetween } from "./rank"

const rank = fc
  .string({
    unit: fc.constantFrom(..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"),
    minLength: 1,
    maxLength: 12,
  })
  .filter(isValidRank)

describe("rank generation", () => {
  it("starts an empty column in the middle", () => {
    expect(rankBetween(null, null)).toBe(INITIAL_RANK)
  })

  it("steps in front of the first rank and behind the last one", () => {
    expect(rankBetween(null, "V")).toBe("Uzz")
    expect(rankBetween(null, "Uzz")).toBe("Uzy")
    expect(rankBetween(null, "Uz1")).toBe("Uz")
    expect(rankBetween(null, "Uz")).toBe("Uyz")
    expect(rankBetween("V", null)).toBe("V01")
    expect(rankBetween("zzz", null)).toBe("zzzV")
    expect(rankBetween(null, "001")).toBe("000V")
    expect(rankBetween(null, "a0V")).toBe("a0U")
  })

  it("halves the gap between two ranks", () => {
    expect(rankBetween("A", "C")).toBe("B")
    expect(rankBetween("A", "B")).toBe("AV")
    expect(rankBetween("AV", "B")).toBe("Ak")
    expect(rankBetween("a0", "a0V")).toBe("a0F")
    expect(rankBetween("Az", "B")).toBe("AzV")
  })

  it("returns null when no rank fits (spec 8.4)", () => {
    expect(rankBetween("A", "A")).toBeNull()
    expect(rankBetween("B", "A")).toBeNull()
    expect(rankBetween("A", "A0")).toBeNull()
    expect(rankBetween(null, "0")).toBeNull()
    expect(rankBetween(null, "000")).toBeNull()
    expect(rankBetween("not valid!", null)).toBeNull()
    expect(rankBetween(null, "")).toBeNull()
    expect(rankBetween("z".repeat(48), null)).toBeNull()
    expect(rankBetween(null, `${"0".repeat(47)}1`)).toBeNull()
  })

  it("compares by code unit, not by locale", () => {
    expect(["a", "B", "0", "Z", "b"].sort(compareRanks)).toEqual(["0", "B", "Z", "a", "b"])
    expect(compareRanks("a", "a")).toBe(0)
  })

  it("a generated rank lies strictly between its neighbors, is valid, and leaves room in front", () => {
    fc.assert(
      fc.property(fc.option(rank, { nil: null }), fc.option(rank, { nil: null }), (a, b) => {
        const [lower, upper] = a !== null && b !== null && a > b ? [b, a] : [a, b]
        const result = rankBetween(lower, upper)
        if (result === null) {
          return
        }
        expect(isValidRank(result)).toBe(true)
        expect(result.endsWith("0")).toBe(false)
        expect(lower === null || lower < result).toBe(true)
        expect(upper === null || result < upper).toBe(true)
      }),
      { numRuns: 2000 },
    )
  })

  it("stays short over thousands of insertions at the top and at the bottom of a column", () => {
    let top = INITIAL_RANK
    let bottom = INITIAL_RANK
    for (let count = 0; count < 5000; count += 1) {
      const above = rankBetween(null, top)
      const below = rankBetween(bottom, null)
      if (above === null || below === null) {
        throw new Error(`No rank after ${count} insertions`)
      }
      expect(above < top && below > bottom).toBe(true)
      top = above
      bottom = below
    }
    expect(top.length).toBeLessThanOrEqual(4)
    expect(bottom.length).toBeLessThanOrEqual(4)
  })

  it("keeps a random sequence of insertions in order", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(), { minLength: 1, maxLength: 200 }), (positions) => {
        const column: string[] = []
        for (const position of positions) {
          const index = position % (column.length + 1)
          const result = rankBetween(column[index - 1] ?? null, column[index] ?? null)
          if (result === null) {
            throw new Error("Ran out of ranks")
          }
          column.splice(index, 0, result)
        }
        expect([...column].sort(compareRanks)).toEqual(column)
        expect(new Set(column).size).toBe(column.length)
      }),
      { numRuns: 300 },
    )
  })
})
