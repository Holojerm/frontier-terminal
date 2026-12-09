// The capital-raises parsers: what a filing the SEC requires says a company raised. Two
// kinds of document, both found in the company's own EDGAR submissions feed (raises.ts):
//
//   - A current report (8-K) with Item 2.03 (a direct financial obligation) or 3.02 (an
//     unregistered sale of equity): the closing of notes sold under Rule 144A, straight or
//     convertible, a loan or credit agreement, or shares sold privately. Notes close here
//     whether or not the company filed a pricing release (CoreWeave's June 2026 notes).
//   - A prospectus supplement (424B2, 424B3, 424B4, 424B5, 424B7): a registered offering of
//     common stock (with any warrants), convertible notes, mandatory convertible or other
//     preferred stock, or an at-the-market program. Only the cover and summary are read
//     (the first PROSPECTUS_TEXT characters), where the terms are printed.
//
// Every document ends in one verdict: read (a raise or a straight note in it), not-a-raise
// (with a reason: a preliminary supplement, a resale, a guarantee), or unread (none of the
// shapes below matched), which the record lists so a missed shape shows up rather than
// vanishing. Straight notes are returned apart, for debt_offerings, where their spread is
// read; everything else is a RaiseTerms row for capital_raises.

import { CLOSED, parsePricingRelease, PRICED, readNotes, type ReleaseNote } from './pricing-release'
import type { RaiseInstrument } from '../../shared/utils/credit-raises'
import { excerpt, firstDate, isoDate, money } from './values'

/** The characters of a prospectus supplement's text the parser reads: cover and summary. */
export const PROSPECTUS_TEXT = 30_000

export type { RaiseInstrument }

export type RaiseClass = 'debt' | 'hybrid' | 'equity'

/** Debt owes it back, hybrid may turn into shares, equity is shares sold. */
export const RAISE_CLASS: Readonly<Record<RaiseInstrument | 'notes', RaiseClass>> = {
  notes: 'debt',
  loan: 'debt',
  'convertible-notes': 'hybrid',
  'mandatory-convertible': 'hybrid',
  preferred: 'hybrid',
  'common-stock': 'equity',
  'private-placement': 'equity',
  'atm-program': 'equity',
}

/**
 * What `amount` measures: principal (notes), gross-proceeds (shares or preferred sold at a
 * stated price), commitment (a loan facility, drawn or not) or program-size (the most an
 * at-the-market program may sell; nothing is sold on the day).
 */
export type AmountBasis = 'principal' | 'gross-proceeds' | 'commitment' | 'program-size'

export interface RaiseTerms {
  instrument: RaiseInstrument
  /**
   * priced (a prospectus or pricing release), closed (an 8-K closing), signed (a loan, or a
   * private sale agreed and not yet closed), program.
   */
  event: 'priced' | 'closed' | 'signed' | 'program'
  /** The day the document gives for the event. */
  date: string
  currency: string
  amount: number | null
  amount_basis: AmountBasis
  /** Shares, depositary shares or pre-funded warrants sold, or an ATM program's cap in shares. */
  shares: number | null
  /** The price per share or per depositary share. */
  price: number | null
  /** The last sale price the document states, and its day. */
  reference_price: number | null
  reference_date: string | null
  /** A note's coupon or a preferred's dividend rate, percent. */
  coupon: number | null
  /** A note's maturity, or a mandatory convertible's mandatory conversion date. */
  maturity: string | null
  conversion_price: number | null
  /** The conversion premium over the reference price, percent, as the document states it. */
  conversion_premium_pct: number | null
  warrants: number | null
  warrant_strike: number | null
  warrant_expiry: string | null
  label: string
  quote: string
}

export type Verdict = 'read' | 'not-a-raise' | 'unread'

export interface RaiseRead {
  verdict: Verdict
  /** The reason for not-a-raise or unread; null for read. */
  detail: string | null
  /** Straight notes closed (8-K only), for debt_offerings. */
  notes: ReleaseNote[]
  raises: RaiseTerms[]
}

const blank = {
  shares: null,
  price: null,
  reference_price: null,
  reference_date: null,
  coupon: null,
  maturity: null,
  conversion_price: null,
  conversion_premium_pct: null,
  warrants: null,
  warrant_strike: null,
  warrant_expiry: null,
} as const

const num = (s: string | undefined): number | null => {
  if (!s) return null
  const v = Number(s.replace(/,/g, ''))
  return Number.isFinite(v) ? v : null
}

const DATE_RE = /([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/
const dateIn = (s: string | undefined): string | null => {
  const m = s ? DATE_RE.exec(s) : null
  return m ? isoDate(m[1]!, m[2]!, m[3]!) : null
}

/** The sentence around an index: from the full stop before it to the one after. */
function sentenceAround(text: string, at: number, end = at): string {
  return text.slice(sentenceStart(text, at), sentenceEnd(text, end)).trim()
}

/** A full stop that ends a name, not a sentence: "CoreWeave, Inc. (the", "U.S. Bank", "N.A. as". */
const ABBREVIATION = /(?:\b(?:Inc|Corp|Co|Ltd|No|Nos|Mr|Ms|Dr|Jr|Sr)|\b[A-Z](?:\.[A-Z])*)$/

function sentenceStart(text: string, at: number): number {
  let i = text.lastIndexOf('. ', at)
  while (i >= 0 && ABBREVIATION.test(text.slice(Math.max(0, i - 12), i))) {
    i = i > 0 ? text.lastIndexOf('. ', i - 1) : -1
  }
  return i + 1
}

function sentenceEnd(text: string, end: number): number {
  let i = text.indexOf('. ', end)
  while (i >= 0 && ABBREVIATION.test(text.slice(Math.max(0, i - 12), i))) {
    i = text.indexOf('. ', i + 1)
  }
  return i < 0 ? text.length : i + 1
}

/**
 * The last sale price a document states before an offering, and its day: "On December 4,
 * 2026, the last reported sale price of our Class A common stock … was $47.94 per share",
 * or "The last reported sale price of our common stock on October 30, 2026, … was $130.67".
 */
export function referencePrice(text: string): { price: number; date: string | null } | null {
  const at = text.search(/last reported sale price/i)
  if (at < 0) return null
  const s = sentenceAround(text, at)
  const price = [
    ...s.matchAll(
      /\$\s?(\d{1,6}(?:,\d{3})*(?:\.\d+)?)\s+per\s+(?:share|ordinary share|Class A share)/gi,
    ),
  ].at(-1)
  return price ? { price: num(price[1])!, date: dateIn(s) } : null
}

/** A convertible's conversion price and premium, where the document states one series' terms. */
export function conversionTerms(text: string): {
  conversion_price: number | null
  conversion_premium_pct: number | null
} {
  const prices = [
    ...text.matchAll(/conversion price of approximately \$\s?(\d{1,6}(?:,\d{3})*(?:\.\d+)?)/gi),
  ].map((m) => num(m[1]))
  const premiums = [
    ...text.matchAll(
      /premium of approximately (\d{1,3}(?:\.\d+)?)%\s+(?:over|to|above)\s+the\s+last reported sale price/gi,
    ),
  ].map((m) => num(m[1]))
  const one = <T>(xs: T[]) => (new Set(xs).size === 1 ? xs[0]! : null)
  return { conversion_price: one(prices), conversion_premium_pct: one(premiums) }
}

const noteRaise = (
  n: ReleaseNote,
  event: 'priced' | 'closed',
  date: string,
  terms: ReturnType<typeof conversionTerms>,
): RaiseTerms => ({
  ...blank,
  instrument: 'convertible-notes',
  event,
  date,
  currency: n.currency,
  amount: n.principal,
  amount_basis: 'principal',
  coupon: n.coupon,
  maturity: n.maturity,
  ...terms,
  label: n.label,
  quote: n.quote,
})

/** The convertible notes a pricing release prices, as raises (ingest.ts). */
export function releaseRaises(
  text: string,
  trade_date: string,
  convertible_notes: readonly ReleaseNote[],
): RaiseTerms[] {
  const terms =
    convertible_notes.length === 1
      ? conversionTerms(text)
      : { conversion_price: null, conversion_premium_pct: null }
  const ref = convertible_notes.length === 1 ? referencePrice(text) : null
  return convertible_notes.map((n) => ({
    ...noteRaise(n, 'priced', trade_date, terms),
    reference_price: ref?.price ?? null,
    reference_date: ref?.date ?? null,
  }))
}

// ─────────────────────────────────────────────
// Current reports (8-K, Items 2.03 and 3.02)
// ─────────────────────────────────────────────

/** "The aggregate principal amount of notes sold in the offering was $1.59 billion." */
const SOLD_WAS =
  /aggregate principal amount of (?:the )?notes (?:sold|issued)[^.]{0,60}? was ((?:U\.?S\.?\s?)?\$|€|£)\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(million|billion)?/i
/** "completed its previously announced private offering of 7.000% Senior Secured Notes due 2031" */
const OFFERING_OF =
  /offering(?:\s+by\s+[^()]{1,60}?)?(?:\s+\([^)]{0,40}\))?\s+of (?:its |their )?(\d{1,2}(?:\.\d{1,3})?)%\s+((?:[A-Za-z-]+\s+){0,4}?)notes\s+due\s+(\d{4})/i

/** Notes whose size the closing states after the coupon (Applied Digital's campus notes). */
function soldWasNotes(text: string, date: string): ReleaseNote[] {
  const off = OFFERING_OF.exec(text)
  const was = SOLD_WAS.exec(text)
  if (!off || !was || !CLOSED.test(sentenceAround(text, off.index))) return []
  const amount = money(`${was[1]}${was[2]} ${was[3] ?? ''}`)
  if (!amount) return []
  const stated = /\bwill mature on ([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/.exec(text)
  const maturity =
    stated && stated[3] === off[3] ? isoDate(stated[1]!, stated[2]!, stated[3]!) : `${off[3]}-07-01`
  if (!maturity || maturity <= date) return []
  const coupon = Number(off[1])
  const label = `${coupon.toFixed(3)}% notes due ${off[3]}`
  const price = /\bat a price equal to (\d{2,3}(?:\.\d+)?)%/i.exec(text)
  return [
    {
      label: /convertible/i.test(off[2] ?? '')
        ? `${off[1]}% convertible notes due ${off[3]}`
        : label,
      currency: amount.currency,
      principal: amount.amount,
      coupon,
      maturity,
      maturity_precision: stated?.[3] === off[3] ? 'day' : 'year',
      tenor_years:
        Math.round(
          ((Date.parse(`${maturity}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) /
            (365.25 * 86_400_000)) *
            100,
        ) / 100,
      price_to_public: price ? Number(price[1]) : null,
      add_on: false,
      quote: excerpt(`${sentenceAround(text, off.index)} ${sentenceAround(text, was.index)}`, 240),
    },
  ]
}

/**
 * Whether the sentence at `at` recites a financing from before the report: "As previously
 * disclosed, on May 7, 2026, the Company entered into …", "The Company had previously issued
 * convertible notes …", or one dated more than SAME_DEAL_DAYS before the report's own day.
 */
export function isRecital(text: string, at: number, date: string, end = at + 40): boolean {
  const from = sentenceStart(text, at)
  const lead = text.slice(from, Math.max(end, at + 40))
  if (
    /\b(?:as previously (?:disclosed|reported|announced)|had (?:previously )?(?:entered into|issued|sold)|previously (?:entered into|issued|sold)|(?:the|its|our) existing (?:[\w-]+\s+){0,2}?(?:credit|loan|notes?|facilit))/i.test(
      lead,
    ) ||
    /\bExisting [A-Z]/.test(text.slice(from, Math.max(end, at + 60)))
  ) {
    return true
  }
  const stated = dateIn(sentenceAround(text, at))
  return stated !== null && Date.parse(date) - Date.parse(stated) > RECITAL_DAYS * 86_400_000
}

/** A financing dated more than this before the report's own day is a recital, not news. */
const RECITAL_DAYS = 45

/** How far past "entered into" a loan's size is looked for: the agreement and the sentence after. */
const LOAN_WINDOW = 1_000

const AMOUNT = /((?:U\.?S\.?\s?)?\$|€|£)\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(million|billion)?/gi

/**
 * Whether an amount is an accordion: commitments the company may ask for later, which no
 * lender has made ("an accordion feature that allows the Company to request an increase in
 * commitments … by up to an additional $500.0 million"). Read in the amount's own sentence.
 */
function isAccordion(span: string, at: number, end: number): boolean {
  const from = Math.max(span.lastIndexOf('. ', at) + 1, at - 240)
  const before = span.slice(from, at)
  const after = span.slice(end, end + 60)
  return (
    /\b(?:accordion|uncommitted)\b/i.test(before) ||
    /\b(?:may|option to|right to|request|permits?|allows?|ability to)\b[^.]{0,160}\b(?:increase[ds]?|incremental|additional)\b[^.]{0,120}$/i.test(
      before,
    ) ||
    /\bincreased?\s+(?:[^.$]{0,60}\s)?by\s+(?:up to\s+)?(?:an additional\s+)?(?:amount of\s+)?(?:approximately\s+)?$/i.test(
      before,
    ) ||
    /^\s*(?:[\w-]+\s+){0,3}?(?:accordion|uncommitted incremental)\b/i.test(after)
  )
}

/** Each facility a window sizes, in one currency: their sum and their kinds. */
function facilities(span: string): { total: number; currency: string; kinds: string[] } | null {
  let total = 0
  let currency: string | null = null
  const kinds: string[] = []
  for (const m of span.matchAll(AMOUNT)) {
    const around = span.slice(Math.max(0, m.index - 140), m.index + m[0].length + 90)
    const after = span.slice(m.index + m[0].length, m.index + m[0].length + 90)
    const kind =
      /^\s*(?:[\w-]+\s+){0,5}?(delayed draw term loan|term loan|revolving credit|bridge|loan)\s+(?:credit\s+)?facilit/i.exec(
        after,
      )?.[1] ??
      /^\s*of\s+(term loan|revolving loan|delayed draw term loan|loan)s\b/i.exec(after)?.[1] ??
      /(delayed[- ]draw (?:bridge )?term loan|term loan|revolving credit|bridge|loan)\s+(?:credit\s+)?facilit[^$]{0,80}$/i.exec(
        span.slice(Math.max(0, m.index - 140), m.index),
      )?.[1] ??
      (/\b(?:Promissory Note|principal amount of|a loan of|principal sum of|borrowings? of(?: up to)?)\b/i.test(
        around,
      ) && !/letter of credit/i.test(around)
        ? 'loan'
        : null)
    if (!kind || /letter of credit|sublimit/i.test(after.slice(0, 40))) continue
    // A part of a facility already counted: "The final $40 Million of the Subsequent Tranche".
    const before = span.slice(Math.max(0, m.index - 30), m.index)
    if (/\b(?:final|remaining|first|of which|including an?|sublimit of)\s*$/i.test(before)) continue
    if (isAccordion(span, m.index, m.index + m[0].length)) continue
    const amount = money(m[0])
    if (!amount) continue
    if (currency && amount.currency !== currency) continue
    currency = amount.currency
    total += amount.amount
    kinds.push(kind.toLowerCase().replace(/-/g, ' '))
  }
  return currency && total > 0 ? { total, currency, kinds } : null
}

/**
 * A loan or credit facility the company entered into: the sentence that says so and the one
 * after it, each facility's size where the words around it name a loan facility (a letter
 * of credit facility is credit support, not money lent, and is left out). An amendment or
 * an incremental facility is not read: its sentence restates sizes already counted. Nor is
 * a recital of an older agreement (isRecital): the first agreement the report entered into
 * now is the one read.
 */
function loanRaise(text: string, date: string): RaiseTerms | null {
  const all = [
    ...text.matchAll(
      /entered into (?:an?|the|that certain|certain)\s+((?:[\w-]+\s+){0,4}?(?:credit(?: and guaranty)? agreement|loan(?: and security)? agreement|financing agreements?|promissory note|loan facility|term loan))/gi,
    ),
  ]
  const entered = all.find((m) => !isRecital(text, m.index, date))
  if (!entered) return null
  // Past a recital, the report's first date is the older agreement's: take the new one's.
  const signed = entered === all[0] ? date : (dateIn(sentenceAround(text, entered.index)) ?? date)
  if (/amend|incremental|joinder|restated/i.test(entered[1]!)) return null
  // A window, not sentences: agents' names ("U.S. Bank Trust Company") break a sentence split.
  // When it holds no facility's size, it opens again where the agreement's terms do, past a
  // list of agents and arrangers that can run longer than the window (Equinix's).
  const lead = text.slice(entered.index, entered.index + 4 * LOAN_WINDOW)
  const terms = lead.search(
    /\b(?:provides? (?:for|the Company with)|(?:is )?comprised of|consisting of)\b/i,
  )
  let span = lead.slice(0, LOAN_WINDOW)
  let found = facilities(span)
  if (!found && terms > LOAN_WINDOW / 2) {
    span = lead.slice(terms, terms + LOAN_WINDOW)
    found = facilities(span)
  }
  if (!found) return null
  let { total } = found
  const { currency, kinds } = found
  const stated =
    /aggregate (?:financing|commitments?) of (?:approximately |up to )?((?:U\.?S\.?\s?)?\$\s?[\d,.]+\s*(?:million|billion)?)/i.exec(
      span,
    )
  const whole = stated ? money(stated[1]!) : null
  if (whole && whole.currency === currency && whole.amount >= total) total = whole.amount
  const facility = [...new Set(kinds)].join(' and ')
  return {
    ...blank,
    instrument: 'loan',
    event: 'signed',
    date: signed,
    currency,
    amount: total,
    amount_basis: 'commitment',
    label: `${facility} facility`,
    quote: excerpt(span, 300),
  }
}

/**
 * Shares sold privately under a purchase agreement (Item 3.02): NVIDIA's CoreWeave shares,
 * SoftBank's Cipher shares, a campus subsidiary's preferred units (Applied Digital's to
 * Macquarie), convertible preferred placed with one fund. Shares sold by holders in the same
 * deal are not the company's money and are not counted.
 */
function placementRaise(text: string, date: string): RaiseTerms | null {
  if (!/\bprivate placement\b|\b4\(a\)\(2\)|\bRegulation [DS]\b/i.test(text)) return null
  // The first sentence that sizes the sale: an earlier one may name the shares without a price.
  for (const sale of text.matchAll(SALE)) {
    if (isRecital(text, sale.index, date)) continue
    const read = placementAt(text, sale, date)
    if (read) return read
  }
  return null
}

const SALE =
  /(?:issuance and sale of|issued and sold|sold|issue and sell|agreed to issue|private placement (?:\([^)]{0,40}\)\s+)?of)(?:\s+to\s+[^,.\d]{1,60}?,?)?\s+(?:an aggregate of\s+)?(?:approximately\s+)?([\d,]{4,})\s+(?:newly issued\s+)?(shares of (?:the Company[’']s |its |our )?(?:Class [A-Z] )?(?:common stock|Common Stock|ordinary shares)|shares of (?:the Company[’']s |its |our )?Series [A-Z]\w* (?:Convertible )?Preferred Stock|Preferred Units)/gi

function placementAt(text: string, sale: RegExpMatchArray, date: string): RaiseTerms | null {
  const s = sentenceAround(text, sale.index!)
  // The price and the total may come in the sentence after ("The transaction closed on
  // August 30, 2024, for total gross proceeds of …").
  const span = text.slice(text.indexOf(s), text.indexOf(s) + s.length + 400)
  const shares = num(sale[1])
  const price = num(
    /\b(?:price (?:per (?:share|Preferred Unit|unit) )?of \$\s?([\d,]+(?:\.\d+)?)(?: per share)?|per share (?:purchase )?price of \$\s?([\d,]+(?:\.\d+)?)|at \$\s?([\d,]+(?:\.\d+)?) per share)/i
      .exec(span)
      ?.slice(1)
      .find(Boolean),
  )
  const total =
    /(?:aggregate (?:purchase|offering) price|(?:total )?gross (?:proceeds|transaction amount)) of (?:approximately )?((?:U\.?S\.?\s?)?\$\s?[\d,.]+\s*(?:million|billion)?)/i.exec(
      span,
    )
  const amount = total ? money(total[1]!) : null
  const gross = amount?.amount ?? (shares && price ? Math.round(shares * price * 100) / 100 : null)
  if (!gross) return null
  const preferred = /preferred/i.test(sale[2]!)
  const what = preferred
    ? /Preferred Units/i.test(sale[2]!)
      ? 'preferred units'
      : `${/Series ([A-Z]\w*)/.exec(sale[2]!)?.[0] ?? ''} preferred shares`.trim()
    : `${/Class [A-Z]/i.exec(sale[2]!)?.[0]?.replace(/^class/i, 'class') ?? ''} shares`.trim()
  const closed = placementClosed(sale[0], span)
  return {
    ...blank,
    instrument: preferred ? 'preferred' : 'private-placement',
    event: closed ? 'closed' : 'signed',
    date: dateIn(s) ?? date,
    currency: amount?.currency ?? 'USD',
    amount: gross,
    amount_basis: 'gross-proceeds',
    shares,
    price,
    label:
      `${shares?.toLocaleString('en-US') ?? ''} ${what}${closed ? ' sold privately' : ', privately'}`.trim(),
    quote: excerpt(s, 300),
  }
}

/**
 * Whether a private sale has closed, or was only agreed: "agreed to issue", "will issue and
 * sell" and "is expected to close" are a signing, whose closing 8-K follows; "completed the
 * issuance and sale", "issued and sold" and "the Private Placement closed" are the money in.
 */
function placementClosed(verb: string, span: string): boolean {
  if (
    /\b(?:expected to (?:close|be consummated)|will (?:close|issue|sell)|subject to (?:the )?(?:satisfaction of )?(?:customary )?closing)\b/i.test(
      span,
    )
  ) {
    return /\b(?:completed|consummated|closed on)\b/i.test(span)
  }
  if (/^(?:issued and sold|sold)\b/i.test(verb)) return true
  return /\b(?:completed|consummated|closed)\b/i.test(span)
}

const MONEY = String.raw`((?:U\.?S\.?\s?)?\$|€|£)\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(million|billion)?`

/**
 * New money added to an existing facility: "The Fifth Amendment adds an incremental $3.0
 * billion tranche of delayed draw term loans", "to increase the term loan commitments
 * thereunder by $500.0 million". Only the increment is read, never the facility's new total.
 */
function incrementalLoan(text: string, date: string): RaiseTerms | null {
  const m =
    new RegExp(
      String.raw`\b(?:adds?|provid(?:es|ing) for)\s+an?\s+(?:new\s+)?(?:incremental|additional)\s+${MONEY}\s+(?:tranche\s+of\s+)?((?:[\w-]+\s+){0,3}?(?:term loans?|revolving (?:credit )?commitments?|commitments?|loans?))`,
      'i',
    ).exec(text) ??
    new RegExp(
      String.raw`\bincrease (?:the |its )?((?:aggregate )?(?:[\w-]+\s+){0,3}?(?:term loan |revolving )?commitments?)\b[^.$]{0,40}?\bby\s+${MONEY}`,
      'i',
    ).exec(text)
  if (!m) return null
  const [kind, sym, digits, scale] =
    m[1]!.startsWith('$') || /^[€£U]/.test(m[1]!)
      ? [m[4]!, m[1]!, m[2]!, m[3]]
      : [m[1]!, m[2]!, m[3]!, m[4]]
  const amount = money(`${sym}${digits} ${scale ?? ''}`)
  if (!amount) return null
  const facility = kind
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/\bcommitments?\b/, '')
    .replace(/s?\s*$/, '')
    .trim()
  return {
    ...blank,
    instrument: 'loan',
    event: 'signed',
    date,
    currency: amount.currency,
    amount: amount.amount,
    amount_basis: 'commitment',
    label: `incremental ${facility || 'loan'} commitment`,
    quote: excerpt(sentenceAround(text, m.index), 300),
  }
}

/**
 * A convertible note sold to one investor under a purchase agreement (Hut 8's note to
 * Coatue, Applied Digital's prepaid advances): its principal, and its rate and maturity
 * where stated.
 */
function privateConvertible(text: string, date: string): RaiseTerms | null {
  const m = [
    ...text.matchAll(
      new RegExp(
        String.raw`\bconvertible (?:senior |unsecured |secured )*(?:promissory )?notes?\b[\s\S]{0,260}?\bprincipal amount of\s+${MONEY}`,
        'gi',
      ),
    ),
  ].find((x) => !isRecital(text, x.index, date, x.index + x[0].length))
  if (!m) return null
  const amount = money(`${m[1]}${m[2]} ${m[3] ?? ''}`)
  if (!amount) return null
  const span = text.slice(m.index, m.index + 1_500)
  const rate =
    /\b(?:bears?|accrues?) interest at (?:a rate of |the rate of )?(\d{1,2}(?:\.\d{1,3})?)%/i.exec(
      span,
    )
  const due = /\bmatur(?:es|e|ity date)[^.]{0,40}?\b([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/.exec(
    span,
  )
  const maturity = due ? isoDate(due[1]!, due[2]!, due[3]!) : null
  const coupon = rate ? Number(rate[1]) : null
  return {
    ...blank,
    instrument: 'convertible-notes',
    event: 'closed',
    date,
    currency: amount.currency,
    amount: amount.amount,
    amount_basis: 'principal',
    coupon,
    maturity,
    ...conversionTerms(span),
    label: `${coupon != null ? `${coupon}% ` : ''}convertible note${maturity ? ` due ${maturity.slice(0, 4)}` : ''}, sold privately`,
    quote: excerpt(sentenceAround(text, m.index, m.index + m[0].length), 300),
  }
}

/**
 * Why an 8-K with Item 2.03 or 3.02 raised no money, where its words say so. Checked only
 * once nothing was read, in this order.
 */
const NOT_A_RAISE: readonly [RegExp, string][] = [
  [
    /\bresidual value (?:guarant|support)|\(the “Backstop”\)|\bentered into (?:a|an) (?:Guarantee|guaranty|Guaranty)\b/,
    'a guarantee or backstop of another party’s obligations',
  ],
  [
    /\b(?:issued|issue) (?:to [^.]{1,80}? )?an? (?:performance-based )?warrants?\b|\bissued to [^.]{1,80}? an? (?:performance-based )?warrant\b/i,
    'a warrant issued under a commercial agreement: no cash comes in unless it is exercised',
  ],
  [
    /\b(?:Debt Repayment Agreement|in (?:full )?satisfaction of|to repay)\b[^.]{0,200}\bshares\b|\bshares\b[^.]{0,200}\b(?:Debt Repayment Agreement|to repay)\b/i,
    'shares issued to repay a loan',
  ],
  [
    /\b(?:the (?:closing of the )?Acquisition|Merger Agreement|Stock Purchase Agreement|Closing Stock Consideration|to acquire)\b/,
    'shares issued as payment in an acquisition',
  ],
]

/**
 * An 8-K with Item 2.03 or 3.02. Straight notes closed go to `notes`; convertible notes, a
 * loan, or a private placement to `raises`. `items` is the feed's item list for the filing.
 */
export function parseCurrentReport(text: string, filed: string): RaiseRead {
  const start = Math.max(0, text.search(/Item\s+1\.01|Item\s+2\.03|Item\s+3\.02/i))
  const body = text.slice(start)
  const date = firstDate(body.slice(0, 600)) ?? filed
  const { notes, convertible_notes } = readNotes(body, date, CLOSED)
  const extra = notes.length + convertible_notes.length === 0 ? soldWasNotes(body, date) : []
  // A registered or 144A note under $10 million is a typo in the filing (CoreWeave's April
  // 2026 closing says "$1,750,000" for its $1.75 billion notes): not read, rather than guessed.
  const straight = [...notes, ...extra.filter((n) => !/convertible/.test(n.label))].filter(
    (n) => n.principal >= 10_000_000,
  )
  const converts = [...convertible_notes, ...extra.filter((n) => /convertible/.test(n.label))]
  const terms =
    converts.length === 1
      ? conversionTerms(body)
      : { conversion_price: null, conversion_premium_pct: null }
  const ref = converts.length === 1 ? referencePrice(body) : null
  const raises: RaiseTerms[] = converts.map((n) => ({
    ...noteRaise(n, 'closed', date, terms),
    reference_price: ref?.price ?? null,
    reference_date: ref?.date ?? null,
  }))
  if (straight.length === 0 && raises.length === 0) {
    const loan =
      loanRaise(body, date) ?? incrementalLoan(body, date) ?? privateConvertible(body, date)
    if (loan) raises.push(loan)
  }
  const placement = placementRaise(body, date)
  if (placement) raises.push(placement)
  if (straight.length || raises.length) {
    return { verdict: 'read', detail: null, notes: straight, raises }
  }
  const lead = body.slice(0, 2_000)
  const why = NOT_A_RAISE.find(([re]) => re.test(lead))?.[1]
  if (why) return { verdict: 'not-a-raise', detail: why, notes: [], raises: [] }
  if (
    /\bentered into (?:an? |the )?(?:[\w-]+\s+){0,3}?(?:amendment|amended and restated)\b|\bamends?\b[^.]{0,120}\b(?:credit|loan) agreement/i.test(
      lead,
    )
  ) {
    return {
      verdict: 'unread',
      detail: 'an amendment to an existing agreement, with no new commitment the reader can size',
      notes: [],
      raises: [],
    }
  }
  return {
    verdict: 'unread',
    detail:
      'no notes closed, loan entered into or shares sold privately in a shape the reader knows',
    notes: [],
    raises: [],
  }
}

// ─────────────────────────────────────────────
// Reports of foreign private issuers (6-K)
// ─────────────────────────────────────────────

/** Words a 6-K's headline uses when it reports money raised; one without any reports something else. */
const FINANCING_WORDS =
  /\b(?:notes|debentures|offering|private placement|financing|facility|credit agreement|loan|raises)\b/i

/** A 6-K that furnishes a quarter's or half-year's results and statements (Nebius's EX-99.1 and 99.2). */
const QUARTERLY_REPORT =
  /\b(?:Operating and Financial Review|Management[’']s Discussion and Analysis|(?:Interim|Unaudited) (?:Condensed )?(?:Consolidated )?Financial Statements)\b/i

const AMOUNT_TEXT = String.raw`((?:U\.?S\.?\s?)?\$|€|£)\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(million|billion)?`

/**
 * Convertible notes a release sizes by series, priced ("$3.0 billion aggregate original
 * principal amount of 0.50% convertible notes due 2030 (the “2030 Notes”)") or closed ("the
 * aggregate original principal amount of the 2030 Notes is $3.45 billion"). Notes it only
 * names, such as older notes exchanged for shares, have no size here and are left out.
 */
function convertibleSeries(text: string, event: 'priced' | 'closed', date: string): RaiseTerms[] {
  // The coupon as the release writes it ("2.625"), by the series' year.
  const coupons = new Map<string, string>()
  const defined =
    /(\d{1,2}(?:\.\d{1,3})?)%\s+convertible\s+(?:senior\s+)?notes\s+due\s+(\d{4})\s+\(the\s+[“"](\d{4})\s+Notes[”"]/gi
  for (const m of text.matchAll(defined)) coupons.set(m[3]!, m[1]!)
  const sized = new Map<string, { amount: { currency: string; amount: number }; at: number }>()
  const closedRe = new RegExp(
    String.raw`aggregate (?:original )?principal amount of the (\d{4}) Notes (?:to date )?is ` +
      AMOUNT_TEXT,
    'gi',
  )
  const pricedRe = new RegExp(
    AMOUNT_TEXT +
      String.raw`\s+(?:in\s+)?aggregate (?:original )?principal amount of (?:its\s+)?(\d{1,2}(?:\.\d{1,3})?)%\s+convertible\s+(?:senior\s+)?notes\s+due\s+(\d{4})`,
    'gi',
  )
  if (event === 'closed') {
    for (const m of text.matchAll(closedRe)) {
      const amount = money(`${m[2]}${m[3]} ${m[4] ?? ''}`)
      if (amount && coupons.has(m[1]!)) sized.set(m[1]!, { amount, at: m.index })
    }
  }
  if (sized.size === 0) {
    for (const m of text.matchAll(pricedRe)) {
      const amount = money(`${m[1]}${m[2]} ${m[3] ?? ''}`)
      if (amount && !sized.has(m[5]!)) {
        coupons.set(m[5]!, m[4]!)
        sized.set(m[5]!, { amount, at: m.index })
      }
    }
  }
  const terms =
    sized.size === 1
      ? conversionTerms(text)
      : { conversion_price: null, conversion_premium_pct: null }
  return [...sized].map(([year, { amount, at }]) => ({
    ...blank,
    instrument: 'convertible-notes',
    event,
    date,
    currency: amount.currency,
    amount: amount.amount,
    amount_basis: 'principal',
    coupon: coupons.has(year) ? Number(coupons.get(year)) : null,
    // The year only, as the pricing-release reader keeps a maturity the release gives no day for.
    maturity: `${year}-07-01`,
    ...terms,
    label: `${coupons.get(year)}% convertible notes due ${year}`,
    quote: excerpt(sentenceAround(text, at), 240),
  }))
}

/**
 * A facility a release says the company entered into, with its size before or after the
 * word: "entered into a $3.5 billion senior secured facility provided by Citi", "entered
 * into its first senior secured debt facility for approximately $775 million".
 */
function releaseFacility(text: string, date: string): RaiseTerms | null {
  const m = new RegExp(
    String.raw`\bentered into (?:an? |its |the )?(?:first |new )?(?:` +
      AMOUNT_TEXT +
      String.raw`\s+)?((?:[\w-]+\s+){0,4}?(?:facility|credit agreement|loan agreement|term loan))(?:\s+for (?:approximately |up to )?` +
      AMOUNT_TEXT +
      ')?',
    'i',
  ).exec(text)
  if (!m || /amend|incremental|restated/i.test(m[4]!)) return null
  const amount = m[1]
    ? money(`${m[1]}${m[2]} ${m[3] ?? ''}`)
    : m[5]
      ? money(`${m[5]}${m[6]} ${m[7] ?? ''}`)
      : null
  if (!amount) return null
  return {
    ...blank,
    instrument: 'loan',
    event: 'signed',
    date,
    currency: amount.currency,
    amount: amount.amount,
    amount_basis: 'commitment',
    label: m[4]!.trim().toLowerCase(),
    quote: excerpt(sentenceAround(text, m.index), 240),
  }
}

/**
 * A 6-K, read from its exhibits: a foreign private issuer files no 8-K, so a 144A note it
 * closes or prices, a loan it signs or shares it places privately are reported in a press
 * release furnished on a 6-K (Nebius). The headline decides whether it reports money raised
 * at all: results, a meeting or a partnership is not a raise, and nor is an offering only
 * proposed (the pricing that follows is its own 6-K). Convertible notes sized by series
 * come first, then the shapes a current report's items take, then a facility signed.
 */
export function parseForeignReport(text: string, filed: string): RaiseRead {
  const start = Math.max(0, text.search(/Exhibit\s+99\.\d/i))
  const body = text.slice(start)
  const head = body.slice(0, 600)
  const none = (detail: string): RaiseRead => ({
    verdict: 'not-a-raise',
    detail,
    notes: [],
    raises: [],
  })
  if (!FINANCING_WORDS.test(head)) {
    return none('a 6-K that reports no financing: results, a meeting or another notice')
  }
  // Its notes restate every earlier financing ("The Company had previously issued convertible
  // notes …"): a quarter's statements report none.
  if (QUARTERLY_REPORT.test(head)) {
    return none('a quarterly report: its notes restate financings reported when they were made')
  }
  const date = firstDate(head) ?? filed
  const closing = /\bclos(?:ing|ed|es)\b|\bcompleted?\b/i.test(head)
  if (/\bproposed\b/i.test(head) && !closing && !PRICED.test(head)) {
    return none('a proposed offering: the 6-K that prices it is read instead')
  }
  const converts = convertibleSeries(body, closing ? 'closed' : 'priced', date)
  if (converts.length) return { verdict: 'read', detail: null, notes: [], raises: converts }
  const current = parseCurrentReport(body, filed)
  if (current.verdict === 'read') return current
  const facility = releaseFacility(body, date)
  if (facility) return { verdict: 'read', detail: null, notes: [], raises: [facility] }
  const priced = parsePricingRelease(body, filed)
  if (priced.notes.length) {
    return {
      verdict: 'unread',
      detail: 'a 6-K pricing straight notes: their spread is read from a closing or term sheet',
      notes: [],
      raises: [],
    }
  }
  return {
    verdict: 'unread',
    detail: 'a 6-K that names a financing in a shape the reader doesn’t know',
    notes: [],
    raises: [],
  }
}

/** The exhibits a filing's EDGAR index page lists as press releases or reports (EX-99.x). */
export function indexExhibits(html: string): string[] {
  const out: string[] = []
  for (const row of html.split(/<tr\b/i).slice(1)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]!)
    const type = cells[3]?.replace(/<[^>]+>|&nbsp;/g, '').trim() ?? ''
    if (!/^EX-99/i.test(type)) continue
    const href = /href="[^"]*\/([^"/]+\.htm)"/i.exec(cells[2] ?? '')
    if (href) out.push(href[1]!)
  }
  return out
}

// ─────────────────────────────────────────────
// Prospectus supplements (424B*)
// ─────────────────────────────────────────────

/**
 * The file a filing's EDGAR index page lists for its form ("424B2"): the prospectus itself,
 * where the feed names the filing-fee exhibit as the primary document.
 */
export function indexDocument(html: string, form: string): string | null {
  for (const row of html.split(/<tr\b/i).slice(1)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]!)
    const type = cells[3]?.replace(/<[^>]+>|&nbsp;/g, '').trim()
    if (type !== form) continue
    const href = /href="[^"]*\/([^"/]+\.htm)"/i.exec(cells[2] ?? '')
    if (href) return href[1]!
  }
  return null
}

/** Whether a document is a filing-fee exhibit, which a feed may name as a 424B's primary document. */
export const isFeeExhibit = (text: string): boolean =>
  /^\s*EX-FILING FEES\b|Calculation of Filing Fee Tables/.test(text.slice(0, 800))

/** The day a supplement is dated: "The date of this prospectus supplement is December 7, 2026." */
function supplementDate(text: string, filed: string): string {
  return (
    dateIn(
      /date of this prospectus supplement is ([A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})/i.exec(text)?.[1],
    ) ?? filed
  )
}

/** The cover's offering price row: its first figure (per share or unit) and its largest (total). */
function offeringPrice(text: string): { per: number; total: number } | null {
  const at = text.search(/\b(?:Public offering price|Price to (?:the )?public)\b/i)
  if (at < 0) return null
  const row = text.slice(at, at + 260)
  const end = row.search(/Underwriting|Proceeds|Discount/i)
  const figures = [
    ...(end > 0 ? row.slice(0, end) : row).matchAll(/\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)/g),
  ]
    .map((m) => num(m[1])!)
    .filter((v) => v > 0)
  if (figures.length) return { per: figures[0]!, total: Math.max(...figures) }
  // A table laid out with the prices as columns and a Total row per class (Alphabet's
  // Class A and Class C shares): the first figure of each Total row, summed.
  const block = text.slice(at, at + 900)
  const totals = [
    ...block.matchAll(/\bTotal\b(?:\s*\(\d\))?\s*\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?)/g),
  ].map((m) => num(m[1])!)
  const per = num(
    /\bPer (?:Share|Unit)\b[^$]{0,60}\$\s?(\d{1,6}(?:,\d{3})*(?:\.\d+)?)/i.exec(block)?.[1],
  )
  if (!totals.length || !per) return null
  return { per, total: totals.reduce((a, b) => a + b, 0) }
}

/** The statement a supplement makes of what the company offers. */
const OFFERS =
  /\b(?:we are offering|is offering|are offering|we are selling|we may offer|we may sell|offering of|This is an offering)\b/i
/** How far past that statement the instrument it offers is named. */
const LEAD = 500

const notRaise = (detail: string): RaiseRead => ({
  verdict: 'not-a-raise',
  detail,
  notes: [],
  raises: [],
})

/** A 424B prospectus supplement's cover and summary (filingText of the main document). */
export function parseProspectus(full: string, filed: string): RaiseRead {
  const text = full.slice(0, PROSPECTUS_TEXT)
  const cover = text.slice(0, 6000)
  if (
    /Subject to Completion|preliminary prospectus supplement[^.]{0,120}not complete/i.test(cover)
  ) {
    return notRaise('a preliminary supplement')
  }
  if (
    /being filed to reflect the addition|supersedes and replaces the prospectus supplement|This (?:prospectus )?supplement supplements the prospectus supplement|is being filed to update and supplement/i.test(
      cover,
    )
  ) {
    return notRaise('a supplement to an existing program or prospectus, no new offering')
  }
  if (
    /\b(?:exchange offer|consent solicitation|information statement|proxy statement|plan of arrangement|domestication)\b/i.test(
      cover.slice(0, 2500),
    )
  ) {
    return notRaise('an exchange offer, merger or consent, not an offering for cash')
  }
  const offers = cover.search(OFFERS)
  // The company's own offering statement runs to the end of its sentence, before any
  // concurrent offering the cover goes on to mention.
  const stop = offers < 0 ? -1 : cover.indexOf('. ', offers)
  const leadEnd = offers < 0 ? -1 : Math.min(offers + LEAD, stop < 0 ? cover.length : stop)
  if (
    /selling (?:stock|security|share|unit)holders?|\bresale of\b|short sale|facilitate hedging/i.test(
      cover,
    ) &&
    (offers < 0 ||
      /(?:will|shall) not receive any (?:of the )?proceeds|\bresale of\b|short sale/i.test(cover))
  ) {
    return notRaise('shares sold by others: the company receives no proceeds')
  }
  // The company's own offering statement, and the cover's title above it.
  const lead = offers < 0 ? '' : cover.slice(Math.max(0, offers - 400), leadEnd)
  if (/Underlying the Warrant|offering[^.]{0,120}\bof a warrant\b/i.test(lead)) {
    return notRaise('a warrant sold: money comes only if it is exercised')
  }
  if (/\bas repayment of\b/i.test(lead)) return notRaise('shares issued to repay a loan')
  const date = supplementDate(full, filed)
  const ref = referencePrice(cover)

  // Mandatory convertible preferred, sold as depositary shares.
  if (/Mandatory Convertible Preferred Stock/i.test(lead)) {
    const shares = num(
      /offer(?:ing|s)?\s+([\d,]{6,})\s+(?:of our\s+)?(?:Series [A-Z]\s+)?Depositary Shares/i.exec(
        cover,
      )?.[1],
    )
    const rate =
      /(\d{1,2}(?:\.\d+)?)%\s+(Series [A-Z]\s+)?Mandatory Convertible Preferred Stock/i.exec(cover)
    const frac = num(/1\/([\d,]+)(?:th|st|nd|rd) interest/i.exec(cover)?.[1])
    const liq = num(/liquidation preference of \$\s?([\d,]+(?:\.\d+)?) per share/i.exec(cover)?.[1])
    const row = offeringPrice(text)
    const per = row?.per ?? (liq && frac ? liq / frac : null)
    const total =
      row && shares && row.total > row.per * 2 ? row.total : shares && per ? shares * per : null
    const mandatory = dateIn(
      /mandatory conversion date[^.]{0,120}?([A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})/i.exec(text)?.[1],
    )
    if (!shares || !total) {
      return {
        verdict: 'unread',
        detail: 'a mandatory convertible whose size the cover doesn’t state in a known shape',
        notes: [],
        raises: [],
      }
    }
    return {
      verdict: 'read',
      detail: null,
      notes: [],
      raises: [
        {
          ...blank,
          instrument: 'mandatory-convertible',
          event: 'priced',
          date,
          currency: 'USD',
          amount: total,
          amount_basis: 'gross-proceeds',
          shares,
          price: per,
          reference_price: ref?.price ?? null,
          reference_date: ref?.date ?? null,
          coupon: rate ? Number(rate[1]) : null,
          maturity: mandatory,
          label: `${rate?.[1] ?? ''}% ${rate?.[2] ?? ''}mandatory convertible preferred stock`
            .replace(/^% /, '')
            .trim(),
          quote: excerpt(sentenceAround(cover, cover.search(/offering\s+[\d,]{6,}/i)), 300),
        },
      ],
    }
  }

  // Convertible notes.
  const cvt =
    /((?:U\.?S\.?\s?)?\$\s?[\d,]+(?:\.\d+)?\s*(?:million|billion)?)\s+aggregate principal amount of (?:our |its )?(\d{1,2}(?:\.\d{1,3})?)%\s+(?:[A-Za-z-]+\s+){0,2}?convertible\s+(?:senior\s+)?notes\s+due\s+(\d{4})/i.exec(
      cover,
    )
  // Only the company's own first offering statement counts, not a concurrent one it mentions.
  if (cvt && offers >= 0 && cvt.index >= offers && cvt.index < leadEnd) {
    const amount = money(cvt[1]!)
    const day = /notes will mature on ([A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})/i.exec(text)
    const maturity =
      (day && dateIn(day[1])?.startsWith(cvt[3]!) ? dateIn(day[1]) : null) ?? `${cvt[3]}-07-01`
    if (amount) {
      return {
        verdict: 'read',
        detail: null,
        notes: [],
        raises: [
          {
            ...blank,
            instrument: 'convertible-notes',
            event: 'priced',
            date,
            currency: amount.currency,
            amount: amount.amount,
            amount_basis: 'principal',
            coupon: Number(cvt[2]),
            maturity,
            ...conversionTerms(text),
            reference_price: ref?.price ?? null,
            reference_date: ref?.date ?? null,
            label: `${cvt[2]}% convertible notes due ${cvt[3]}`,
            quote: excerpt(sentenceAround(cover, cvt.index), 300),
          },
        ],
      }
    }
  }

  // An at-the-market program: sales from time to time through agents, up to a cap. Its
  // agreement is named before any notes the cover sizes (a notes supplement may mention a
  // concurrent program).
  const atmAt = cover.search(
    /\b(?:equity distribution|sales|distribution|at[- ]the[- ]market (?:issuance )?sales)\s+agreement\b|\bat[- ]the[- ]market offering/i,
  )
  const notesAt = cover.search(/aggregate principal amount of/i)
  if (atmAt >= 0 && (notesAt < 0 || atmAt < notesAt) && /from time to time/i.test(cover)) {
    const dollars = /\bup to ((?:U\.?S\.?\s?)?\$\s?[\d,]+(?:\.\d+)?\s*(?:million|billion)?)/i.exec(
      cover,
    )
    const shareCap =
      /\bup to ([\d,]{6,})\s+(?:shares|Class A (?:ordinary )?shares|ordinary shares)/i.exec(cover)
    const amount = dollars ? money(dollars[1]!) : null
    const shares = shareCap ? num(shareCap[1]) : null
    if (amount || shares) {
      const at = (dollars ?? shareCap)!.index
      return {
        verdict: 'read',
        detail: null,
        notes: [],
        raises: [
          {
            ...blank,
            instrument: 'atm-program',
            event: 'program',
            date,
            currency: amount?.currency ?? 'USD',
            amount: amount?.amount ?? null,
            amount_basis: 'program-size',
            shares,
            reference_price: ref?.price ?? null,
            reference_date: ref?.date ?? null,
            label: amount
              ? `at-the-market program, up to ${dollars![1]!.replace(/\s+/g, ' ').trim()}`
              : `at-the-market program, up to ${shares!.toLocaleString('en-US')} shares`,
            quote: excerpt(sentenceAround(cover, at), 300),
          },
        ],
      }
    }
  }

  // Preferred stock that is not mandatory convertible.
  const pref =
    /(?:offering (?:by [^.]{0,80}?)?of )?up to ([\d,]{5,}) (?:shares of (?:our )?)?(?:(\d{1,2}(?:\.\d+)?)% )?(Series [A-Z][\w-]*\s+(?:[A-Z][a-z]+\s+){0,3}Preferred Stock)/i.exec(
      cover,
    ) ??
    /(?:we are offering|is offering)\s+([\d,]{5,}) (?:shares of (?:our )?)?(?:(\d{1,2}(?:\.\d+)?)% )?(Series [A-Z][\w-]*\s+(?:[A-Z][a-z]+\s+){0,3}Preferred Stock)/i.exec(
      cover,
    )
  if (pref) {
    const shares = num(pref[1])
    const per =
      num(/price (?:per share )?of \$\s?([\d,]+(?:\.\d+)?)(?: per share)?/i.exec(cover)?.[1]) ??
      offeringPrice(text)?.per ??
      null
    const rate = pref[2]
      ? Number(pref[2])
      : num(/rate of (\d{1,2}(?:\.\d+)?)% per annum/i.exec(cover)?.[1])
    if (shares && per) {
      return {
        verdict: 'read',
        detail: null,
        notes: [],
        raises: [
          {
            ...blank,
            instrument: 'preferred',
            event: 'priced',
            date,
            currency: 'USD',
            amount: shares * per,
            amount_basis: 'gross-proceeds',
            shares,
            price: per,
            coupon: rate,
            label: `${rate !== null ? `${rate}% ` : ''}${pref[3]!
              .replace(/\s+/g, ' ')
              .replace(/ ([A-Z][a-z]+)/g, (_, w: string) => ` ${w.toLowerCase()}`)}`,
            quote: excerpt(sentenceAround(cover, pref.index), 300),
          },
        ],
      }
    }
  }

  // Common stock (or ordinary shares) sold in a firm offering, with any warrants.
  const offered =
    /(?:we are offering|is offering|are offering|we are selling)\s+(?:\(i\)\s+)?([\d,]{5,})\s+(?:shares of (?:our |its )?(?:Class [A-Z] )?(?:common stock|Common Stock|ordinary shares)|(?:of our )?(?:Class [A-Z] )?(?:ordinary shares|Class A shares))/i.exec(
      cover,
    )
  if (offered && offered.index >= offers && offered.index < leadEnd) {
    // A second class sold beside the first (Alphabet's Class A and Class C).
    const second = num(
      /\band ([\d,]{5,}) shares of (?:our )?Class [A-Z] (?:Capital|Common) Stock/i.exec(
        cover.slice(offered.index, leadEnd),
      )?.[1],
    )
    const shares = num(offered[1])! + (second ?? 0)
    const prefunded = num(
      /([\d,]{5,}) (?:warrants which have been pre-funded|pre-funded warrants)/i.exec(cover)?.[1],
    )
    const warrantRe = /([\d,]{5,}) (?:Detachable )?warrants to purchase ([\d,]{5,}) shares/gi
    const warrants = [...cover.matchAll(warrantRe)]
      .filter((m) => !/pre-funded/i.test(cover.slice(m.index, m.index + 120)))
      .map((m) => num(m[1])!)
    const strikes = [...cover.matchAll(/exercise price of \$\s?(\d[\d,]*(?:\.\d+)?)/gi)]
      .map((m) => num(m[1])!)
      .filter((v) => v >= 0.01)
    const expiry = dateIn(
      /warrants? to purchase [^.]{0,120}?on or (?:prior to|before) ([A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})/i.exec(
        cover,
      )?.[1],
    )
    const row = offeringPrice(text)
    const per =
      row?.per ??
      num(/at a (?:public offering )?price of \$\s?([\d,]+(?:\.\d+)?) per share/i.exec(cover)?.[1])
    const sold = shares + (prefunded ?? 0)
    const total = row && row.total > row.per * 2 ? row.total : per ? sold * per : null
    if (!total || !per) {
      return {
        verdict: 'unread',
        detail: 'a share offering whose price the cover doesn’t state in a known shape',
        notes: [],
        raises: [],
      }
    }
    const kind = /ordinary shares|Class A shares/i.test(offered[0])
      ? 'ordinary shares'
      : 'common stock'
    const w = warrants.length ? Math.max(...warrants) : null
    return {
      verdict: 'read',
      detail: null,
      notes: [],
      raises: [
        {
          ...blank,
          instrument: 'common-stock',
          event: 'priced',
          date,
          currency: 'USD',
          amount: total,
          amount_basis: 'gross-proceeds',
          shares: sold,
          price: per,
          reference_price: ref?.price ?? null,
          reference_date: ref?.date ?? null,
          warrants: w,
          warrant_strike: w && strikes.length ? Math.max(...strikes) : null,
          warrant_expiry: w ? expiry : null,
          label: `${shares.toLocaleString('en-US')} ${kind === 'common stock' ? 'shares' : kind}${prefunded ? ` and ${prefunded.toLocaleString('en-US')} pre-funded warrants` : ''}${w ? `, with ${w.toLocaleString('en-US')} warrants` : ''}`,
          quote: excerpt(sentenceAround(cover, offered.index), 300),
        },
      ],
    }
  }

  if (/%\s+(?:[A-Za-z-]+\s+){0,3}Notes due\b/i.test(cover) || /\bNOTES DUE\b/.test(cover)) {
    return notRaise('registered straight notes, read from their pricing term sheet')
  }
  return {
    verdict: 'unread',
    detail: 'a supplement in no shape the reader knows',
    notes: [],
    raises: [],
  }
}
