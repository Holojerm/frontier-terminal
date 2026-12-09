// What a matrix cell with no price says. A lab that names no model for the class, or whose
// page lists the mapped model without a price, doesn't disclose one; Moonshot publishes prices
// in a table its page draws with scripts, which we don't run, so its price is unreadable.

import {
  EMPTY,
  NOT_LOADED,
  absent,
  type Gap,
  type GapLabel,
  type Measured,
} from '../../../core/shared/utils/empty-states'
import { money } from '../../../core/shared/utils/terminal-format'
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

/** Why one side of a priced SKU has no price: the vendor's page lists the model without it. */
export const priceSideGap = (side: 'input' | 'output', model: string): Gap =>
  absent(
    'notDisclosed',
    `The lab’s page lists no ${side} price for this model.`,
    `Why ${model} has no ${side} price`,
  )

/** The price fields a SKU's three cells are read from. */
export interface PriceSides {
  provider: string
  model_slug: string
  input_per_mtok: number | null
  cached_input_per_mtok: number | null
  output_per_mtok: number | null
}

/**
 * A SKU's three price cells, for every table that prints them. A page that lists the model
 * with no price at all says so once, where the input price would be (skuPriceGap), and the
 * other two cells are left out (null). A page that prices only one of input and output
 * states the other side as its own gap. A cached-input price is a discount most pages list
 * none of: with none listed there is none to state, so that cell is left out.
 */
export function priceCells(r: PriceSides): Record<'input' | 'cached' | 'output', Measured | null> {
  const price = (v: number): Measured => ({ value: money(v), gap: null })
  const cached = r.cached_input_per_mtok === null ? null : price(r.cached_input_per_mtok)
  if (r.input_per_mtok === null && r.output_per_mtok === null) {
    const gap: Gap = { ...skuPriceGap(r.provider), name: `Why ${r.model_slug} has no price` }
    return { input: { value: null, gap }, cached, output: null }
  }
  const side = (which: 'input' | 'output', v: number | null): Measured =>
    v === null ? { value: null, gap: priceSideGap(which, r.model_slug) } : price(v)
  return {
    input: side('input', r.input_per_mtok),
    cached,
    output: side('output', r.output_per_mtok),
  }
}

/**
 * A priced row's pair on one line, for a readout: '$3.00 / $15.00', or the one side its page
 * prices ('$0.10 in'). Null for a row with no price, which states skuPriceGap instead.
 */
export function pricePair(
  r: Pick<PriceSides, 'input_per_mtok' | 'output_per_mtok'>,
): string | null {
  const { input_per_mtok: input, output_per_mtok: output } = r
  if (input !== null && output !== null) return `${money(input)} / ${money(output)}`
  if (input !== null) return `${money(input)} in`
  return output === null ? null : `${money(output)} out`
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
