// An 8-K pricing release for notes sold to institutions under Rule 144A, which file no
// term sheet (CoreWeave's, for one). Read: the sentence that says the notes were priced,
// with their size, coupon and maturity, and the issue price when the release states it.
// A campus subsidiary's release words it as "has priced a $3.2 billion offering … of
// 7.750% senior secured notes due 2030", with no "aggregate principal amount", and a
// project financing may be fully amortizing, which the label says (no spread is derived
// for one: its average life is far shorter than its maturity).
// Convertible and exchangeable notes are kept apart from the straight notes: their coupon
// is low because of the option, so it says nothing about the issuer's credit, and they go
// to the capital-raises record (raises.ts) instead. A sentence without the event's verb
// (for a pricing release, "priced" or "pricing": an earlier issue recalled, a closing) is
// not read. readNotes is also what reads a closing 8-K (parse/raises.ts), with its verbs.

import { firstDate, isoDate, money, yearsBetween, excerpt } from './values'

export interface ReleaseNote {
  label: string
  currency: string
  principal: number
  coupon: number
  maturity: string
  maturity_precision: 'day' | 'year'
  tenor_years: number
  /** The issue price as a percent of principal when the release states one. */
  price_to_public: number | null
  /** More notes of a series already outstanding. */
  add_on: boolean
  quote: string
}

export interface PricingRelease {
  trade_date: string
  /** Straight notes: the ones a spread is read from. */
  notes: ReleaseNote[]
  /** Convertible or exchangeable notes the release prices, kept apart from `notes`. */
  convertible_notes: ReleaseNote[]
  /** How many of those, as the credit reader's document detail counts them. */
  convertibles: number
}

/** The verbs that make a sentence the event a document reports. */
export const PRICED = /\bpric(?:ed|ing|es)\b/i
export const CLOSED = /\b(?:completed|completion|issued|closed|consummated)\b/i

// A size may be followed by how it was reached ("(including $150 million issued upon the
// exercise … of the initial purchasers’ option …)"), and a Swiss coupon has four decimals.
const NOTE =
  /((?:U\.?S\.?\s?)?\$|€|£|CHF\s?)\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(million|billion)?\s+(?:\((?:[^()]|\([^()]*\)){0,200}\)\s+)?(?:in\s+)?(?:(?:aggregate\s+)?principal amount of|(?:private\s+)?offering\s+(?:\([^)]{0,40}\)\s+)?of)\s+((?:[^.$€£%]{0,80}?\s)?)(\d{1,2}(?:\.\d{1,4})?)%\s+((?:[A-Za-z-]+\s+){0,4}?)notes\s+due\s+((?:[A-Z][a-z]+\.?\s+\d{1,2},\s+)?\d{4})/gi

/** The sentence around a match: from the last full stop before it to the next after. */
function sentenceAt(text: string, start: number, end: number): string {
  const from = text.lastIndexOf('. ', start) + 1
  const to = text.indexOf('. ', end)
  return text.slice(from, to < 0 ? text.length : to + 1).trim()
}

/**
 * Every note a sentence with the event's verb sizes, straight and convertible apart. A note
 * the sentence calls existing or outstanding (a guarantor list, an exchange) is not read.
 */
export function readNotes(
  text: string,
  trade_date: string,
  verb: RegExp,
): { notes: ReleaseNote[]; convertible_notes: ReleaseNote[] } {
  const notes: ReleaseNote[] = []
  const convertible_notes: ReleaseNote[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(NOTE)) {
    const sentence = sentenceAt(text, m.index, m.index + m[0].length)
    if (!verb.test(sentence)) continue
    if (/\b(?:existing|outstanding)\s+$/i.test(text.slice(Math.max(0, m.index - 24), m.index))) {
      continue
    }
    const kind = `${m[4]} ${m[6]}`
    const convertible = /convertible|exchangeable/i.test(kind)
    const amount = money(`${m[1]}${m[2]} ${m[3] ?? ''}`)
    if (!amount) continue
    const coupon = Number(m[5])
    const due = m[7]!
    // A release that names only the year may state the day elsewhere ("will mature on …").
    const stated = /\bwill mature on ([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/.exec(text)
    const day =
      /([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/.exec(due) ?? (stated?.[3] === due ? stated : null)
    const maturity = day ? isoDate(day[1]!, day[2]!, day[3]!) : `${due}-07-01`
    if (!maturity || maturity <= trade_date) continue
    const key = `${convertible}|${amount.currency}|${coupon}|${maturity}`
    if (seen.has(key)) continue
    seen.add(key)
    const price = /\b(?:issue price|at a price)\s+(?:equal to\s+|of\s+)?(\d{2,3}(?:\.\d+)?)%/i.exec(
      text,
    )
    const amortizing = /\bfully amortizing\b/i.test(text)
    const label = convertible
      ? `${m[5]}% convertible notes due ${maturity.slice(0, 4)}`
      : `${coupon.toFixed(3)}% ${amortizing ? 'amortizing ' : ''}notes due ${maturity.slice(0, 4)}`
    ;(convertible ? convertible_notes : notes).push({
      label,
      currency: amount.currency,
      principal: amount.amount,
      coupon,
      maturity,
      maturity_precision: day ? 'day' : 'year',
      tenor_years: Math.round(yearsBetween(trade_date, maturity) * 100) / 100,
      price_to_public: price ? Number(price[1]) : /\bat par\b/i.test(sentence) ? 100 : null,
      add_on: /\badditional\b/i.test(sentence),
      quote: excerpt(sentence, 240),
    })
  }
  return { notes, convertible_notes }
}

export function parsePricingRelease(text: string, filed: string): PricingRelease {
  const trade_date = firstDate(text.slice(0, 1500)) ?? filed
  const { notes, convertible_notes } = readNotes(text, trade_date, PRICED)
  return { trade_date, notes, convertible_notes, convertibles: convertible_notes.length }
}
