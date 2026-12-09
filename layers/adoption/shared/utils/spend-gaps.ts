// Why implied spend is absent, for the spend share table, its per-model join and the month
// so far. A lab below OpenRouter's top-50 cut has no tokens to price (below-cut.ts). A lab
// with tokens and none priced is left out of the dollar share for the reason the payload's
// `excluded` list gives. A ranked model has no spend when it is a free variant, matches no
// catalog SKU, or matches one the vendor lists with no price.

import { absent, type Gap } from '../../../core/shared/utils/empty-states'
import type { SpendData, SpendModel } from '../types/spend'
import { BELOW_CUT_REASON } from './below-cut'

const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`

/** Why a lab has no implied spend in a window. Null when some of its tokens are priced. */
export function spendGap(
  p: { provider: string; display: string; tokens: number; priced_tokens: number },
  excluded: SpendData['excluded'],
): Gap | null {
  if (p.priced_tokens > 0) return null
  const name = `Why ${p.display} has no implied spend`
  if (p.tokens === 0) return absent('notDisclosed', BELOW_CUT_REASON, name)
  const why = excluded.find((e) => e.provider === p.provider)?.reason
  return absent(
    UNREADABLE_PRICE_PAGES.includes(p.provider) ? 'notReadable' : 'notDisclosed',
    why ? sentence(why) : 'None of its ranked models matched a priced SKU.',
    name,
  )
}

/** Why a ranked model has no list price and no implied spend. Null when it matched a priced SKU. */
export function spendModelGap(
  m: Pick<SpendModel, 'reason' | 'model_permaslug'>,
  provider: string,
): Gap | null {
  if (!m.reason) return null
  const name = `Why ${m.model_permaslug} has no implied spend`
  if (m.reason === 'unpriced') return { ...skuPriceGap(provider), name }
  return absent(
    'notCovered',
    m.reason === 'free'
      ? 'OpenRouter serves this variant free, so we count no spend for it.'
      : 'No SKU in our price catalog matches this model.',
    name,
  )
}

/** Why a side of a matched SKU's price is absent: the vendor's page lists the model without it. */
export const spendPriceSideGap = (side: 'input' | 'output', model: string): Gap =>
  absent(
    'notDisclosed',
    `The lab’s page lists no ${side} price for this model.`,
    `Why ${model} has no ${side} price`,
  )
