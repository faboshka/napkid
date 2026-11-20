import { isValidRank, RANK_MAX_LENGTH } from "@napkid/contracts"

// Ranks are base-62 fractions written without "0." (spec 8.4). The digits are in code-unit order, so
// comparing two ranks as plain strings orders them. A rank the app generates never ends in the lowest
// digit, which keeps room in front of it.

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
const BASE = DIGITS.length
const LOWEST = DIGITS[0] as string
const STEP_WIDTH = 3

/** The rank of the first issue in an empty column. */
export const INITIAL_RANK = "V"

/** Orders issues within a column: by rank, then by ID. Never locale-aware (spec 8.4). */
export function compareRanks(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function digit(character: string | undefined): number {
  return character === undefined ? 0 : DIGITS.indexOf(character)
}

function strip(rank: string): string {
  let end = rank.length
  while (end > 0 && rank[end - 1] === LOWEST) {
    end -= 1
  }
  return rank.slice(0, end)
}

function accept(candidate: string, lower: string | null, upper: string | null): string | null {
  const fits =
    isValidRank(candidate) &&
    candidate.length <= RANK_MAX_LENGTH &&
    !candidate.endsWith(LOWEST) &&
    (lower === null || lower < candidate) &&
    (upper === null || candidate < upper)
  return fits ? candidate : null
}

/** The fraction halfway between two others. `lower` may be empty (zero); `upper` null means one. */
function midpoint(lower: string, upper: string | null): string {
  if (upper !== null) {
    let shared = 0
    while (shared < upper.length && (lower[shared] ?? LOWEST) === upper[shared]) {
      shared += 1
    }
    if (shared > 0) {
      return upper.slice(0, shared) + midpoint(lower.slice(shared), upper.slice(shared))
    }
  }
  const low = digit(lower[0])
  const high = upper === null ? BASE : digit(upper[0])
  if (high - low > 1) {
    return DIGITS[Math.floor((low + high) / 2)] as string
  }
  if (upper !== null && upper.length > 1) {
    return upper.slice(0, 1)
  }
  return (DIGITS[low] as string) + midpoint(lower.slice(1), null)
}

/** Adds `delta` (1 or -1) to a rank read as a number of `width` digits. `null` when it leaves the range. */
function step(rank: string, width: number, delta: 1 | -1): string | null {
  const digits = [...rank.padEnd(width, LOWEST)].map(digit)
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    const next = (digits[index] as number) + delta
    if (next >= 0 && next < BASE) {
      digits[index] = next
      return digits.map((value) => DIGITS[value]).join("")
    }
    digits[index] = delta === 1 ? 0 : BASE - 1
  }
  return null
}

/**
 * A rank strictly between two others; `null` for "no bound on this side". Returns `null` when no rank
 * fits: the bounds are equal or out of order, are not valid ranks, or the result would be longer than 48
 * characters. The caller then has to rebalance the column (spec 8.4).
 *
 * In front of the first rank and behind the last one, the neighbor is stepped by one unit at a fixed
 * width instead of halving the gap. New issues go to the top of a column, and halving would use up a
 * character every few insertions.
 */
export function rankBetween(lower: string | null, upper: string | null): string | null {
  if ((lower !== null && !isValidRank(lower)) || (upper !== null && !isValidRank(upper))) {
    return null
  }
  if (lower === null && upper === null) {
    return INITIAL_RANK
  }
  if (lower !== null && upper !== null) {
    return lower < upper ? accept(midpoint(strip(lower), strip(upper)), lower, upper) : null
  }
  const bound = (lower ?? upper) as string
  const stepped = step(strip(bound), Math.max(bound.length, STEP_WIDTH), lower === null ? -1 : 1)
  const candidate = stepped === null ? null : accept(strip(stepped), lower, upper)
  if (candidate !== null) {
    return candidate
  }
  return lower === null
    ? accept(midpoint("", strip(bound)), null, upper)
    : accept(midpoint(strip(bound), null), lower, null)
}

/**
 * Ranks for a whole column, in order and evenly spread, for a rebalance (spec 8.4). They are as short as
 * the number of issues allows and leave room between any two of them.
 */
export function spreadRanks(count: number): string[] {
  let width = STEP_WIDTH
  while (BASE ** width < (count + 1) * 2) {
    width += 1
  }
  const gap = Math.floor(BASE ** width / (count + 1))
  return Array.from({ length: count }, (_, index) => {
    let value = (index + 1) * gap
    let digits = ""
    for (let place = 0; place < width; place += 1) {
      digits = (DIGITS[value % BASE] as string) + digits
      value = Math.floor(value / BASE)
    }
    return strip(digits)
  })
}
