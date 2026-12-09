// The payload behind the posted-pay panels (layers/talent/server/utils/terminal-pay.ts):
// the median midpoint of each lab's posted US salary bands per department
// cell, against the reading before. Every figure carries the URL it was read
// from and when.

export interface PayCell {
  key: string
  label: string
  median: number
  p25: number
  p75: number
  n: number
  departments: readonly string[] | null
  /**
   * The cell's median at the newest reading PAY_COMPARE_DAYS or more before this one, when
   * there is one (payComparisonDate). Null until then: the change is a gap, never a 0%.
   */
  previous: { date: string; median: number } | null
}

/** How far back the reading a pay change is measured against must be. */
export const PAY_COMPARE_DAYS = 7

/**
 * The newest stored reading date at least PAY_COMPARE_DAYS before `newest`, or null.
 * Bands move rarely, so the reading the day before mostly read as 0% on every row.
 */
export function payComparisonDate(dates: readonly string[], newest: string): string | null {
  const cutoff = new Date(Date.parse(`${newest}T00:00:00Z`) - PAY_COMPARE_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10)
  let best: string | null = null
  for (const d of dates) if (d <= cutoff && (best === null || d > best)) best = d
  return best
}

export interface PayData {
  as_of: string | null
  boards: {
    recipe_id: string
    lab: LabId
    date: string
    roles_on_board: number
    cells: PayCell[]
    source: RecipeCitation
  }[]
  caveat: string
}
