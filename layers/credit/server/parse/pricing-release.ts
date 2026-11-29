// An 8-K pricing release for notes sold to institutions under Rule 144A, which file no
// term sheet (CoreWeave's, for one). Read: the sentence that says the notes were priced,
// with their size, coupon and maturity, and the issue price when the release states it.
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
  /((?:U\.?S\.?\s?)?\$|€|£)\s?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*(million|billion)?\s+(?:in\s+)?aggregate principal amount of\s+((?:[^.$€£%]{0,80}?\s)?)(\d{1,2}(?:\.\d{1,3})?)%\s+((?:[A-Za-z-]+\s+){0,4}?)notes\s+due\s+((?:[A-Z][a-z]+\.?\s+\d{1,2},\s+)?\d{4})/gi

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
    const day = /([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/.exec(due)
    const maturity = day ? isoDate(day[1]!, day[2]!, day[3]!) : `${due}-07-01`
    if (!maturity || maturity <= trade_date) continue
    const key = `${amount.currency}|${coupon}|${maturity}`
    if (seen.has(key)) continue
    seen.add(key)
    const price = /issue price (?:equal to |of )?(\d{2,3}(?:\.\d+)?)%/i.exec(text)
    notes.push({
      label: `${coupon.toFixed(3)}% notes due ${maturity.slice(0, 4)}`,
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
