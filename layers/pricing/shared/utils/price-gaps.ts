// What a matrix cell with no price says. A lab that names no model for the class, or whose
// page lists the mapped model without a price, doesn't disclose one; Moonshot publishes prices
// in a table its page draws with scripts, which we don't run, so its price is unreadable.

import { EMPTY, NOT_LOADED, type Gap, type GapLabel } from '../../../core/shared/utils/empty-states'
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

/**
 * Why a lab has no count of listed SKUs. `skus` is how many its price pages list; null or
 * undefined when the prices payload didn't load. Null when it lists at least one.
 */
export function skuCountGap(skus: number | null | undefined): Gap | null {
  if (skus === null || skus === undefined) return { title: EMPTY.notReadable, reason: NOT_LOADED }
  return skus > 0
    ? null
    : { title: EMPTY.notReadable, reason: 'No SKU read from this lab’s pages yet.' }
}

/** The gap label for a matrix cell with no price. */
export function priceGapTitle(cell: Pick<MatrixCell, 'provider' | 'row'>): GapLabel {
  return cell.row && UNREADABLE_PRICE_PAGES.includes(cell.provider)
    ? EMPTY.notReadable
    : EMPTY.notDisclosed
}

/**
 * Why a class of a lab's has no price, for every page that prints the cell: the matrix's own
 * reason (the vendor names no model for the class, or lists the model with no price) under
 * the label priceGapTitle gives. Not readable when the matrix didn't load. Null when priced.
 */
export function priceCellGap(
  cell: Pick<MatrixCell, 'provider' | 'row' | 'priced' | 'gap'> | null | undefined,
  display?: string,
): Gap | null {
  if (!cell) return { title: EMPTY.notReadable, reason: NOT_LOADED }
  if (cell.priced && cell.row) return null
  const gap: Gap = { title: priceGapTitle(cell), reason: cell.gap }
  return display ? { ...gap, name: `Why ${display} has no price here` } : gap
}

/** Why a SKU has no context window: no stored row of the model, on any page we read, states one. */
export const contextWindowGap = (model: string): Gap => ({
  title: EMPTY.notDisclosed,
  reason: 'No page we read for this model states a context window.',
  name: `Why ${model} has no context window`,
})
