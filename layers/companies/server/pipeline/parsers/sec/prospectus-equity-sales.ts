import { EquitySalesRow, type Provenance } from '#layers/core/server/utils/contracts'
import type { RegistrationTarget } from './filing-index'
import type { DocText } from './prospectus-doc'

// The preferred-stock sales a registration document states. A private company's S-1
// says what each round raised three times over: the equity-financing section ("From
// January 2026 to February 2026, we sold an aggregate of … shares of our Series G-1 …
// for an aggregate purchase price of $23,454,545,698."), Item 15's recent sales of
// unregistered securities (the same, "approximately $23.5 billion"), and the notes'
// subsequent events ("In January and February 2026, the Company completed the sale of
// … Series G-1 … and … Series G-2 … for aggregate gross proceeds of $30.2 billion.").
//
// Each dated sentence that names a series and an aggregate amount is one sale, or two
// where it lists them as (i) and (ii). A sale is `conversion` when the shares were
// issued as earlier notes or SAFEs converted: no new money that round. The same sale
// stated twice is kept once, exactly where the filing states it exactly. A sentence that
// dates a series' sale but whose amount is in no known shape throws.

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const
const MONTH = `(${MONTHS.join('|')})`
const QUARTERS = ['first', 'second', 'third', 'fourth'] as const

const HEAD = new RegExp(
  String.raw`\b(?:From ${MONTH} (\d{4}) (?:to|through) ${MONTH} (\d{4})|In ${MONTH} and ${MONTH} (\d{4})|In ${MONTH} (\d{4})|In the (first|second|third|fourth) quarter of (\d{4})), (?:we|the Company)\b`,
  'g',
)
/** A sentence ends at a period before a capital, a bullet, a parenthesis or the end. */
const SENTENCE_END = /\s?\.(?=\s+[A-Z•(]|\s*$)/g
/** The longest sale sentence an S-1 prints is under 900 characters; past this, a head ran into a table. */
const MAX_SENTENCE = 1_200
const PAGE_BREAK = /\s(?:[A-Z]{1,2}-)?\d{1,3} Table of Contents(?= )/g
const SERIES = /\bSeries ([A-Z](?:-\d+)?(?:(?:,\s+and\s+|,\s+|\s+and\s+)[A-Z]-\d+)*)\b/g
const AMOUNT =
  /aggregate (gross )?(purchase price|proceeds) of (approximately )?\$(\d[\d,]*(?:\.\d+)?)(?:\s+(billion|million))?/
const AGGREGATE = /aggregate (?:gross )?(?:purchase price|proceeds)/
const SHARES = /(\d[\d,]*(?:\.\d+)?)( million)? shares\b/g
const PRICE = /\$(\d[\d,]*(?:\.\d+)?) per share/
const ITEMS = /\(\s*(?:i|ii|iii|iv|v)\s*\)/

const num = (text: string) => Number(text.replace(/,/g, ''))
const pad = (n: number) => String(n).padStart(2, '0')
const firstOf = (year: number, month: number) => `${year}-${pad(month)}-01`
const lastOf = (year: number, month: number) =>
  `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`
const monthOf = (name: string) => MONTHS.indexOf(name as (typeof MONTHS)[number]) + 1

/** The months or quarter a sentence's head dates the sale to. */
function span(m: RegExpExecArray): { start: string; end: string } {
  if (m[1]) {
    return {
      start: firstOf(Number(m[2]), monthOf(m[1])),
      end: lastOf(Number(m[4]), monthOf(m[3]!)),
    }
  }
  if (m[5]) {
    const year = Number(m[7])
    return { start: firstOf(year, monthOf(m[5])), end: lastOf(year, monthOf(m[6]!)) }
  }
  if (m[8]) {
    const year = Number(m[9])
    return { start: firstOf(year, monthOf(m[8])), end: lastOf(year, monthOf(m[8])) }
  }
  const q = QUARTERS.indexOf(m[10] as (typeof QUARTERS)[number])
  const year = Number(m[11])
  return { start: firstOf(year, q * 3 + 1), end: lastOf(year, q * 3 + 3) }
}

function seriesOf(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(SERIES)) {
    for (const s of m[1]!.split(/,\s+and\s+|,\s+|\s+and\s+/)) out.add(s)
  }
  return [...out]
}

function sharesOf(text: string): number | null {
  const counts = [...text.matchAll(SHARES)].map((m) => num(m[1]!) * (m[2] ? 1e6 : 1))
  return counts.length ? counts.reduce((a, b) => a + b, 0) : null
}

type Sale = EquitySalesRow['sales'][number]

/** The sales one dated sentence states; [] when it states none. */
function salesOf(statement: string, dates: { start: string; end: string }): Sale[] {
  const parts = statement.split(ITEMS)
  const segments = parts.length > 2 ? parts.slice(1) : [statement]
  const sold = /\bsold\b|completed the sale/.test(parts[0]!)
  const out: Sale[] = []
  for (const segment of segments) {
    const series = seriesOf(segment)
    if (!series.length || !AGGREGATE.test(segment)) continue
    const a = segment.match(AMOUNT)
    if (!a) throw new Error(`a sale of Series ${series.join(', ')} states no amount: ${statement}`)
    const conversion = /upon (?:the )?conversion/.test(segment)
    if (!conversion && !sold && !/\bsold\b/.test(segment)) continue
    const scale = a[5] === 'billion' ? 1e9 : a[5] === 'million' ? 1e6 : 1
    const price = segment.match(PRICE)
    out.push({
      kind: conversion ? 'conversion' : 'sale',
      series,
      ...dates,
      shares: sharesOf(segment),
      price_per_share: price ? num(price[1]!) : null,
      amount: Math.round(num(a[4]!) * scale),
      basis: a[1] ? 'gross proceeds' : a[2] === 'proceeds' ? 'proceeds' : 'purchase price',
      approximate: a[3] !== undefined,
      statement,
    })
  }
  return out
}

export function parseProspectusEquitySales(
  doc: DocText,
  target: RegistrationTarget,
  cik: string,
  entityName: string,
  prov: Provenance,
): EquitySalesRow | null {
  const text = doc.text.replace(PAGE_BREAK, '')
  const byKey = new Map<string, Sale>()
  for (const head of text.matchAll(HEAD)) {
    SENTENCE_END.lastIndex = head.index
    const end = SENTENCE_END.exec(text)
    const stop = end ? end.index + end[0].length : text.length
    if (stop - head.index > MAX_SENTENCE) continue
    const statement = text.slice(head.index, stop).trim()
    if (!/\bSeries [A-Z]/.test(statement)) continue
    for (const sale of salesOf(statement, span(head))) {
      const key = [sale.kind, sale.series.join('+'), sale.start, sale.end].join('|')
      const seen = byKey.get(key)
      // The exact statement of a sale wins over its approximate restatement.
      if (!seen || (seen.approximate && !sale.approximate)) byKey.set(key, sale)
    }
  }
  if (!byKey.size) return null
  const sales = [...byKey.values()].sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      a.end.localeCompare(b.end) ||
      a.series.join().localeCompare(b.series.join()),
  )
  return EquitySalesRow.parse({
    provider: target.provider,
    cik,
    entity_name: entityName,
    accession_no: target.accession_no,
    form: target.form,
    filed: target.filed,
    sales,
    ...prov,
  })
}
