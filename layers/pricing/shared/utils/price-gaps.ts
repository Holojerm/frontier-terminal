// What a matrix cell with no price says. A lab that names no model for the class, or whose
// page lists the mapped model without a price, doesn't disclose one; Moonshot publishes prices
// in a table its page draws with scripts, which we don't run, so its price is unreadable.

import { EMPTY, type GapLabel } from '../../../core/shared/utils/empty-states'
import type { MatrixCell } from '../types/prices'

/** Labs whose price page publishes prices we can't read (layers/pricing/server/utils/terminal-classes.ts › PRICE_GAPS). */
export const UNREADABLE_PRICE_PAGES: readonly string[] = ['moonshot']

/** What a listed model with no price states where its price would be. */
export function skuPriceGap(provider: string): { title: GapLabel; reason: string } {
  return UNREADABLE_PRICE_PAGES.includes(provider)
    ? {
        title: EMPTY.notReadable,
        reason: 'The lab’s price page draws its prices with scripts, which we don’t run.',
      }
    : { title: EMPTY.notDisclosed, reason: 'The lab’s page lists this model with no price.' }
}

/** The gap label for a matrix cell with no price. */
export function priceGapTitle(cell: Pick<MatrixCell, 'provider' | 'row'>): GapLabel {
  return cell.row && UNREADABLE_PRICE_PAGES.includes(cell.provider)
    ? EMPTY.notReadable
    : EMPTY.notDisclosed
}
