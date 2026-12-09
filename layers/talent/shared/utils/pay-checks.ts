// Checks behind this layer's number invariants (layers/talent/server/invariants.ts): pure
// functions over the served payload, one line per row that breaks the rule.

import { PAY_COMPARE_DAYS } from './pay'
import type { PayData } from './pay'

type Boards = readonly Pick<PayData['boards'][number], 'lab' | 'date' | 'cells'>[]

const DAY_MS = 86_400_000
const dayOf = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)

/**
 * Pay cells where a zero stands in for a gap: a median with no roles behind it, quartiles
 * that don't hold it, or a change measured against a reading under PAY_COMPARE_DAYS old.
 * Bands move rarely, so the day before read as a 0% change on every row.
 */
export function emptyPayCells(boards: Boards): string[] {
  const out: string[] = []
  for (const b of boards) {
    for (const c of b.cells) {
      const where = `${b.lab} ${c.label}`
      if (c.n <= 0 || c.median <= 0) {
        out.push(`${where}: a median of ${c.median} from ${c.n} roles`)
      } else if (c.p25 > c.median || c.median > c.p75) {
        out.push(`${where}: median ${c.median} outside its quartiles ${c.p25} to ${c.p75}`)
      }
      if (!c.previous) continue
      const days = (dayOf(b.date) - dayOf(c.previous.date)) / DAY_MS
      if (days < PAY_COMPARE_DAYS || c.previous.median <= 0) {
        out.push(
          `${where}: change measured on ${c.previous.date} (${c.previous.median}), ${days} days before ${b.date}`,
        )
      }
    }
  }
  return out
}
