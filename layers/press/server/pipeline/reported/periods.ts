// What a revenue figure in a headline covers, read from the words next to it:
// a quarter, a half-year, nine months, a year, a month, or a run rate. A
// quarter and a half-year can't be compared, so the ground truth scores a
// report only against a filed figure of the same kind, and the reported series
// takes a median only within one kind. Also which amounts a headline gives
// only for comparison ("up from $1.1 billion a year ago"): those are never the
// figure it reports.
//
// Read on every payload, not stored, so a rule change here corrects history.
// Dependency-free, like figures.ts.

import type { RevenuePeriodKind } from '../../../shared/types/reported'

export type { RevenuePeriodKind }

/** The order a reader expects: the shortest period first, the run rate last. */
export const PERIOD_KINDS: readonly RevenuePeriodKind[] = [
  'month',
  'quarter',
  'half',
  'nine-month',
  'annual',
  'run-rate',
]

// Words that name the kind of period on their own. Matched within the clause
// that holds the amount, and the one nearest the amount wins.
const STRONG: readonly [RevenuePeriodKind, RegExp][] = [
  [
    'run-rate',
    /\brun[- ]?rates?\b|\bannuali[sz]ed\b|\brecurring revenue\b|\bARR\b|\b(?:at|on) a pace of\b/gi,
  ],
  ['nine-month', /\b(?:nine|9)[- ]months?\b|\bfirst three quarters\b|\b9M\b/gi],
  [
    'half',
    /\b(?:first|second|1st|2nd)[- ]half\b|\bH[12]\b|\bhalf[- ]year(?:ly)?\b|\b(?:six|6)[- ]months?\b/gi,
  ],
  [
    'quarter',
    // "quarterly profit" says nothing about the revenue figure beside it.
    /\bQ[1-4]\b|\b(?:first|second|third|fourth|1st|2nd|3rd|4th)[- ]quarter\b|\bquarter(?:ly)?\b(?!\s+(?:profits?|loss(?:es)?|earnings|income|margins?))/gi,
  ],
  [
    'annual',
    /\bfull[- ]year\b|\bannual(?:ly)?\b(?!\s+(?:recurring|run|revenue run))|\byearly\b|\bfiscal year\b|\bFY\s?\d{2,4}\b|\b(?:last|this|past) year\b|\b(?:a|per) year\b(?!\s+(?:ago|earlier|before))/gi,
  ],
]

// A year beside the figure ("in 2025", "2025 revenue"): annual only when no
// word above names another kind ("Q3 2026 revenue" is a quarter).
const WEAK_ANNUAL = /\b(?:in|for|during)\s+(?:fiscal\s+)?20\d\d\b|\b20\d\d\s+(?:revenues?|sales)\b/i

// Where a sentence ends (a full stop, a dash, a pipe), and where a clause does (also a comma).
const SENTENCE_BREAK = /\.{3}|…|[.;!?](?=\s|$)|\s[|–-]\s|—/g
const CLAUSE_BREAK = /\.{3}|…|[.;!?](?=\s|$)|\s[|–-]\s|—|,\s/g

// What precedes an amount given for comparison, and what follows one. A bare
// "from" counts only as "from $X to $Y": "a boost from $90 billion valuation" is the figure.
const QUALIFIER =
  '(?:(?:about|around|roughly|nearly|almost|just|only|some|an?\\s+estimated|over|under|more\\s+than|less\\s+than)\\s+)?'
const COMPARED_BEFORE = new RegExp(
  `(?:\\b(?:up|down)\\s+from|\\bcompared\\s+(?:with|to)|\\bversus|\\bvs\\.?)\\s+${QUALIFIER}$`,
  'i',
)
const FROM_BEFORE = new RegExp(`\\bfrom\\s+${QUALIFIER}$`, 'i')
const TO_AFTER = /^.*?\bto\s+(?:[a-z]+\s+){0,3}(?:US\$|USD\s?|\$|€|EUR\s?)\d/i
const COMPARED_AFTER =
  /^\s*(?:(?:a|one|the)\s+year\s+(?:ago|earlier|before)\b|(?:in\s+)?(?:the\s+)?(?:prior|previous|year[- ]earlier|year[- ]ago)\s+(?:year|quarter|period)\b)/i

/** Every index the amount is written at. */
function positions(title: string, amount: string): number[] {
  const out: number[] = []
  for (let at = title.indexOf(amount); at !== -1; at = title.indexOf(amount, at + 1)) out.push(at)
  return out
}

/** True when every place the headline writes `amount` gives it only to compare with ("up from $1.1 billion"). */
export function comparisonAmount(title: string, amount: string): boolean {
  const at = positions(title, amount)
  return (
    at.length > 0 &&
    at.every(
      (i) =>
        COMPARED_BEFORE.test(title.slice(0, i)) ||
        (FROM_BEFORE.test(title.slice(0, i)) && TO_AFTER.test(title.slice(i + amount.length))) ||
        COMPARED_AFTER.test(title.slice(i + amount.length)),
    )
  )
}

/** Where the break before `at` ends and the break after `to` starts. */
function bounds(title: string, breaks: RegExp, at: number, to: number): [number, number] {
  let start = 0
  for (const m of title.matchAll(breaks)) {
    const i = m.index!
    if (i + m[0].length <= at) start = i + m[0].length
    else if (i >= to) return [start, i]
  }
  return [start, title.length]
}

/**
 * The clause holding the amount's first place, with any comparison that follows
 * it cut off, and the part of its sentence before that clause ("OpenAI revenue up
 * in H1 2025, reaching $4.3 billion"). Words after the clause are left out: in
 * "makes its first $2 billion in revenue, hopes to double it this year" the year
 * isn't the figure's.
 */
function clauseOf(title: string, amount: string): { text: string; at: number; before: string } {
  const at = title.indexOf(amount)
  if (at === -1) return { text: title, at: -1, before: '' }
  const to = at + amount.length
  const [start, clauseEnd] = bounds(title, CLAUSE_BREAK, at, to)
  const [sentence] = bounds(title, SENTENCE_BREAK, at, to)
  const compared = /\b(?:up|down)?\s*from\b|\bcompared\s+(?:with|to)\b|\bversus\b|\bvs\.?/i.exec(
    title.slice(to, clauseEnd),
  )
  const end = compared ? to + compared.index : clauseEnd
  return { text: title.slice(start, end), at: at - start, before: title.slice(sentence, start) }
}

/** A kind of period, and which one of the year when the words say: Q2 is 2, "first half" is 1. */
export interface RevenuePeriod {
  kind: RevenuePeriodKind | null
  ordinal: number | null
}

const ORDINALS: Readonly<Record<string, number>> = {
  first: 1,
  '1st': 1,
  second: 2,
  '2nd': 2,
  third: 3,
  '3rd': 3,
  fourth: 4,
  '4th': 4,
}

function ordinalOf(kind: RevenuePeriodKind, words: string): number | null {
  if (kind !== 'quarter' && kind !== 'half') return null
  const q = /\b[QH]([1-4])\b/i.exec(words)
  if (q) return Number(q[1])
  const word = /\b(first|1st|second|2nd|third|3rd|fourth|4th)\b/i.exec(words)
  return word ? (ORDINALS[word[1]!.toLowerCase()] ?? null) : null
}

/** The strong word nearest the amount, or null. */
function nearestKind(text: string, at: number, length: number): RevenuePeriod | null {
  let best: { kind: RevenuePeriodKind; words: string; distance: number } | null = null
  for (const [kind, pattern] of STRONG) {
    for (const m of text.matchAll(pattern)) {
      const start = m.index!
      const end = start + m[0].length
      const distance = at < 0 ? 0 : end <= at ? at - end : Math.max(0, start - (at + length))
      if (!best || distance < best.distance) best = { kind, words: m[0], distance }
    }
  }
  return best ? { kind: best.kind, ordinal: ordinalOf(best.kind, best.words) } : null
}

/** The kind of period a headline's period names: 2026-Q3, 2026-09, 2025. */
function kindOfPeriod(period: string | null): RevenuePeriod | null {
  if (!period) return null
  const q = /-Q([1-4])$/.exec(period)
  if (q) return { kind: 'quarter', ordinal: Number(q[1]) }
  if (/-\d{2}$/.test(period)) return { kind: 'month', ordinal: null }
  return /^\d{4}$/.test(period) ? { kind: 'annual', ordinal: null } : null
}

/**
 * The kind of period a revenue figure covers, and which one of its year when the
 * headline says ("Q2", "first half"). Words next to the amount win over the judge's
 * period, since it can only name a year, a quarter or a month: "first half of 2026"
 * reaches it as 2026 or as nothing.
 */
export function revenuePeriod(h: {
  metric: string
  title: string
  amount_text: string
  period: string | null
}): RevenuePeriod {
  if (h.metric === 'revenue_run_rate') return { kind: 'run-rate', ordinal: null }
  const { text, at, before } = clauseOf(h.title, h.amount_text)
  return (
    nearestKind(text, at, h.amount_text.length) ??
    nearestKind(before, before.length, 0) ??
    kindOfPeriod(h.period) ?? { kind: WEAK_ANNUAL.test(text) ? 'annual' : null, ordinal: null }
  )
}

/** The kind of period a revenue figure covers, or null when the headline doesn't say. */
export const revenuePeriodKind = (h: Parameters<typeof revenuePeriod>[0]) => revenuePeriod(h).kind

/** The kind of a filed span, by its length in days. */
export function filedKind(days: number): RevenuePeriodKind | null {
  if (days >= 28 && days <= 31) return 'month'
  if (days >= 89 && days <= 92) return 'quarter'
  if (days >= 181 && days <= 184) return 'half'
  if (days >= 272 && days <= 275) return 'nine-month'
  if (days >= 364 && days <= 366) return 'annual'
  return null
}
