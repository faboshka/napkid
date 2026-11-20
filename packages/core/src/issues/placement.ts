import { rankBetween, spreadRanks } from "./rank"

export interface ColumnEntry {
  readonly id: number
  /** `null` for an issue without a usable rank; such issues sort first (spec 6.7). */
  readonly rank: string | null
}

export interface Placement {
  /** The rank of the issue that is placed. */
  readonly rank: string
  /** New ranks for other issues of the column. Empty unless the column had to be rebalanced. */
  readonly others: ReadonlyMap<number, string>
}

/**
 * Decides the rank of an issue that goes to `position` in a column, given the column in board order
 * without that issue (spec 8.4).
 *
 * Normally only the placed issue gets a rank, between its two neighbors. When no rank fits there (the
 * neighbors share a rank, one of them has none, or the result would be too long), the whole column gets
 * new ranks in its current order with the issue in its place.
 */
export function placeInColumn(column: readonly ColumnEntry[], position: number): Placement {
  const index = Math.max(0, Math.min(position, column.length))
  const previous = column[index - 1]
  const next = column[index]
  if (previous?.rank !== null && next?.rank !== null) {
    const rank = rankBetween(previous?.rank ?? null, next?.rank ?? null)
    if (rank !== null) {
      return { rank, others: new Map() }
    }
  }
  const ranks = spreadRanks(column.length + 1)
  const others = new Map<number, string>()
  column.forEach((entry, at) => {
    const rank = ranks[at < index ? at : at + 1] as string
    if (entry.rank !== rank) {
      others.set(entry.id, rank)
    }
  })
  return { rank: ranks[index] as string, others }
}
