// A gap in a series is a null between two values: a day, week or month with no data. Charts
// break the line there instead of drawing a zero, and say so in one line under the chart.

/** Whether `values` has a null with a value on each side of it. Leading and trailing nulls
 * are a series that starts late or stops early, not a gap. */
export function hasInteriorGap(values: readonly (number | null | undefined)[]): boolean {
  let seen = false
  let open = false
  for (const v of values) {
    if (v === null || v === undefined) {
      if (seen) open = true
    } else {
      if (open) return true
      seen = true
    }
  }
  return false
}

/** The one line a chart with a gap carries. */
export const GAP_NOTE = 'A break in a line is missing data, not zero.'
