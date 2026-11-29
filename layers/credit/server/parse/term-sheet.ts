// A pricing term sheet (Form FWP), from its text to one deal and its tranches. Pure: the
// same text gives the same rows. A tranche needs a principal and a maturity date to be
// read; a fixed-rate tranche's spread is taken as the document states it and checked
// against the document's own benchmark yield and yield. Nothing is filled in: a field
// the document doesn't print is null.

import { fieldHits, splitByTranche, trancheKey, type FieldHit, type FieldKey } from './fields'
import { parseRatings, type ParsedRatings } from './ratings'
import {
  basisPoints,
  cusip,
  excerpt,
  firstDate,
  firstPercent,
  lastPercent,
  money,
  yearsBetween,
} from './values'

export interface TermSheetTranche {
  label: string
  currency: string
  principal: number | null
  maturity: string
  tenor_years: number
  coupon: number | null
  rate_type: 'fixed' | 'floating' | 'convertible'
  price_to_public: number | null
  benchmark: string | null
  benchmark_kind: 'treasury' | 'other' | null
  benchmark_yield: number | null
  spread_bp: number | null
  yield: number | null
  check: 'ok' | 'mismatch' | 'unchecked'
  cusip: string | null
  quote: string
}

export interface TermSheet {
  trade_date: string
  settlement_date: string | null
  ratings: ParsedRatings
  tranches: TermSheetTranche[]
}

/** A stated spread within this many percentage points of yield less benchmark yield is `ok`. */
const CHECK_TOLERANCE = 0.03

/** Fields that belong to the whole deal, read from wherever they appear first. */
const SHARED: readonly FieldKey[] = ['trade', 'settlement', 'ratings']

type Fields = Partial<Record<FieldKey, { label: string; value: string }>>

function firstOf(hits: readonly FieldHit[]): Fields {
  const out: Fields = {}
  for (const h of hits) if (!out[h.key]) out[h.key] = { label: h.label, value: h.value }
  return out
}

/** The fields of each tranche, by layout. */
function trancheFields(hits: readonly FieldHit[]): Fields[] {
  const principals = hits.filter((h) => h.key === 'principal')
  const blocks = (ps: readonly FieldHit[], stop: number) =>
    ps.map((p, i) => {
      const end = Math.min(ps[i + 1]?.start ?? Infinity, stop)
      return firstOf(hits.filter((h) => h.start >= p.start && h.start < end))
    })
  // Each field once, every tranche inside it: split each field by the tranche names. A
  // deal-size line ("Size: $25,000,000,000") or a block of its own (a floating tranche,
  // Amazon's euro sheet of 2026-03-11) before it reads as blocks.
  const listed = principals.find((p) => splitByTranche(p.value).length >= 2)
  if (listed) {
    const earlier = principals.filter((p) => p.start < listed.start)
    // Per field: the line that names the tranches, wherever it is, and a plain line for the
    // whole deal, read after the listed principal when blocks of their own come before it.
    const keyed = new Map<FieldKey, FieldHit>()
    const plain = new Map<FieldKey, FieldHit>()
    for (const h of hits) {
      if (h.key === 'principal' || h.key === 'stop') continue
      const parts = splitByTranche(h.value)
      if (parts.length > 1 || parts[0]!.key !== '') {
        if (!keyed.has(h.key)) keyed.set(h.key, h)
      } else if (!plain.has(h.key) && (earlier.length === 0 || h.start > listed.start)) {
        plain.set(h.key, h)
      }
    }
    const split = splitByTranche(listed.value).map(({ key, value }) => {
      const out: Fields = { principal: { label: listed.label, value } }
      for (const k of new Set([...keyed.keys(), ...plain.keys()])) {
        const part = keyed.get(k) && splitByTranche(keyed.get(k)!.value).find((p) => p.key === key)
        if (part) out[k] = { label: keyed.get(k)!.label, value: part.value }
        else if (plain.get(k)) out[k] = { label: plain.get(k)!.label, value: plain.get(k)!.value }
      }
      return out
    })
    return [...blocks(earlier, listed.start), ...split]
  }
  // One block per tranche, each opening with its principal. A block with no maturity
  // (a deal-size line) reads as no tranche.
  return blocks(principals, Infinity)
}

/**
 * The deal's currency when a principal is printed bare ("2031 Notes: 1,750,000,000"): the
 * first amount with a currency on the cover ("€1,750,000,000 4.300% Senior Notes due 2031").
 */
function dealCurrency(text: string): string | null {
  return money(text.slice(0, 3000))?.currency ?? null
}

function bareAmount(
  value: string,
  currency: string | null,
): { currency: string; amount: number } | null {
  const m = /^\s*(\d{1,3}(?:,\d{3}){2,})/.exec(value)
  return m && currency ? { currency, amount: Number(m[1]!.replace(/,/g, '')) } : null
}

const FLOATING = /SOFR|EURIBOR|SONIA|€STR|ESTR|floating/i
const TREASURY = /treasury|\bUST\b|T-?note|T-?bond/i

function readTranche(
  f: Fields,
  from: string,
  dealCurrency: string | null,
): TermSheetTranche | null {
  const amount = f.principal
    ? (money(f.principal.value) ?? bareAmount(f.principal.value, dealCurrency))
    : null
  const maturity = f.maturity ? firstDate(f.maturity.value) : null
  if (!amount || !maturity || maturity <= from) return null
  const couponText = f.coupon?.value ?? ''
  const convertible = /convertible|exchangeable/i.test(`${f.principal?.value} ${couponText}`)
  const floating = !convertible && (FLOATING.test(couponText) || FLOATING.test(f.principal!.value))
  const rate_type = convertible ? 'convertible' : floating ? 'floating' : 'fixed'
  const coupon = rate_type === 'fixed' ? firstPercent(couponText) : null
  const spread_bp = rate_type === 'fixed' && f.spread ? basisPoints(f.spread.value) : null
  const benchmark_yield = f.benchmark_yield ? lastPercent(f.benchmark_yield.value) : null
  const y = f.yield ? firstPercent(f.yield.value) : null
  const benchmark = f.benchmark ? excerpt(f.benchmark.value, 80) : null
  const benchmark_kind =
    spread_bp === null
      ? null
      : TREASURY.test(f.spread!.label) || TREASURY.test(benchmark ?? '')
        ? 'treasury'
        : 'other'
  let check: TermSheetTranche['check'] = 'unchecked'
  if (spread_bp !== null && benchmark_yield !== null && y !== null) {
    check = Math.abs(benchmark_yield + spread_bp / 100 - y) <= CHECK_TOLERANCE ? 'ok' : 'mismatch'
  }
  const year = maturity.slice(0, 4)
  const label =
    rate_type === 'floating'
      ? `Floating rate notes due ${year}`
      : rate_type === 'convertible'
        ? `Convertible notes due ${year}`
        : coupon !== null
          ? `${coupon.toFixed(3)}% notes due ${year}`
          : `Notes due ${year}`
  return {
    label,
    currency: amount.currency,
    principal: amount.amount,
    maturity,
    tenor_years: Math.round(yearsBetween(from, maturity) * 100) / 100,
    coupon,
    rate_type,
    price_to_public: f.price ? firstPercent(f.price.value) : null,
    benchmark,
    benchmark_kind,
    benchmark_yield,
    spread_bp,
    yield: y,
    check,
    cusip: f.cusip ? cusip(f.cusip.value) : null,
    quote: excerpt(
      f.spread
        ? `${f.spread.label}: ${f.spread.value}`
        : `${f.coupon?.label ?? 'Coupon'}: ${couponText}`,
      140,
    ),
  }
}

/**
 * The deal in a term sheet's text (documentText of the filing). `filed` is the filing
 * date, the trade date when the document prints none. Null when no tranche can be read.
 */
export function parseTermSheet(text: string, filed: string): TermSheet | null {
  const hits = fieldHits(text)
  const shared = firstOf(hits.filter((h) => SHARED.includes(h.key)))
  const trade_date =
    (shared.trade && firstDate(shared.trade.value)) ||
    firstDate(
      /(?:Free Writing Prospectus dated|Term Sheet dated|Pricing Term Sheet)\s+[^.]{0,40}/i.exec(
        text,
      )?.[0] ?? '',
    ) ||
    filed
  const settlement_date = (shared.settlement && firstDate(shared.settlement.value)) || null
  const from = settlement_date ?? trade_date
  const tranches = trancheFields(hits)
    .map((f) => readTranche(f, from, dealCurrency(text)))
    .filter((t): t is TermSheetTranche => t !== null)
  if (tranches.length === 0) return null
  // The same tranche printed twice (a cover table and a block) is one tranche.
  const unique = new Map<string, TermSheetTranche>()
  for (const t of tranches) {
    const k = `${t.cusip ?? ''}|${t.maturity}|${t.coupon}|${t.principal}|${t.rate_type}`
    if (!unique.has(k)) unique.set(k, t)
  }
  const ratings = shared.ratings
    ? parseRatings(`${shared.ratings.label}: ${shared.ratings.value}`)
    : parseRatings(null)
  return { trade_date, settlement_date, ratings, tranches: [...unique.values()] }
}

export { trancheKey }
