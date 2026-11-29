// The values inside a term sheet's fields: amounts, dates, percents and basis points.

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

const DATE = /\b([A-Z][a-z]+)\.?\s+(\d{1,2}),\s+(\d{4})\b/g

/** "February 4, 2031" → "2031-02-04". */
export function isoDate(month: string, d: string, y: string): string | null {
  const m = MONTHS.findIndex((name) => name.startsWith(month.toLowerCase().slice(0, 3)))
  const day = Number(d)
  if (m < 0 || day < 1 || day > 31) return null
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The first date written out in the text, as ISO. */
export function firstDate(text: string): string | null {
  for (const m of text.matchAll(DATE)) {
    const iso = isoDate(m[1]!, m[2]!, m[3]!)
    if (iso) return iso
  }
  return null
}

/** The first percent in the text: "4.950%" → 4.95. */
export function firstPercent(text: string): number | null {
  const m = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(text)
  return m ? Number(m[1]) : null
}

/** The last percent in the text: "99-21+/3.948%" → 3.948. */
export function lastPercent(text: string): number | null {
  const all = [...text.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)]
  return all.length ? Number(all.at(-1)![1]) : null
}

/** Basis points: "+240 basis points", "T + 110 bps", "T+33 bps", "129.0 basis points". */
export function basisPoints(text: string): number | null {
  const m = /([+-]?\s*\d{1,4}(?:\.\d+)?)\s*(?:basis points?|bps?)(?![A-Za-z])/i.exec(text)
  if (!m) return null
  const v = Number(m[1]!.replace(/\s+/g, ''))
  return Number.isFinite(v) ? v : null
}

const CURRENCY: readonly [RegExp, string][] = [
  [/U\.?S\.?\s?\$|US\$/, 'USD'],
  [/C\$|CA\$/, 'CAD'],
  [/A\$|AU\$/, 'AUD'],
  [/€|EUR\b/, 'EUR'],
  [/£|GBP\b/, 'GBP'],
  [/¥|JPY\b/, 'JPY'],
  [/CHF\b/, 'CHF'],
  [/\$|USD\b/, 'USD'],
]

/** "$3,500,000,000", "€1,750,000,000", "$1,750 million" → currency and amount. */
export function money(text: string): { currency: string; amount: number } | null {
  const m =
    /(U\.?S\.?\s?\$|US\$|C\$|CA\$|A\$|AU\$|\$|€|£|¥|USD|EUR|GBP|JPY|CHF)\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(million|billion)?/i.exec(
      text,
    )
  if (!m) return null
  const currency = CURRENCY.find(([re]) => re.test(m[1]!))?.[1] ?? null
  if (!currency) return null
  const base = Number(m[2]!.replace(/,/g, ''))
  const scale = /billion/i.test(m[3] ?? '') ? 1e9 : /million/i.test(m[3] ?? '') ? 1e6 : 1
  const amount = base * scale
  return Number.isFinite(amount) && amount > 0 ? { currency, amount } : null
}

/** A CUSIP, nine characters with any spaces taken out: "68389X EJ0" → "68389XEJ0". */
export function cusip(text: string): string | null {
  const m = /(?<![A-Z0-9])([0-9]{3}[0-9A-Z]{3})\s?([0-9A-Z]{2})\s?([0-9])(?![A-Z0-9])/.exec(text)
  return m ? `${m[1]}${m[2]}${m[3]}` : null
}

/** Years from one ISO date to another. */
export const yearsBetween = (from: string, to: string): number =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (365.25 * 86_400_000)

/** A short excerpt, whitespace folded. */
export const excerpt = (s: string, max = 160): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}
