// One quotable paragraph per SKU, built from the numbers its page already
// renders: answer engines quote a sentence, not a chart. Nothing here is a
// figure the page doesn't show beside it; a missing value drops the sentence.

const isPriced = (p: PricePoint) =>
  p.kind !== 'removed' && (p.input_per_mtok !== null || p.output_per_mtok !== null)

const samePrice = (a: PricePoint, b: PricePoint) =>
  a.input_per_mtok === b.input_per_mtok && a.output_per_mtok === b.output_per_mtok

/**
 * The removal that delisted a SKU: the first one after its last priced observation. A
 * second catalog page logging the same removal a day later doesn't move the date.
 */
export function delisting(h: PriceHistoryData): PricePoint | null {
  if (!h.removed) return null
  const last = h.points.findLast(isPriced)
  return (
    h.points.find((p) => p.kind === 'removed' && (!last || p.at > last.at)) ??
    h.points.findLast((p) => p.kind === 'removed') ??
    null
  )
}

/**
 * What a point's event reads as. A removal is "delisted" only when it delisted
 * the SKU: OpenAI dropping gpt-4.1 from its models list while its pricing page
 * still priced it is one page dropping the row, and the SKU stays on sale.
 */
export function pricePointEvent(h: PriceHistoryData, p: PricePoint): string {
  if (p.kind !== 'removed') return EVENT[p.kind]
  return p === delisting(h) ? 'delisted' : 'dropped from page'
}

const EVENT: Record<Exclude<PricePoint['kind'], 'removed'>, string> = {
  archived: 'Internet Archive',
  baseline: 'first seen',
  added: 'listed',
  modified: 'revised',
  current: 'current',
}

export function skuLede(h: PriceHistoryData): string | null {
  const priced = h.points.filter(isPriced)
  const last = priced[priced.length - 1]
  if (!last) return null
  const price = pricePhrase(last.input_per_mtok, last.output_per_mtok)
  if (!price) return null

  const lab = labName(h.provider)
  const name = `${h.model_slug}${h.tier ? ` (${h.tier})` : ''}`

  const removed = delisting(h)
  if (removed) {
    return `${lab} delisted ${name} on ${dayStamp(removed.at)}. Its last listed price was ${price}.`
  }

  // The start of the run of observations at today's price is when it took
  // effect, but only a listing or revision we saw happen dates it exactly.
  // Any other point (first seen, archived, current) only bounds it from below.
  let start = last
  for (let i = priced.length - 2; i >= 0 && samePrice(priced[i]!, last); i--) start = priced[i]!
  const since =
    start.kind === 'added' || start.kind === 'modified'
      ? `since ${dayStamp(start.at)}`
      : `since at least ${dayStamp(start.at)}`

  return `${lab} lists ${name} at ${price}. That price has held ${since}.`
}
