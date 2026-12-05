// The one median: shared/, so pages, the pipeline and bun scripts all take the same middle.

/** The middle value; the mean of the middle two for an even count. NaN for none. */
export function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** `middle`, or null for no values. */
export function median(values: readonly number[]): number | null {
  return values.length ? middle(values) : null
}
