// The ratings line of a term sheet, read into Moody's, S&P and Fitch where the document
// says which is which. Three ways documents say it, all seen on EDGAR:
//   an order list:      "Ratings (Moody’s / S&P / Fitch):* Baa2 (negative) / BBB- (stable) / BBB (stable)"
//   the agency after:   "A2 (Stable) by Moody’s … / A- (Stable) by Standard & Poor’s …"
//   the agency before:  "Moody’s: Aa1 (Positive) S&P: AA (Stable)"
// A Moody's rating is told apart by its scale. An S&P-scale rating with no agency named
// stays unassigned (Intel prints "Baa2 (stable) / BBB (stable), BBB (negative)"): it still
// counts in the composite, which doesn't depend on who gave it.

import { creditComposite } from '../../shared/utils/credit-ratings'

export interface ParsedRatings {
  moodys: string | null
  moodys_outlook: string | null
  sp: string | null
  sp_outlook: string | null
  fitch: string | null
  fitch_outlook: string | null
  /** The composite notch of every rating read, assigned or not. */
  notch: number | null
  text: string | null
}

type Agency = 'moodys' | 'sp' | 'fitch'

const TOKEN =
  /(?<![A-Za-z0-9])(Aaa|Aa[1-3]|Baa[1-3]|Ba[1-3]|Caa[1-3]|Ca|A[1-3]|B[1-3]|AAA|AA[+-]?|BBB[+-]?|BB[+-]?|CCC[+-]?|CC|A[+-]?|B[+-]?)(?![A-Za-z0-9+-])/g
const MOODYS_SCALE = /^(?:Aaa|Aa[1-3]|Baa[1-3]|Ba[1-3]|Caa[1-3]|Ca|A[1-3]|B[1-3])$/
const OUTLOOK = /^\s*[(/,]?\s*\(?\s*(stable|negative|positive|developing|under review|on watch)/i

const AGENCY_SOURCE = String.raw`Moody[’'\`]?s|S&P|Standard\s*(?:&|and)\s*Poor[’'\`]?s|Fitch`
const AGENCY = new RegExp(AGENCY_SOURCE, 'gi')
const ORDER = new RegExp(`(${AGENCY_SOURCE})(?:\\s*/\\s*(${AGENCY_SOURCE})){1,2}`, 'i')

const agencyOf = (name: string): Agency =>
  /moody/i.test(name) ? 'moodys' : /fitch/i.test(name) ? 'fitch' : 'sp'

const EMPTY: ParsedRatings = {
  moodys: null,
  moodys_outlook: null,
  sp: null,
  sp_outlook: null,
  fitch: null,
  fitch_outlook: null,
  notch: null,
  text: null,
}

/** The ratings field, label and value together, as the document prints them. */
export function parseRatings(segment: string | null): ParsedRatings {
  if (!segment) return EMPTY
  const text = segment.replace(/\s+/g, ' ').trim().slice(0, 240)
  const tokens = [...text.matchAll(TOKEN)].map((m) => {
    const after = text.slice(m.index + m[0].length)
    const outlook = OUTLOOK.exec(after)?.[1]?.toLowerCase() ?? null
    return { rating: m[1]!, start: m.index, end: m.index + m[0].length, outlook }
  })
  if (tokens.length === 0) return { ...EMPTY, text }

  const assigned: (Agency | null)[] = tokens.map((t) =>
    MOODYS_SCALE.test(t.rating) ? 'moodys' : null,
  )
  const order = ORDER.exec(text)
  const orderList = order ? [...order[0].matchAll(AGENCY)].map((a) => agencyOf(a[0])) : []
  if (orderList.length === tokens.length) {
    orderList.forEach((a, i) => {
      if (assigned[i] === null || assigned[i] === a) assigned[i] = a
    })
  } else {
    tokens.forEach((t, i) => {
      if (assigned[i]) return
      // "S&P: AA": the agency named just before, with a colon.
      const before = text.slice(Math.max(0, t.start - 40), t.start)
      const prefix = new RegExp(`(${AGENCY_SOURCE})\\s*:\\s*$`, 'i').exec(before)
      if (prefix) {
        assigned[i] = agencyOf(prefix[1]!)
        return
      }
      // "A- (Stable) by Standard & Poor’s": the agency named after, before the next rating.
      const next = tokens[i + 1]?.start ?? text.length
      const after = text.slice(t.end, Math.min(next, t.end + 80))
      for (const a of after.matchAll(AGENCY)) {
        // An agency followed by a colon names the rating after it, not this one.
        if (/^\s*:/.test(after.slice(a.index + a[0].length))) continue
        assigned[i] = agencyOf(a[0])
        break
      }
    })
  }

  const out: ParsedRatings = {
    ...EMPTY,
    notch: creditComposite(tokens.map((t) => t.rating)),
    text,
  }
  const seen = new Map<Agency, number>()
  assigned.forEach((a) => a && seen.set(a, (seen.get(a) ?? 0) + 1))
  tokens.forEach((t, i) => {
    const a = assigned[i]
    // Two ratings for one agency: the document is ambiguous, so neither is kept as theirs.
    if (!a || seen.get(a) !== 1) return
    out[a] = t.rating
    out[`${a}_outlook`] = t.outlook
  })
  return out
}
