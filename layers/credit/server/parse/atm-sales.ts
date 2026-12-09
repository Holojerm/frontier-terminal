// Shares sold under an at-the-market program, as a 10-Q, 10-K or 20-F states them. A program's
// prospectus supplement says only how much it may sell (capital_raises, program-size); what was
// actually sold, and for how much, is stated afterwards in the periodic report's notes or its
// discussion of liquidity, one sentence per period:
//
//   "During the nine months ended September 30, 2026, the Company issued and sold 2,101,363
//    shares of its common stock under the 2025 ATM for gross proceeds of $ 120.9 million"
//   "During the three and nine months ended September 30, 2026, the Company sold pursuant to
//    the ATM Program 0 and 10,875,298 shares of Common Stock for net proceeds of $ 0 and
//    $ 196.0 million, respectively."
//   "From January 1, 2026 through May 3, 2026, Digital Realty Trust, Inc. generated net
//    proceeds of approximately $1.3 billion from the issuance of approximately 7.3 million
//    common shares under the 2024 Sales Agreement"
//   "Subsequent to September 30, 2026, the Company issued a further 17,374,990 Ordinary shares
//    for total gross proceeds of approximately $ 630 million." (under an "ATM Facility" heading)
//
// A sentence counts only when it names the program (at the market, ATM, a sales or equity
// distribution agreement; or the sentence before it does), a period, a number of shares sold
// and the proceeds, gross or net as stated. What a program may still sell ("up to", "remains
// available") is not a sale. Several classes in one sentence ("12 million shares of Class A
// stock for net proceeds of $4.3 billion and 24 million shares of Class C stock for net
// proceeds of $8.1 billion") are one sale of their sum. The same sentence in the notes and in
// the discussion is one sale. Pure: text in, rows out.

import { isoDate } from './values'

export interface AtmSale {
  /** The first and last day of the period the sale is stated for. */
  period_start: string
  period_end: string
  /** 3, 6, 9 or 12 when the filing states "N months ended"; null for any other span. */
  months: number | null
  shares: number | null
  currency: string
  amount: number
  amount_basis: 'gross-proceeds' | 'net-proceeds'
  quote: string
}

const PROGRAM =
  /at[- ]the[- ]market|\bat[- ]market\b|\bATM\b|\bsales agreements?\b|\bequity distribution agreements?\b|\bdistribution agreements?\b/i

const MONTHS: Readonly<Record<string, number>> = { three: 3, six: 6, nine: 9, twelve: 12 }

const DATE = String.raw`([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})`

const day = (iso: string, add: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + add)
  return d.toISOString().slice(0, 10)
}

/** The first day of the `months` that end on `end`: 2026-09-30 and 9 → 2026-01-01. */
export function periodStart(end: string, months: number): string {
  const d = new Date(`${day(end, 1)}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - months)
  return d.toISOString().slice(0, 10)
}

interface Period {
  start: string
  end: string
  months: number | null
}

/** The periods a sentence names: "three and nine months ended September 30, 2026". */
function periods(s: string, filed: string): Period[] | null {
  const span = new RegExp(
    String.raw`\b((?:three|six|nine|twelve)(?:\s*(?:,|and)\s*(?:three|six|nine|twelve))*)\s+months\s+ended\s+` +
      DATE,
    'i',
  ).exec(s)
  if (span) {
    const end = isoDate(span[2]!, span[3]!, span[4]!)
    if (!end) return null
    return span[1]!
      .toLowerCase()
      .split(/\s*(?:,|and)\s*/)
      .filter((w) => w in MONTHS)
      .map((w) => ({ start: periodStart(end, MONTHS[w]!), end, months: MONTHS[w]! }))
  }
  const quarter = new RegExp(
    String.raw`\b(?:first|second|third|fourth)\s+(?:fiscal\s+)?quarter\s+(?:of\s+(?:fiscal\s+)?\d{4}\s+)?ended\s+` +
      DATE,
    'i',
  ).exec(s)
  if (quarter) {
    const end = isoDate(quarter[1]!, quarter[2]!, quarter[3]!)
    return end ? [{ start: periodStart(end, 3), end, months: 3 }] : null
  }
  const year = new RegExp(String.raw`\b(?:fiscal\s+)?year\s+ended\s+` + DATE, 'i').exec(s)
  if (year) {
    const end = isoDate(year[1]!, year[2]!, year[3]!)
    return end ? [{ start: periodStart(end, 12), end, months: 12 }] : null
  }
  const range = new RegExp(
    String.raw`\bfrom\s+` + DATE + String.raw`\s+(?:through|to)\s+` + DATE,
    'i',
  ).exec(s)
  if (range) {
    const start = isoDate(range[1]!, range[2]!, range[3]!)
    const end = isoDate(range[4]!, range[5]!, range[6]!)
    return start && end && start <= end ? [{ start, end, months: null }] : null
  }
  // Sales after the balance sheet date run to the filing.
  const after = new RegExp(String.raw`(?:subsequent\s+to|\bafter)\s+` + DATE, 'i').exec(s)
  if (after) {
    const from = isoDate(after[1]!, after[2]!, after[3]!)
    return from && from < filed ? [{ start: day(from, 1), end: filed, months: null }] : null
  }
  return null
}

const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`

const toNumber = (p: string): number => {
  const n = Number(
    p
      .replace(/million/i, '')
      .replace(/,/g, '')
      .trim(),
  )
  return /million/i.test(p) ? n * 1e6 : n
}

const COUNT = String.raw`(?:${NUMBER})(?:\s+million)?`
const SHARES = String.raw`\s+(?:[A-Za-z-]+\s+){0,4}?shares\b`

/** "0 and 10,875,298 shares": the counts of a list, in order; and every count, for a sum. */
function shareCounts(s: string): { list: number[]; all: number[] } | null {
  const list = new RegExp(String.raw`((?:${COUNT}\s*(?:,|and)\s*)*${COUNT})` + SHARES, 'i').exec(s)
  if (!list) return null
  const all = [...s.matchAll(new RegExp(String.raw`(${COUNT})` + SHARES, 'gi'))].map((m) =>
    toNumber(m[1]!),
  )
  const parts = list[1]!.split(/\s*(?:,(?!\d{3})|and)\s*/).filter(Boolean)
  return { list: parts.map(toNumber), all }
}

const SYMBOL: Readonly<Record<string, string>> = { $: 'USD', US$: 'USD', '€': 'EUR', '£': 'GBP' }
const MONEY = String.raw`(?:US\$|\$|€|£)\s?(?:${NUMBER})(?:\s*(?:million|billion))?(?!\d)`

function amountsOf(list: string): { currency: string; amounts: number[] } {
  const found = [
    ...list.matchAll(
      new RegExp(String.raw`(US\$|\$|€|£)\s?(${NUMBER})(?:\s*(million|billion))?`, 'gi'),
    ),
  ]
  const scaleOf = (w: string | undefined) =>
    w?.toLowerCase() === 'billion' ? 1e9 : w?.toLowerCase() === 'million' ? 1e6 : 0
  // "$ 0 and $ 196.0 million": the scale of the last figure applies to those without one.
  const lastScale = scaleOf(found.at(-1)?.[3]) || 1
  return {
    currency: SYMBOL[found[0]?.[1] ?? '$'] ?? 'USD',
    amounts: found.map(
      (m) => Math.round(Number(m[2]!.replace(/,/g, '')) * (scaleOf(m[3]) || lastScale) * 100) / 100,
    ),
  }
}

/** Each "proceeds of $X" in the sentence: the figure list right after the word proceeds. */
function proceeds(s: string): {
  basis: AtmSale['amount_basis']
  currency: string
  lists: number[][]
} | null {
  const re = new RegExp(
    String.raw`\b((?:gross|net)\s+)?proceeds\b((?:[^$€£.]|\.(?=\d)){0,160}?)(${MONEY}(?:\s*(?:,|and)\s*${MONEY})*)`,
    'gi',
  )
  const lists: number[][] = []
  let basis: AtmSale['amount_basis'] | null = null
  let currency = 'USD'
  for (const m of s.matchAll(re)) {
    if (/\bup\s+to\b/i.test(m[2]!)) continue
    const head = s.slice(Math.max(0, m.index - 40), m.index) + (m[1] ?? '')
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 40)
    basis ??=
      /\bnet\b/i.test(head) || /^\W*net of\b/i.test(after) ? 'net-proceeds' : 'gross-proceeds'
    const a = amountsOf(m[3]!)
    currency = a.currency
    lists.push(a.amounts)
  }
  return basis && lists.length ? { basis, currency, lists } : null
}

/** Sentences, each with the one before it (which may name the program, or be its heading). */
function sentences(text: string): { s: string; before: string }[] {
  const out: { s: string; before: string }[] = []
  let prev = ''
  // Blocks run together where a tag closed ("… disclosure.ATM FacilitySubsequent to …").
  for (const raw of text.split(/(?<=[.;])\s+(?=[A-Z(“"])|(?<=[a-z)]\.)(?=[A-Z])/)) {
    const s = raw.trim()
    if (!s) continue
    out.push({ s, before: prev })
    prev = s
  }
  return out
}

/** Every at-the-market sale the text states, one per period. `filed` ends a subsequent period. */
export function parseAtmSales(text: string, filed: string): AtmSale[] {
  const out: AtmSale[] = []
  const seen = new Set<string>()
  const clean = text
    .replace(/\p{Cf}/gu, ' ')
    .replace(/\s*[●•▪◦]\s*/g, '. ')
    .replace(/\s+/g, ' ')
  for (const { s, before } of sentences(clean)) {
    if (s.length > 700) continue
    if (!/\bproceeds\b/i.test(s) || !/\b(?:sold|issued|issuance|sales?\s+of)\b/i.test(s)) continue
    if (!PROGRAM.test(s) && !PROGRAM.test(before.slice(-400))) continue
    if (/\bremains?\s+available\b|\bmay\s+(?:offer|sell|issue)\b/i.test(s)) continue
    const when = periods(s, filed)
    const counts = shareCounts(s)
    const money = proceeds(s)
    if (!when?.length || !counts || !money) continue
    const n = when.length
    const rows: { period: Period; amount: number; shares: number | null }[] = []
    if (/\brespectively\b/i.test(s) && n > 1) {
      // "three and nine months … 0 and 10,875,298 shares … $ 0 and $ 196.0 million, respectively".
      const amounts = money.lists[0]!
      if (amounts.length !== n) continue
      for (const [i, period] of when.entries()) {
        rows.push({
          period,
          amount: amounts[i]!,
          shares: counts.list.length === n ? counts.list[i]! : null,
        })
      }
    } else {
      // One sale, or one per class: the sum, stated for every period named.
      if (money.lists.some((l) => l.length !== 1)) continue
      const amount = money.lists.reduce((t, l) => t + l[0]!, 0)
      const shares =
        counts.all.length === money.lists.length ? counts.all.reduce((t, c) => t + c, 0) : null
      for (const period of when) rows.push({ period, amount, shares })
    }
    for (const r of rows) {
      const key = `${r.period.start}|${r.period.end}|${r.amount}|${money.basis}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        period_start: r.period.start,
        period_end: r.period.end,
        months: r.period.months,
        shares: r.shares,
        currency: money.currency,
        amount: r.amount,
        amount_basis: money.basis,
        quote: s.length > 400 ? `${s.slice(0, 399)}…` : s,
      })
    }
  }
  return out
}
