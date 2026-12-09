// Why a figure on /credit is absent, decided once per measure (DESIGN.md › Empty states and
// gaps). Each returns null exactly when the figure exists, and reads only what the payload
// carries: a deal's tranches, an issuer's filing counts.

import { absent, type Gap, type Measured } from '../../../core/shared/utils/empty-states'
import type {
  AtmSaleView,
  CreditDeal,
  CreditIssuerView,
  FinancingSpan,
  ObligationIssuer,
  PrivateOffering,
  RaiseIssuer,
  RaiseView,
} from '../types/credit'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * A deal's spread over Treasuries at 5 or 10 years. The spread is read from US-dollar
 * fixed-rate tranches only, so the reason is which of those the deal lacks.
 */
export function dealSpreadGap(d: CreditDeal, tenor: 5 | 10): Gap | null {
  if ((tenor === 5 ? d.spread_5y : d.spread_10y) !== null) return null
  const usd = d.tranches.filter((t) => t.currency === 'USD')
  if (!usd.length) {
    const currencies = [...new Set(d.tranches.map((t) => t.currency))].join(' and ')
    return absent(
      'noneFiled',
      `The deal sold no US-dollar notes${currencies ? `: it is in ${currencies}, priced over another benchmark` : ''}.`,
    )
  }
  if (usd.every((t) => /floating/i.test(t.label) || t.rate_type === 'floating')) {
    return absent('noneFiled', 'Floating-rate notes price over SOFR, not Treasuries.')
  }
  if (!usd.some((t) => t.rate_type === 'fixed' && t.spread_bp !== null)) {
    return absent(
      'notDisclosed',
      'The filing states no spread over Treasuries, and none could be worked out from the coupon.',
    )
  }
  return absent('noneFiled', `None of the deal’s notes matures near ${tenor} years.`)
}

/** The deal has no spread at either tenor: the summary row states it once. */
export const dealHasNoSpread = (d: CreditDeal) => d.spread_5y === null && d.spread_10y === null

/** A deal's ratings, composite or as printed. Only a term sheet prints them. */
export function dealRatingGap(d: Pick<CreditDeal, 'basis' | 'composite'>): Gap | null {
  if (d.composite !== null) return null
  return absent(
    'notDisclosed',
    d.basis === 'term-sheet'
      ? 'The term sheet prints no rating.'
      : 'A pricing release prints no rating. Only a term sheet does.',
  )
}

/** A deal's size: the US-dollar tranches that state a principal, added up. */
export function dealSizeGap(d: { principal_usd: number | null }): Gap | null {
  if (d.principal_usd !== null) return null
  return absent('notDisclosed', 'The filing states no US-dollar principal for these notes.')
}

/** The newest deal's 5-year spread less the deal before's: it needs two term sheets with one. */
export function spreadChangeGap(i: CreditIssuerView): Gap | null {
  if (i.change_5y !== null) return null
  if (i.filings === 'pricing-release') {
    return absent(
      'notCovered',
      'Its spreads are worked out from the coupon (≈). We compare stated spreads only.',
      `Why ${i.name} has no change`,
    )
  }
  const stated = i.deals.filter((d) => d.basis === 'term-sheet' && d.spread_5y !== null).length
  return absent(
    'noneFiled',
    stated === 0
      ? 'None of its term sheets we read prices notes near 5 years.'
      : 'Only one of its term sheets we read prices notes near 5 years, so there is no deal before it to compare.',
    `Why ${i.name} has no change`,
  )
}

/** The deal's 5-year spread against the median for its rating that month. */
export function marketGap(d: CreditDeal): Gap | null {
  if (d.spread_5y !== null && d.market_5y !== null) return null
  if (d.spread_5y === null) return dealSpreadGap(d, 5)
  if (d.composite === null) return dealRatingGap(d)
  if (d.basis !== 'term-sheet') {
    return absent('notCovered', 'The median is taken over term sheets. This deal has none.')
  }
  return absent(
    'noneFiled',
    'Too few term sheets at its rating were filed that month to take a median.',
  )
}

export type RaiseTotal = 'raised' | 'committed' | 'programs'

const RAISE_TOTAL: Readonly<
  Record<RaiseTotal, { key: keyof RaiseIssuer['totals']; what: string }>
> = {
  raised: { key: 'raised_usd', what: 'a sale of notes or shares in US dollars' },
  committed: { key: 'committed_usd', what: 'a loan signed' },
  programs: { key: 'programs_usd', what: 'a program with a dollar cap' },
}

/**
 * One of a company's three raise totals. Each adds up the raises read, so an empty one is
 * no filing of that kind, or filings still waiting when some are.
 */
export function raiseTotalGap(
  i: Pick<RaiseIssuer, 'name' | 'totals' | 'filings'>,
  total: RaiseTotal,
): Gap | null {
  const { key, what } = RAISE_TOTAL[total]
  if (i.totals[key] > 0) return null
  const waiting = i.filings.pending + i.filings.unread
  const name = `Why ${i.name} shows none`
  return waiting
    ? absent(
        'notReadable',
        `No filing read so far reports ${what}. ${plural(waiting, 'raise filing waits', 'raise filings wait')} to be read.`,
        name,
      )
    : absent('noneFiled', `No raise filing of its since 2024 reports ${what}.`, name)
}

/** A raise's dollar size: a program can be sized in shares alone. */
export function raiseAmountGap(r: Pick<RaiseView, 'amount' | 'shares'>): Gap | null {
  if (r.amount !== null) return null
  return absent(
    'notDisclosed',
    r.shares !== null
      ? 'The filing sizes it in shares and states no dollar cap.'
      : 'The filing states no size.',
  )
}

/** A cash-flow line the statement doesn't tag: no figure filed, which is not a filed zero. */
export function cashFlowGap(f: Pick<FinancingSpan, 'filed'>, line: 'debt' | 'equity'): Gap | null {
  if (f.filed[line]) return null
  return absent(
    'noneFiled',
    line === 'debt'
      ? 'The cash-flow statement tags no proceeds from borrowing for this period.'
      : 'The cash-flow statement tags no proceeds from share sales for this period.',
  )
}

/** The share count of an at-the-market sale, where the report gives only the proceeds. */
export function atmSharesGap(a: Pick<AtmSaleView, 'shares'>): Gap | null {
  if (a.shares !== null) return null
  return absent('notDisclosed', 'The report states the proceeds and no share count.')
}

/** A Form D's investor count. */
export function formDInvestorsGap(o: Pick<PrivateOffering, 'investors'>): Gap | null {
  if (o.investors !== null) return null
  return absent('notDisclosed', 'The notice states no investor count.')
}

/** One kind of off-balance-sheet obligation a company's filings don't state. */
export function obligationGap(
  i: Pick<ObligationIssuer, 'name' | 'filings_read' | 'filings_pending'>,
  label: string,
): Gap {
  const name = `Why ${i.name} shows no ${label.toLowerCase()}`
  if (i.filings_pending > 0) {
    return absent(
      'notReadable',
      `None of the ${i.filings_read} read states one. ${plural(i.filings_pending, 'filing waits', 'filings wait')} to be read.`,
      name,
    )
  }
  return absent(
    'noneFiled',
    `None of its ${plural(i.filings_read, '10-Q, 10-K or 20-F', '10-Qs, 10-Ks and 20-Fs')} since 2024 states one.`,
    name,
  )
}

/**
 * A cell from its resolver: the gap when there is one, else the value. Each layer keeps its
 * own copy until core's empty-states.ts holds one for all of them.
 */
export const creditMeasured = <T>(gap: Gap | null, value: () => T): Measured<T> =>
  gap ? { value: null, gap } : { value: value(), gap: null }
