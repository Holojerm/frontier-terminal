// The labelled fields of a pricing term sheet ("Spread to Benchmark Treasury: +275 basis
// points"), found in the document's text. Term sheets come in two layouts: one block of
// fields per tranche (Oracle, AbbVie, Intel, P&G, AMD), or each field once with every
// tranche inside it ("2031 Notes: T + 110 basis points 2033 Notes: …", Meta, NVIDIA).
// Some print the label in a table cell with no colon (AMD); a one-word label must have
// its colon, so prose that starts a sentence with "Issuer" or "Yield" isn't read as one.

export type FieldKey =
  | 'principal'
  | 'maturity'
  | 'coupon'
  | 'price'
  | 'benchmark_yield'
  | 'benchmark'
  | 'spread'
  | 'yield'
  | 'trade'
  | 'settlement'
  | 'ratings'
  | 'cusip'
  | 'issuer'
  | 'stop'

interface FieldDef {
  key: FieldKey
  pattern: string
  /** A one-word label: read only with its colon (or, for ratings, a rating after it). */
  weak?: boolean
}

// Longest first within a key, so "Benchmark Treasury Yield" isn't read as "Benchmark Treasury".
const DEFS: readonly FieldDef[] = [
  { key: 'principal', pattern: 'Aggregate Principal Amount Offered' },
  { key: 'principal', pattern: 'Aggregate Principal Amount' },
  { key: 'principal', pattern: 'Principal Amount Offered' },
  { key: 'principal', pattern: 'Principal Amount' },
  { key: 'principal', pattern: 'Size', weak: true },
  { key: 'maturity', pattern: 'Final Maturity Date' },
  { key: 'maturity', pattern: 'Stated Maturity Date' },
  { key: 'maturity', pattern: 'Maturity Date' },
  { key: 'maturity', pattern: 'Maturity', weak: true },
  { key: 'coupon', pattern: 'Interest Rate' },
  { key: 'coupon', pattern: 'Coupon', weak: true },
  { key: 'price', pattern: 'Price to Public' },
  { key: 'price', pattern: 'Public Offering Price' },
  { key: 'price', pattern: 'Issue Price' },
  { key: 'price', pattern: 'Re-offer Price' },
  { key: 'benchmark_yield', pattern: 'Benchmark Treasury Price\\s*(?:and|&|/)\\s*Yield' },
  { key: 'benchmark_yield', pattern: 'Benchmark Treasury Yield' },
  { key: 'benchmark_yield', pattern: 'Benchmark Security Price\\s*(?:and|&|/)\\s*Yield' },
  { key: 'benchmark_yield', pattern: 'Benchmark Security Yield' },
  { key: 'benchmark_yield', pattern: 'Benchmark Yield' },
  { key: 'benchmark_yield', pattern: 'Mid-Swap Yield' },
  { key: 'spread', pattern: 'Spread to Benchmark Treasury' },
  { key: 'spread', pattern: 'Spread to Benchmark Security' },
  { key: 'spread', pattern: 'Spread to Benchmark' },
  { key: 'spread', pattern: 'Spread to Treasury' },
  { key: 'spread', pattern: 'Spread to Mid-Swaps? Yield' },
  { key: 'spread', pattern: 'Spread to Mid-Swaps?' },
  { key: 'spread', pattern: 'Re-offer Spread' },
  { key: 'benchmark', pattern: 'Benchmark Treasury' },
  { key: 'benchmark', pattern: 'Benchmark Security' },
  { key: 'benchmark', pattern: 'Benchmark', weak: true },
  { key: 'yield', pattern: 'Yield to Maturity' },
  { key: 'yield', pattern: 'Re-?offer Yield' },
  { key: 'yield', pattern: 'Yield', weak: true },
  { key: 'trade', pattern: 'Trade Date' },
  { key: 'trade', pattern: 'Pricing Date' },
  { key: 'settlement', pattern: '(?:Expected )?Settlement Date' },
  { key: 'settlement', pattern: 'Closing Date' },
  { key: 'ratings', pattern: '(?:Expected |Anticipated )?(?:Long-term Debt )?Ratings', weak: true },
  { key: 'cusip', pattern: 'CUSIP\\s*(?:/|and)\\s*ISIN(?: Numbers?)?' },
  { key: 'cusip', pattern: 'CUSIP(?: Numbers?)?' },
  { key: 'issuer', pattern: 'Issuer', weak: true },
  ...[
    'Interest Payment Dates?',
    'Day Count(?: Convention)?',
    'Optional Redemption',
    'Make-Whole Call',
    'Make-Whole Redemption',
    'Make-Whole Spread',
    'Par Call(?: Date)?',
    'Special Mandatory Redemption',
    'Denominations?',
    'Minimum Denominations?',
    'Joint Book-Running Managers?',
    'Joint Lead Managers?',
    'Senior Co-Managers?',
    'Co-Managers?',
    'Security Type',
    'Form of Offering',
    'Type of Offering',
    'Legal Format',
    'Listing',
    'Use of Proceeds',
    'Record Dates?',
    'Description of Security',
    'Terms Applicable to',
    'ISIN',
    'Common Code',
    'Ranking',
    'Governing Law',
    'Distribution',
    'Interest Payment and Record Dates',
    'First Interest Payment Date',
    'Change of Control',
    'Underwriters?',
  ].map((pattern) => ({ key: 'stop' as const, pattern, weak: false })),
]

export interface FieldHit {
  key: FieldKey
  /** The label as the document prints it, any parenthetical included. */
  label: string
  start: number
  /** Where the value begins. */
  end: number
  value: string
}

const RATING_AHEAD =
  /^\s*(?:Aaa|Aa[1-3]|A[1-3]|Baa[1-3]|Ba[1-3]|B[1-3]|AAA|AA[+-]?|A[+-]?|BBB[+-]?|BB[+-]?)(?![A-Za-z0-9])/

const MAX_VALUE = 1500

/** Every labelled field in the text, in document order, each with its value. */
export function fieldHits(text: string): FieldHit[] {
  const found: Omit<FieldHit, 'value'>[] = []
  for (const def of DEFS) {
    const re = new RegExp(
      `(?<![A-Za-z-])(?:${def.pattern})(?![A-Za-z])(?:\\s*\\*+)?(?:\\s*\\((?:[^()]|\\([^()]*\\)){0,80}\\))?(?:\\s*\\*+)?\\s*(:)?(?:\\s*\\*+)?`,
      'g',
    )
    for (const m of text.matchAll(re)) {
      const colon = m[1] === ':'
      const end = m.index + m[0].length
      if (def.weak && !colon) {
        if (!(def.key === 'ratings' && RATING_AHEAD.test(text.slice(end, end + 12)))) continue
      }
      found.push({ key: def.key, label: m[0].replace(/[:*\s]+$/, ''), start: m.index, end })
    }
  }
  // Longest label wins where two start together; a label inside another isn't one.
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const hits: Omit<FieldHit, 'value'>[] = []
  for (const f of found) {
    const last = hits.at(-1)
    if (last && f.start < last.end) continue
    hits.push(f)
  }
  return hits.map((h, i) => {
    const next = hits[i + 1]?.start ?? text.length
    return { ...h, value: text.slice(h.end, Math.min(next, h.end + MAX_VALUE)).trim() }
  })
}

/** "2031 Notes", "2028 Floating Rate Notes", "Floating Rate Notes": a tranche's name inside a field. */
const SUBLABEL =
  /(?<![A-Za-z0-9])((?:\d{4}\s+)?(?:(?:Fixed|Floating)\s+Rate\s+)?(?:Senior\s+)?Notes(?:\s+due\s+\d{4})?)\s*:/g

/** "+45 bps for the 2029 Notes": a tranche named after its value (Baker Hughes). */
const SUFFIX =
  /(.+?)\s+for the ((?:\d{4}\s+)?(?:(?:Fixed|Floating)\s+Rate\s+)?(?:Senior\s+)?Notes(?:\s+due\s+\d{4})?)(?![A-Za-z])/g

/** A field's value split by the tranche names inside it, in order; one part with key '' if none. */
export function splitByTranche(value: string): { key: string; value: string }[] {
  const marks = [...value.matchAll(SUBLABEL)].filter((m) => /\d{4}|Floating|Fixed/.test(m[1]!))
  if (marks.length > 0) {
    return marks.map((m, i) => ({
      key: trancheKey(m[1]!),
      value: value.slice(m.index + m[0].length, marks[i + 1]?.index ?? value.length).trim(),
    }))
  }
  const after = [...value.matchAll(SUFFIX)].filter((m) => /\d{4}|Floating|Fixed/.test(m[2]!))
  if (after.length >= 2) {
    return after.map((m) => ({ key: trancheKey(m[2]!), value: m[1]!.trim() }))
  }
  return [{ key: '', value }]
}

export const trancheKey = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
