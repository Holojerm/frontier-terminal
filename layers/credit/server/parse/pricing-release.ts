// An 8-K pricing release for notes sold to institutions under Rule 144A, which file no
// term sheet (CoreWeave's, for one). Read: the sentence that says the notes were priced,
// with their size, coupon and maturity, and the issue price when the release states it.
// A campus subsidiary's release words it as "has priced a $3.2 billion offering … of
// 7.750% senior secured notes due 2030", with no "aggregate principal amount", and a
// project financing may be fully amortizing, which the label says (no spread is derived
// for one: its average life is far shorter than its maturity).
// Convertible and exchangeable notes are kept out: their coupon is low because of the
// option, so it says nothing about the issuer's credit. A sentence that doesn't say
// "priced" or "pricing" (an earlier issue recalled, a closing) is not read.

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
  notes: ReleaseNote[]
  /** Convertible or exchangeable notes the release prices, left out. */
  convertibles: number
}

const NOTE =
  /((?:U\.?S\.?\s?)?\$|€|£)\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(million|billion)?\s+(?:in\s+)?(?:aggregate principal amount of|(?:private\s+)?offering\s+(?:\([^)]{0,40}\)\s+)?of)\s+((?:[^.$€£%]{0,80}?\s)?)(\d{1,2}(?:\.\d{1,3})?)%\s+((?:[A-Za-z-]+\s+){0,4}?)notes\s+due\s+((?:[A-Z][a-z]+\.?\s+\d{1,2},\s+)?\d{4})/gi

/** The sentence around a match: from the last full stop before it to the next after. */
function sentenceAt(text: string, start: number, end: number): string {
  const from = text.lastIndexOf('. ', start) + 1
  const to = text.indexOf('. ', end)
  return text.slice(from, to < 0 ? text.length : to + 1).trim()
}

export function parsePricingRelease(text: string, filed: string): PricingRelease {
  const trade_date = firstDate(text.slice(0, 1500)) ?? filed
  const notes: ReleaseNote[] = []
  let convertibles = 0
  const seen = new Set<string>()
  for (const m of text.matchAll(NOTE)) {
    const sentence = sentenceAt(text, m.index, m.index + m[0].length)
    if (!/\bpric(?:ed|ing|es)\b/i.test(sentence)) continue
    const kind = `${m[4]} ${m[6]}`
    if (/convertible|exchangeable/i.test(kind)) {
      convertibles++
      continue
    }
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
    const key = `${amount.currency}|${coupon}|${maturity}`
    if (seen.has(key)) continue
    seen.add(key)
    const price = /\b(?:issue price|at a price)\s+(?:equal to\s+|of\s+)?(\d{2,3}(?:\.\d+)?)%/i.exec(
      text,
    )
    const amortizing = /\bfully amortizing\b/i.test(text)
    notes.push({
      label: `${coupon.toFixed(3)}% ${amortizing ? 'amortizing ' : ''}notes due ${maturity.slice(0, 4)}`,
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
  return { trade_date, notes, convertibles }
}
