// Token volumes a company states in a call document, read deterministically. Pure.
//
// A sentence counts when it names tokens and states an amount in billions, trillions or
// quadrillions that is either followed by "tokens" (up to two words between: "monthly
// tokens", "API tokens") or comes after the word in the same sentence ("tokens served by
// Foundry APIs: over 500 trillion this year"). The period is the first one named after the
// amount: per minute, a day, last month, this quarter, this year, to date. An amount with
// no period is not a volume and is dropped.
//
// Left out, because none is the company's own volume: a count of customers past a mark
// ("330 customers each processed over one trillion tokens"), tokens per GPU, watt or dollar,
// a figure it compares against ("up from 10 billion last quarter"), and anything ahead
// ("on track to process", "expect").

import { quoteOf } from '../calls/extract'

export const TOKEN_PERIODS = [
  'minute',
  'day',
  'week',
  'month',
  'quarter',
  'year',
  'to_date',
] as const
export type TokenPeriod = (typeof TOKEN_PERIODS)[number]
export const TOKEN_QUALIFIERS = ['exact', 'about', 'more_than', 'nearly', 'at_least'] as const
export type TokenQualifier = (typeof TOKEN_QUALIFIERS)[number]

/** Days in each period, to spread a figure over a day. A running total has none. */
const DAYS: Record<TokenPeriod, number | null> = {
  minute: 1 / 1440,
  day: 1,
  week: 7,
  month: 30.44,
  quarter: 91.31,
  year: 365.25,
  to_date: null,
}

export function perDay(tokens: number, per: TokenPeriod): number | null {
  const days = DAYS[per]
  return days === null ? null : tokens / days
}

export interface StatedVolume {
  tokens: number
  per: TokenPeriod
  qualifier: TokenQualifier
  quote: string
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
}
const SCALE: Record<string, number> = { billion: 1e9, trillion: 1e12, quadrillion: 1e15 }

const AMOUNT =
  /(?<![\w$.,])(\d+(?:[.,]\d+)?|a|one|two|three|four|five|six|seven|eight|nine|ten)\s+(billion|trillion|quadrillion)\b/gi

const PERIODS: readonly [RegExp, TokenPeriod][] = [
  [/^(?:\s*(?:\w+\s+){0,3}?)(?:per|a|each|every)\s+minute\b/i, 'minute'],
  [/^(?:\s*(?:\w+\s+){0,3}?)(?:(?:per|a|each|every)\s+day|daily)\b/i, 'day'],
  [/^(?:\s*(?:\w+\s+){0,3}?)(?:(?:per|a|each|every)\s+week|weekly)\b/i, 'week'],
  [
    /^(?:\s*(?:\w+\s+){0,3}?)(?:(?:per|a|each|every|last|this|that)\s+month|monthly|in\s+(?:the\s+)?month)\b/i,
    'month',
  ],
  [
    /^(?:\s*(?:\w+\s+){0,3}?)(?:(?:per|a|each|every|last|this|that)\s+quarter|quarterly|in\s+(?:the\s+)?quarter|during\s+the\s+quarter)\b/i,
    'quarter',
  ],
  [
    /^(?:\s*(?:\w+\s+){0,3}?)(?:(?:per|a|each|every|last|this)\s+year|annually|over\s+the\s+(?:past|last)\s+(?:12|twelve)\s+months|in\s+the\s+(?:past|last)\s+year)\b/i,
    'year',
  ],
  [/^(?:\s*(?:\w+\s+){0,3}?)(?:to\s+date|so\s+far|since\s+launch)\b/i, 'to_date'],
]

// "monthly tokens" names its period before the word.
const PERIOD_ADJECTIVE: Record<string, TokenPeriod> = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
  quarterly: 'quarter',
  annual: 'year',
}

// A count of customers past a mark, a per-unit rate, or a milestone; "by our customers" alone
// is still the company's volume.
const NOT_VOLUME =
  /(?:\b(?:\d[\d,]*|hundreds|thousands|dozens)\s+(?:of\s+)?(?:[\w-]+\s+){0,2}?(?:customers|enterprises|companies|organizations|developers)\b|\beach\b|\bmilestone\b|\bper\s+(?:gpu|watt|dollar|chip|megawatt)\b|\btokens\s+per\s+(?:dollar|watt|gpu)\b)/i
const AHEAD = /\b(on track|expect|expects|will|anticipate|forecast|could|would)\b/i
const COMPARED = /\b(?:up from|from|compared (?:to|with)|versus|vs\.?|than)\s*$/i

const QUALIFIERS: readonly [RegExp, TokenQualifier][] = [
  [/\b(?:more than|over|surpassed|exceeded|exceeding|above|in excess of)\s*$/i, 'more_than'],
  [/\b(?:nearly|almost|close to|just under)\s*$/i, 'nearly'],
  [/\b(?:approximately|about|around|roughly|some)\s*$/i, 'about'],
  [/\b(?:at least)\s*$/i, 'at_least'],
]

function qualifierOf(before: string): TokenQualifier {
  const tail = before.slice(-24)
  for (const [re, q] of QUALIFIERS) if (re.test(tail)) return q
  return 'exact'
}

function periodAfter(after: string): TokenPeriod | null {
  // Only up to the next amount: a later figure's period is not this one's.
  const own = after.split(/\d|\b(?:billion|trillion|quadrillion)\b/i)[0] ?? ''
  const adjective =
    /^\s*(?:\w+\s+)?(daily|weekly|monthly|quarterly|annual)\s+(?:\w+\s+)?tokens\b/i.exec(own)
  if (adjective) return PERIOD_ADJECTIVE[adjective[1]!.toLowerCase()]!
  const rest = own.replace(/^\s*(?:\w+\s+){0,2}?tokens?\b/i, '')
  for (const [re, per] of PERIODS) if (re.test(rest)) return per
  return null
}

/** The stated volumes in one sentence. */
export function volumesIn(sentence: string): StatedVolume[] {
  if (!/\btokens?\b/i.test(sentence) || NOT_VOLUME.test(sentence) || AHEAD.test(sentence)) return []
  const out: StatedVolume[] = []
  for (const m of sentence.matchAll(AMOUNT)) {
    const before = sentence.slice(0, m.index)
    if (COMPARED.test(before.replace(/\b(?:more than|over|nearly|about|approximately)\s*$/i, '')))
      continue
    const after = sentence.slice(m.index + m[0].length)
    const tokensNext = /^\s*(?:[\w-]+\s+){0,2}?tokens?\b/i.test(after)
    if (!tokensNext && !/\btokens?\b/i.test(before)) continue
    const per = periodAfter(after)
    if (!per) continue
    const raw = m[1]!.toLowerCase()
    // "1,300" is thousands; "1,3" a decimal comma.
    const n = WORD_NUMBERS[raw] ?? Number(raw.replace(/,(?=\d{3}$)/, '').replace(',', '.'))
    out.push({
      tokens: n * SCALE[m[2]!.toLowerCase()]!,
      per,
      qualifier: qualifierOf(before),
      quote: quoteOf(sentence, m.index),
    })
  }
  return out
}

/** Every stated volume in a document's sentences, one per (figure, period). */
export function extractVolumes(sentences: readonly { text: string }[]): StatedVolume[] {
  const seen = new Set<string>()
  const out: StatedVolume[] = []
  for (const s of sentences) {
    for (const v of volumesIn(s.text)) {
      const key = `${v.tokens}:${v.per}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(v)
    }
  }
  return out
}
